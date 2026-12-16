# StockSync

**A distributed multi-store product discovery and order fulfillment platform.**

Independent local businesses stay independent; StockSync connects their product availability and ordering through one shared platform. Customers search every participating store at once, compare prices, and order for pickup or store-managed delivery. Businesses manage products, inventory, staff and orders. Administrators verify businesses and run the platform.

> Demo environment: all businesses, people and payments are **simulated**. No real payment is processed. The demo stores are fictional businesses placed in real barangays of Naval and Almeria, Biliran.

---

## Contents

1. [Quick start (Docker)](#quick-start-docker)
2. [Demo accounts](#demo-accounts)
3. [Architecture](#architecture)
4. [Parallel computing](#parallel-computing)
5. [Distributed computing](#distributed-computing)
6. [Inventory reservation (no overselling)](#inventory-reservation)
7. [Performance and reliability tests](#performance-and-reliability-tests) and **measured results**
8. [Local development without Docker](#local-development-without-docker)
9. [Project structure](#project-structure)
10. [Security](#security)
11. [Known limitations](#known-limitations)

More detail: `documentation/ARCHITECTURE.md` (design and data ownership), `documentation/DEFENSE_GUIDE.md` (live demo script and likely panel questions) and `documentation/DEPLOYMENT.md` (Supabase + GitHub Actions deployment).

---

## Quick start (Docker)

Requirements: Docker Desktop (or Docker Engine + Compose v2), about 4 GB free RAM.

```bash
cp .env.example .env          # change JWT_SECRET / INTERNAL_API_KEY for anything non-local
docker compose up --build
```

On first start, the `migrate` container applies the Alembic migrations, then seeds the demo data and a 64-store benchmark dataset (only when the database is empty). On every start it also links the bundled product photos (`frontend/public/product-images/`) to the demo listings via `backend/scripts/set_product_photos.sql`. This only fills listings that have no image, so photos uploaded by business owners are never replaced. Products without a matching photo show "Photo coming soon"; see `documentation/missing-product-photos.md`.

| URL | What |
|---|---|
| http://localhost:8080 | StockSync website (nginx gateway + React app) |
| http://localhost:8080/api/catalog/docs | Swagger docs per service (`identity`, `catalog`, `inventory`, `orders`, `analytics`) |
| http://localhost:15672 | RabbitMQ management UI (user `stocksync` / `stocksync`): watch the queues during the demo |

To start from scratch: `docker compose down -v`.

## Demo accounts

All demo accounts use the password **`Demo@1234`**. The login page also has one-click demo buttons.

| Role | Email | Notes |
|---|---|---|
| Administrator | `admin@stocksync.ph` | Approve "Sunrise Bakery & Mini Mart" (pending), run benchmarks |
| Business owner (Growth) | `owner@lolainday.ph` | Analytics, employees, inventory reports |
| Business owner (Pro, 2 stores) | `owner@biliranbaymart.ph` | Store switcher, multi-store |
| Business owner (Basic) | `owner@tindahanlito.ph` | Shows plan gating on analytics |
| Business owner (Pending) | `owner@sunrisemart.ph` | Shows the pending-approval banner |
| Employee | `staff1@lolainday.ph` | Orders + inventory for one store only |
| Customer | `juan@example.com`, `maria@example.com`, … | 12 seeded customers |

---

## Architecture

```
Browser (React + TypeScript, responsive)
   │  HTTPS, httpOnly cookie, WebSocket
   ▼
nginx gateway ── /api/identity  ──► Identity & Business Service   (FastAPI)  schema identity
             ├── /api/catalog   ──► Product Catalog Service       (FastAPI)  schema catalog   ──► multiprocessing search pool
             ├── /api/inventory ──► Inventory & Reservation Svc   (FastAPI)  schema inventory
             ├── /api/orders    ──► Order Management Service      (FastAPI)  schema orders
             └── /api/analytics ──► Analytics & Notification Svc  (FastAPI)  schema analytics ──► WebSocket (Redis pub/sub)

Synchronous REST (X-Internal-Key):
   catalog ──► inventory   create the stock record for a new listing
   orders  ──► catalog     price and validate cart items (never trust client prices)
   orders  ──► inventory   reserve / release / commit stock
   analytics ──► identity  platform counts for the admin overview

Asynchronous events (transactional outbox ─► RabbitMQ ─► Celery consumers):
   store.upserted, business.status_changed ─► catalog (store directory replica), analytics (notifications)
   inventory.updated                       ─► catalog (stock snapshot shown in search)
   inventory.low_stock                     ─► analytics (low-stock alerts)
   order.created, order.status_changed     ─► analytics (sales read model, notifications, live push)
   reservation.expired                     ─► orders (auto-cancel unconfirmed orders)

PostgreSQL (one instance, one schema per service) · Redis (rate limits, pub/sub, Celery results) · RabbitMQ (broker)
```

Each service is its own process and container, owns its schema, exposes its own API and `/health`, and never reads or writes another service's schema. Cross-service data moves only over REST or events. The `platform` schema holds shared infrastructure only: outbox, idempotency ledger, audit log, benchmark runs, settings.

## Parallel computing

**Where:** `backend/services/catalog_service/search_engine.py`

The unit of work is *search one store*: an SQL query for that store's listings matching the structured filters, then a typo-tolerant relevance score for every listing (`difflib.SequenceMatcher`, CPU-bound Python). Stores are independent, so the problem is embarrassingly parallel.

* **Sequential:** `for store in stores: search_store(store)`
* **Parallel:** a warm `ProcessPoolExecutor` (spawn context; each worker process opens its own DB pool) runs `search_store` for each store concurrently. The results are merged, sorted and paginated.

Both modes call the **same function with the same criteria**. The benchmark also checks that both return identical result sets. Every marketplace search reports how it ran (for example "parallel · 4 workers · 41 ms"). Processes are used rather than threads because the scoring is CPU-bound Python, which the GIL would serialize.

Other parallel tasks:
* **CSV product import:** rows are validated in parallel chunks (`catalog_service/importer.py`).
* **Sales analytics:** map-reduce aggregation over sales facts (`analytics_service/aggregation.py`). It switches to the parallel path for large datasets, and each report shows which path it used.

## Distributed computing

* **Transactional outbox** (`shared/events.py`): an event is inserted in the *same DB transaction* as the business change, so there are no lost or phantom events. The `platform.relay_outbox` Celery task publishes committed events to one RabbitMQ queue per consuming service (`FOR UPDATE SKIP LOCKED` allows several relays).
* **At-least-once delivery:** `acks_late` + retries, so a message is acknowledged only after it has been processed.
* **Idempotent consumers:** each consumer records `(consumer, event_id)` in `platform.processed_events` (unique constraint) inside the same transaction as its side effects. A duplicate delivery returns `duplicate` and changes nothing.
* **Read models:** the catalog keeps a store-directory replica and stock snapshots. Analytics keeps sales facts, so the admin overview still works when Identity is down (it says so).
* **Checkout saga:** order saved as *pending* → Inventory reserves atomically → success: reserved; failure: order *rejected* with the reason, and nothing is held. Cancel/reject releases stock; completion commits it; expiry auto-cancels via an event.
* **Live price updates:** when an owner changes a price, the Catalog Service emits `listing.price_changed` through the outbox; the analytics worker publishes it on a Redis channel; every open browser, logged in or not, receives it over the WebSocket. Product cards, product pages and carts update in place with a "was ₱X" badge. Checkout always re-prices from the Catalog Service, so a customer never pays a stale price.
* **Failure recovery tool:** `python -m scripts.replay_events --minutes 60` re-publishes events. This is safe because consumers are idempotent.

## Inventory reservation

`backend/services/inventory_service/logic.py`

```sql
UPDATE inventory.store_inventory
   SET available_quantity = available_quantity - :q,
       reserved_quantity  = reserved_quantity  + :q
 WHERE store_product_id = :id AND available_quantity >= :q
RETURNING ...
```

No row returned means the reservation failed. All items of an order are reserved in one transaction (all-or-nothing), with rows locked in a consistent order to avoid deadlocks. Reservation rows are created in the same transaction. The safety nets are `UNIQUE(order_id, inventory_id)` and `CHECK (available_quantity >= 0)`. Search results show a *snapshot* plus a "last updated" time, and availability is only guaranteed once the reservation succeeds.

---

## Performance and reliability tests

Everything below was **measured** on the development machine used to build this project: a cloud VM with **2 usable CPU cores** and 8 GB RAM. All services, workers, PostgreSQL, Redis and the load generator shared those 2 cores. **Re-run the tests on your own machine for your report**; more cores give a higher parallel speedup. Raw files are in `backend/benchmarks/results/`.

### Test 1: Sequential vs parallel search (64 stores, 32,000 listings, median of 7 runs)

| Mode | Workers | Median | Speedup | Efficiency | Queries/s | Same results |
|---|---|---|---|---|---|---|
| Sequential | 1 | 2799.6 ms | 1.00× | 100% | 0.36 | ✓ |
| Parallel | 2 | 1365.2 ms | 2.05× | 102% | 0.73 | ✓ |
| Parallel | 4 | 1381.1 ms | 2.03× | 51% | 0.72 | ✓ |
| Parallel | 8 | 1415.7 ms | 1.98× | 25% | 0.71 | ✓ |

Speedup reaches the hardware limit (2 cores) at 2 workers. Adding more workers only adds overhead, so efficiency falls; this is Amdahl's law plus oversubscription. The 102% at 2 workers is within run-to-run noise.

### Test 2: Concurrent customer requests (Locust, 60 s per level, browse/search/product/cart mix)

| Users | Requests | Failures | Avg | p95 | Req/s | Search avg / p95 | Login avg |
|---|---|---|---|---|---|---|---|
| 10 | 544 | 0 | 50 ms | 52 ms | 9.1 | 27 / 38 ms | 1568 ms |
| 25 | 1289 | 0 | 99 ms | 69 ms | 21.5 | 33 / 57 ms | 3788 ms |
| 50 | 2393 | 0 | 181 ms | 190 ms | 39.9 | 66 / 260 ms | 6442 ms |
| 100 | 3655 | 1 | 580 ms | 830 ms | 60.9 | 292 / 640 ms | 14277 ms |

Finding during testing: at 100 users, the first run had 28 login errors. The cause was bcrypt hashing while holding a DB connection, which exhausted the pool. The login now returns the connection before hashing; the table above is the measured rerun. Login latency is bcrypt cost-12 by design and is the remaining bottleneck on 2 cores; run more identity replicas to scale it. The single remaining failure was one dropped connection.

### Test 3: Simultaneous inventory reservation

`pytest tests/test_reservation_concurrency.py -s`: 20 threads, each with its own DB transaction, are released by a barrier to reserve 1 unit of a 10-unit item.

Result: **10 succeeded, 10 rejected, available = 0, reserved = 10**, with no negative stock and no duplicate reservations. Further tests cover all-or-nothing multi-item orders, idempotent release and retry, expiry, and stock-out guards.

### Duplicate checkout (idempotency)

`pytest -s tests/test_idempotent_checkout.py` (needs the services running): the same checkout is sent **5 times at the same instant** with one `Idempotency-Key`. Result: `responses=[(200, 436) ×4, (201, 436)] orders_created=1 units_reserved=1`. One order is created, the four duplicates get the same order back (marked `Idempotent-Replayed: true`), and stock is reserved once. A unique constraint on `(customer, idempotency_key)` makes this hold even when the duplicates race.

### Test 4: Distributed service failure

`python -m tests.distributed.failure_demo` (output in `benchmarks/results/test4-failure-recovery.txt`):

1. The analytics worker is stopped and an order is placed. The event is published but not consumed.
2. The worker is restarted. The queued message was processed after **3.0 s**.
3. The same event is delivered twice more. Notifications stay at **2 → 2** and there is **1** `processed_events` row.
4. Consistency: order total = analytics total (₱1,501.00), reserved units = ordered units, 0 negative stock rows. **PASS.**

### Test 5: Scalability by number of stores (8 workers)

| Stores | Listings | Sequential | Parallel | Speedup | DB time (seq) | CPU % |
|---|---|---|---|---|---|---|
| 8 | 4,000 | 372.5 ms | 184.9 ms | 2.01× | 38.3 ms | 97.5 |
| 16 | 8,000 | 700.7 ms | 379.6 ms | 1.85× | 81.1 ms | 97.1 |
| 32 | 16,000 | 1426.8 ms | 710.5 ms | 2.01× | 153.7 ms | 98.8 |
| 64 | 32,000 | 2869.3 ms | 1393.2 ms | 2.06× | 328.2 ms | 98.8 |

Both modes grow linearly with the number of stores, and the parallel mode keeps a constant ~2× advantage (the core count). DB time is ~11% of the total, so the workload is CPU-bound, which is why processes rather than threads help.

### Re-running the tests

```bash
# inside Docker
docker compose exec catalog python -m scripts.seed_benchmark --stores 64 --listings 500
docker compose exec catalog python -m scripts.run_benchmarks --repeats 7          # Tests 1 & 5
docker compose exec identity pytest -q tests                                       # Test 3 + unit tests
pip install -r backend/requirements-dev.txt
RATE_LIMIT_PER_MINUTE=0 docker compose up -d                                       # disable rate limit for load tests
cd backend && ./tests/load/run_load_tests.sh http://localhost:8080 60s             # Test 2
DATABASE_URL=postgresql+psycopg://stocksync:stocksync@localhost:5432/stocksync \
  CELERY_BROKER_URL=amqp://stocksync:stocksync@localhost:5672// PYTHONPATH=. \
  python -m tests.distributed.failure_demo \
  --stop "docker compose stop worker-analytics" --start "docker compose start worker-analytics"   # Test 4
```

The admin dashboard (**Platform Analytics → Run benchmark**) runs Test 1 live during a presentation and charts measured speedup against the hardware limit.

---

## Local development without Docker

Requirements: Python 3.12+, Node 20+, PostgreSQL 16, Redis. Either RabbitMQ, or set `CELERY_BROKER_URL=redis://localhost:6379/2`.

```bash
cd backend
pip install -r requirements-dev.txt
cp ../.env.example .env   # set DATABASE_URL=postgresql+psycopg://user:pass@localhost:5432/stocksync
export PYTHONPATH=$PWD
alembic upgrade head
python -m scripts.seed && python -m scripts.seed_benchmark

# one terminal each (or use a process manager)
uvicorn services.identity_service.main:app  --port 8001
uvicorn services.catalog_service.main:app   --port 8002
uvicorn services.inventory_service.main:app --port 8003
uvicorn services.order_service.main:app     --port 8004
uvicorn services.analytics_service.main:app --port 8005
celery -A workers.celery_app worker -Q platform.relay,inventory.jobs -n relay@%h
celery -A workers.celery_app worker -Q catalog.events   -n catalog@%h
celery -A workers.celery_app worker -Q orders.events    -n orders@%h
celery -A workers.celery_app worker -Q analytics.events -n analytics@%h
celery -A workers.celery_app beat

cd ../frontend && npm install && npm run dev     # http://localhost:5173 (Vite proxies /api/* to the services)
```

## Project structure

```
stocksync/
├── frontend/src/
│   ├── components/      ui/ (shadcn-style primitives), marketplace, product image, notification bell
│   ├── layouts/         public site + role-based dashboard shell
│   ├── pages/           public/, customer/, business/ (owner + employee), admin/, shared
│   ├── contexts/ hooks/ services/ types/ utils/
├── backend/
│   ├── shared/          config, db, security (JWT/RBAC), events (outbox), http client, rate limit, app factory
│   ├── services/        identity_service, catalog_service, inventory_service, order_service, analytics_service
│   │                    each: models.py, routes*.py, main.py (+ consumers.py, logic.py)
│   ├── workers/         Celery app, outbox relay, consumer tasks, reservation expiry
│   ├── migrations/      Alembic (initial schema: 6 schemas, 29 tables)
│   ├── scripts/         seed, seed_benchmark, run_benchmarks, replay_events, bootstrap
│   ├── tests/           pytest suite, load/ (Locust), distributed/ (failure test)
│   └── benchmarks/results/   measured outputs
├── infrastructure/      docker/ (Dockerfiles), nginx/ (gateway config)
├── documentation/       ARCHITECTURE.md, DEFENSE_GUIDE.md
├── docker-compose.yml   .env.example
```

## Security

* bcrypt password hashing; strength rules enforced server-side.
* JWT in an **httpOnly, SameSite=Strict** cookie (set `COOKIE_SECURE=true` behind HTTPS). It is also returned in the body for API clients. Every service verifies tokens locally.
* Role-based access (`admin`, `owner`, `employee`, `customer`) plus **business-level isolation**. Owners only reach their business's stores; employees only their assigned store; customers only their own orders (others' orders return 404, not 403). Cross-business access is tested and returns 403.
* Plan-based feature gating (402 with an upgrade message).
* Internal endpoints require `X-Internal-Key` and are blocked at the gateway.
* Rate limiting: per-IP per-service via Redis, plus an nginx login limit.
* Pydantic input validation, image type and magic-byte checks, a 2 MB upload limit.
* Audit log of logins (including failures), approvals, settings, inventory and order changes.
* Security headers at the gateway.

## Known limitations

* Payments and subscription billing are simulated by design.
* Docker images and `docker-compose.yml` were written for this project, but the build environment had no Docker daemon. The stack was verified by running every service, worker and the frontend as local processes on PostgreSQL 16 and Redis, with Celery using Redis as the broker. Do a full `docker compose up --build` before the demo.
* Services share one PostgreSQL instance (separate schemas), as allowed for the academic prototype. They can be moved to separate databases without code changes beyond `DATABASE_URL`.
* Reservation expiry auto-cancels orders the store hasn't accepted within `RESERVATION_TTL_MINUTES` (default 30). When the store accepts, the reservation is extended by 72 hours to cover preparation and fulfillment.
* Product images use category illustrations until businesses upload photos.

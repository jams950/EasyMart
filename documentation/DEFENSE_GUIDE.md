# Live Demo & Defense Guide

## Before the presentation
```bash
docker compose up --build -d && docker compose ps        # all services healthy
docker compose exec catalog python -m scripts.run_benchmarks --repeats 5   # fresh numbers for THIS machine
```
Open three windows: the website, RabbitMQ UI (http://localhost:15672 → Queues), and a terminal for `docker compose logs -f worker-analytics`.

## 10-minute demo script
1. **Landing → search "cocacola"** (typo): results from several stores, with the badge "parallel · N workers · ms". Open a product → *Compare prices across stores*.
2. **Customer** (`juan@example.com`): add 2 items → Cart (grouped by store) → Checkout → order page shows "Stock reserved".
3. **Business owner** (`owner@lolainday.ph`, second browser): a toast pops up live (WebSocket) → Orders → Accept → Preparing → Ready → Complete. The customer's tracking page updates live. Inventory → Stock Movements shows reservation → sale.
4. **Overselling:** run `docker compose exec identity pytest -q -s tests/test_reservation_concurrency.py::test_20_concurrent_reservations_for_10_units` → "succeeded=10 rejected=10 available=0".
5. **Parallel computing:** Admin → Platform Analytics → Run benchmark (stores 64, workers 2,4,8). Explain speedup vs the hardware-limit line and why efficiency drops beyond the core count.
6. **Distributed failure:** `docker compose stop worker-analytics`, place an order, and show the message waiting in RabbitMQ (`analytics.events` Ready = 1). `docker compose start worker-analytics`: the message is consumed and the notification arrives. Then replay it: `docker compose exec catalog python -m scripts.replay_events --minutes 5` → the logs show `result=duplicate`.
7. **Live prices:** keep a product page open in one browser (guest is fine). As the owner, edit that product's price. The open page updates by itself with a "was ₱X" badge, carried by outbox → RabbitMQ → analytics worker → Redis → WebSocket.
8. **Duplicate checkout:** `docker compose exec identity pytest -q -s tests/test_idempotent_checkout.py` → 5 identical submits, 1 order, 1 reserved unit.
9. **Admin:** approve "Sunrise Bakery & Mini Mart" → the owner gets a notification and their store appears in Explore Stores (via the `store.upserted` event to the catalog replica).
10. **Access control:** log in as the employee: no Products editing, Analytics, or Billing in the menu. API calls to another store return 403.

## Likely questions
**Is this really distributed, or a monolith split into folders?** Five processes and containers, each with its own port, schema and API. They communicate only over HTTP and RabbitMQ. You can stop any one and the others keep running (for example, with analytics down, customers still order; events wait in the queue).

**Why one PostgreSQL instance?** The brief allows separate schemas for the prototype. No service touches another's schema, so moving to separate databases is a configuration change.

**Why processes, not threads, for search?** Relevance scoring is CPU-bound Python; the GIL would serialize threads. Measured DB time is ~11% of search time.

**Why doesn't speedup keep growing with 8 workers?** The test machine has N cores. Speedup is bounded by the cores and by the serial part (dispatch, merge, sort), per Amdahl's law. Extra workers add context switching and inter-process communication.

**How is overselling prevented?** A conditional `UPDATE … WHERE available >= q`. PostgreSQL row locks serialize concurrent updates and each re-checks the condition; a CHECK constraint backs it up. Multi-item orders reserve in one transaction with rows locked in sorted order (no deadlocks).

**What if the broker is down when an event is created?** It is already committed in the outbox. The relay retries until it is published (at-least-once), and consumers ignore duplicates.

**What if Inventory is down at checkout?** The order is saved, the reservation call fails, and the order is marked rejected with "Inventory service unavailable". Nothing is reserved, and the customer can retry.

**Are payments real?** No. Payments and subscription billing are simulated and clearly labeled.

**What stops a double click from creating two orders?** The browser sends one Idempotency-Key per checkout attempt. The server stores it on the order with a unique constraint per customer, so a repeat returns the first order. If two copies race, the second insert hits the constraint and returns the first order instead.

**Why not Firebase for real-time prices?** Real-time delivery is already built from our own pieces (outbox, RabbitMQ, Redis pub/sub, WebSocket). PostgreSQL gives the atomic conditional update and multi-row transactions the reservation depends on. Checkout always re-prices from the Catalog Service, so the live view is a convenience; correctness never depends on it.

**What did load testing find?** At 100 users, logins failed because bcrypt ran while holding a DB connection, which exhausted the pool. Fixed by releasing the connection before hashing; measured before and after.

# StockSync Architecture

## 1. Services and data ownership

| Service | Port (local) | Schema | Owns | Talks to |
|---|---|---|---|---|
| Identity & Business | 8001 | `identity` | users, customers, businesses, stores, employees, subscription_plans, subscriptions, subscription_invoices, contact_messages | emits `store.upserted`, `business.status_changed` |
| Product Catalog | 8002 | `catalog` | categories, products (standardized), store_products (listings), store_directory (replica) | REST → inventory; consumes store/business/inventory events |
| Inventory & Reservation | 8003 | `inventory` | store_inventory, inventory_movements, reservations | emits `inventory.updated`, `inventory.low_stock`, `reservation.expired` |
| Order Management | 8004 | `orders` | carts, cart_items, orders, order_items, order_status_history, payments (simulated) | REST → catalog, inventory; emits `order.*`; consumes `reservation.expired` |
| Analytics & Notification | 8005 | `analytics` | notifications, sales_facts (read model) | REST → identity; consumes order/inventory/business events; WebSocket |
| (infrastructure) | — | `platform` | event_outbox, processed_events, audit_logs, benchmark_runs, settings | all |

Rule: a service reads and writes **only its own schema** (plus `platform`). The only exceptions are the seed and benchmark scripts, which are tooling, not services.

## 2. Entity relationships (summary)

```
identity.users 1─1 customers
identity.users 1─1 businesses (owner) 1─* stores 1─* employees *─1 users
businesses 1─1 subscriptions *─1 subscription_plans ; subscriptions 1─* subscription_invoices
catalog.categories 1─* products 1─* store_products *─1 store_directory   (UNIQUE store_id+product_id, store_id+sku)
inventory.store_inventory 1─1 store_product (by id)  1─* inventory_movements, 1─* reservations (UNIQUE order_id+inventory_id)
orders.carts 1─* cart_items ; orders 1─* order_items, 1─* order_status_history, 1─1 payments
analytics.sales_facts 1─1 order (by id) ; notifications → user | business[/store]
platform.processed_events UNIQUE(consumer, event_id)
```

Cross-service references (for example `store_inventory.store_product_id` → `catalog.store_products.id`) are **logical IDs without foreign keys**, as in any distributed design. Integrity is maintained by the owning service's API and events.

## 3. Key flows

### Checkout (saga)
1. `POST /api/orders/checkout {store_id}`: one store per checkout.
2. Orders → Catalog `POST /internal/listings/lookup`: authoritative prices and availability.
3. The order is committed as `pending` / `reservation_status=pending`, with a status-history row.
4. Orders → Inventory `POST /internal/reservations`: an atomic, all-or-nothing reservation.
5. 200 → `reserved`, and that store's cart lines are removed. 409 → order `rejected` with the reason; nothing is held.
6. An `order.created` event is committed with the final state → analytics builds the sales fact and notifies the customer and the store live.

### Order lifecycle
`pending → confirmed → preparing → ready_for_pickup | out_for_delivery → completed`, and `pending|confirmed|… → cancelled`, `pending → rejected`.
* confirmed: Inventory `extend` (hold stock 72 h)
* cancelled/rejected: Inventory `release` (stock returns to available)
* completed: Inventory `commit` (reserved stock leaves as a sale); simulated payment marked paid
* no acceptance within the TTL: the beat job expires the reservation → `reservation.expired` → the Order Service cancels.

### Product creation
Catalog matches or creates a standardized product (barcode, else brand+name+unit), creates the store listing, then calls Inventory to create the stock record **before committing**. If Inventory is unreachable, the listing is rolled back (503).

## 4. Consistency model
* Within a service: ACID transactions.
* Between services: synchronous REST where the user needs an immediate answer (reservation), and eventual consistency through the outbox for everything else (search stock snapshots, analytics, notifications). The UI says so: search shows "updated X ago", and a sale is only guaranteed at reservation.

## 5. Scaling notes
* API services are stateless (JWT, no server sessions), so you can scale them with more containers behind nginx.
* Celery consumer groups scale independently (`docker compose up --scale worker-analytics=3`). The idempotency ledger makes concurrent consumers safe.
* The search pool size is set by `SEARCH_DEFAULT_WORKERS` / `SEARCH_MAX_WORKERS`; match it to CPU cores.

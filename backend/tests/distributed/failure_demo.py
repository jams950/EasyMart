"""Test 4 - Distributed service failure (worker outage, recovery, duplicates, consistency).

    # Docker Compose
    python -m tests.distributed.failure_demo --base http://localhost:8080 \
        --stop "docker compose stop worker-analytics" --start "docker compose start worker-analytics"

    # Local processes
    python -m tests.distributed.failure_demo --direct \
        --stop "pkill -f 'Q analytics.events'" --start "<command that starts the analytics worker>"

Steps
 1. Stop the analytics worker.
 2. Place a real order through the API (Order Service -> Inventory Service via REST).
    The order.created event is committed to the outbox and published to RabbitMQ,
    but nobody consumes it -> the analytics read model does NOT contain the order.
 3. Restart the worker -> the pending message is delivered and processed.
 4. Re-publish the same event twice (simulated duplicate delivery) -> ignored.
 5. Check cross-service consistency (order total == sales fact total, reserved stock
    == ordered quantity, exactly one processed_events row).
"""
import argparse
import os
import subprocess
import sys
import time

import httpx
from sqlalchemy import text

from shared.db import engine

PORTS = {"identity": 8001, "catalog": 8002, "inventory": 8003, "orders": 8004, "analytics": 8005}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:8080")
    ap.add_argument("--direct", action="store_true", help="call local service ports instead of the gateway")
    ap.add_argument("--stop", required=True)
    ap.add_argument("--start", required=True)
    a = ap.parse_args()
    url = (lambda svc, p: f"http://localhost:{PORTS[svc]}/api/{svc}{p}") if a.direct else (lambda svc, p: f"{a.base}/api/{svc}{p}")

    def step(msg):
        print(f"\n== {msg}")

    def q(sql, **kw):
        with engine.connect() as c:
            return c.execute(text(sql), kw).scalar()

    tok = httpx.post(url("identity", "/auth/login"), json={"email": "ana@example.com", "password": "Demo@1234"}).json()["access_token"]
    H = {"Authorization": f"Bearer {tok}"}
    hit = next(h for h in httpx.get(url("catalog", "/search"), params={"q": "", "in_stock": "true", "page_size": 100}).json()["items"]
               if h["available_quantity"] >= 5)

    step("1. Stopping analytics worker")
    subprocess.run(a.stop, shell=True, check=False)
    time.sleep(3)

    step("2. Placing an order while the worker is down")
    httpx.post(url("orders", "/cart/items"), headers=H, json={"store_product_id": hit["listing_id"], "quantity": 2}).raise_for_status()
    r = httpx.post(url("orders", "/checkout"), headers=H, json={"store_id": hit["store_id"], "fulfillment_type": "pickup"})
    r.raise_for_status()
    order = r.json()
    print(f"   order {order['order_number']} id={order['id']} status={order['status']} reservation={order['reservation_status']}")
    time.sleep(4)
    published = q("SELECT published_at IS NOT NULL FROM platform.event_outbox WHERE event_type='order.created' "
                  "AND (payload->>'order_id')::int = :o", o=order["id"])
    fact_before = q("SELECT count(*) FROM analytics.sales_facts WHERE order_id = :o", o=order["id"])
    print(f"   event published to broker: {published}; analytics has the order: {bool(fact_before)}")
    assert published and fact_before == 0, "expected event queued but not yet consumed"

    step("3. Restarting the worker; waiting for the queued message to be processed")
    subprocess.Popen(a.start, shell=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    t0 = time.time()
    while time.time() - t0 < 60 and not q("SELECT count(*) FROM analytics.sales_facts WHERE order_id = :o", o=order["id"]):
        time.sleep(1)
    recovered = q("SELECT count(*) FROM analytics.sales_facts WHERE order_id = :o", o=order["id"])
    print(f"   processed after restart: {bool(recovered)} ({time.time() - t0:.1f}s)")
    assert recovered == 1

    step("4. Delivering the same event twice more (duplicate delivery)")
    eid = q("SELECT event_id::text FROM platform.event_outbox WHERE event_type='order.created' AND (payload->>'order_id')::int = :o", o=order["id"])
    notes_before = q("SELECT count(*) FROM analytics.notifications WHERE link LIKE :l", l=f"%/orders/{order['id']}")
    for _ in range(2):
        subprocess.run([sys.executable, "-m", "scripts.replay_events", "--event-id", eid], check=True, env={**os.environ})
    time.sleep(5)
    notes_after = q("SELECT count(*) FROM analytics.notifications WHERE link LIKE :l", l=f"%/orders/{order['id']}")
    ledger = q("SELECT count(*) FROM platform.processed_events WHERE event_id = :e AND consumer = 'analytics'", e=eid)
    print(f"   notifications before/after duplicates: {notes_before}/{notes_after}; processed_events rows: {ledger}")
    assert notes_before == notes_after and ledger == 1

    step("5. Cross-service consistency checks")
    o_total = q("SELECT total FROM orders.orders WHERE id = :o", o=order["id"])
    f_total = q("SELECT total FROM analytics.sales_facts WHERE order_id = :o", o=order["id"])
    reserved = q("SELECT coalesce(sum(quantity),0) FROM inventory.reservations WHERE order_id = :o AND status='active'", o=order["id"])
    ordered = q("SELECT sum(quantity) FROM orders.order_items WHERE order_id = :o", o=order["id"])
    negative = q("SELECT count(*) FROM inventory.store_inventory WHERE available_quantity < 0 OR reserved_quantity < 0")
    print(f"   order total {o_total} == analytics total {f_total}: {o_total == f_total}")
    print(f"   reserved units {reserved} == ordered units {ordered}: {reserved == ordered}")
    print(f"   inventory rows with negative stock: {negative}")
    assert o_total == f_total and reserved == ordered and negative == 0

    httpx.post(url("orders", f"/orders/{order['id']}/cancel"), headers=H, json={"reason": "failure test cleanup"})
    print("\nPASS: no message lost, duplicates ignored, data consistent across services.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

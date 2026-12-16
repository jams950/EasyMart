"""Duplicate-transaction test: the same checkout sent 5 times at the same instant
(double click / network retry) must create exactly ONE order and ONE reservation.

Integration test: needs the five services running (docker compose or locally).
Skipped automatically when they are not reachable."""
import os
import threading
import uuid

import httpx
import pytest
from sqlalchemy import text

from shared.db import engine

DIRECT = os.getenv("STOCKSYNC_BASE") is None
BASE = os.getenv("STOCKSYNC_BASE", "")
PORTS = {"identity": 8001, "catalog": 8002, "inventory": 8003, "orders": 8004}


def url(svc: str, path: str) -> str:
    return f"http://localhost:{PORTS[svc]}/api/{svc}{path}" if DIRECT else f"{BASE}/api/{svc}{path}"


def _up() -> bool:
    try:
        return all(httpx.get(url(s, "/health"), timeout=1).status_code == 200 for s in PORTS)
    except httpx.HTTPError:
        return False


pytestmark = pytest.mark.skipif(not _up(), reason="services not running")


def test_concurrent_duplicate_checkouts_create_one_order():
    tok = httpx.post(url("identity", "/auth/login"), json={"email": "carlo@example.com", "password": "Demo@1234"}).json()["access_token"]
    h = {"Authorization": f"Bearer {tok}"}
    hit = next(i for i in httpx.get(url("catalog", "/search"), params={"in_stock": "true", "page_size": 100}).json()["items"]
               if i["available_quantity"] >= 3)
    cart = httpx.get(url("orders", "/cart"), headers=h).json()
    for g in cart["groups"]:  # start from a clean cart
        for it in g["items"]:
            httpx.delete(url("orders", f"/cart/items/{it['id']}"), headers=h)
    httpx.post(url("orders", "/cart/items"), headers=h, json={"store_product_id": hit["listing_id"], "quantity": 1}).raise_for_status()

    key = str(uuid.uuid4())
    barrier = threading.Barrier(5)
    results: list[tuple[int, int | None]] = []

    def go():
        barrier.wait()
        r = httpx.post(url("orders", "/checkout"), headers={**h, "Idempotency-Key": key}, timeout=30,
                       json={"store_id": hit["store_id"], "fulfillment_type": "pickup"})
        results.append((r.status_code, r.json().get("id")))

    threads = [threading.Thread(target=go) for _ in range(5)]
    [t.start() for t in threads]
    [t.join() for t in threads]

    with engine.connect() as c:
        orders = c.execute(text("SELECT id FROM orders.orders WHERE idempotency_key = :k"), {"k": key}).scalars().all()
        reserved = c.execute(text("SELECT coalesce(sum(quantity), 0) FROM inventory.reservations WHERE order_id = :o"),
                             {"o": orders[0]}).scalar()
    print(f"\nresponses={sorted(results)} orders_created={len(orders)} units_reserved={reserved}")
    assert len(orders) == 1                                   # one order
    assert {oid for _, oid in results} == {orders[0]}         # every caller got that same order
    assert all(code in (200, 201) for code, _ in results)
    assert sum(1 for code, _ in results if code == 201) == 1  # created once, replayed four times
    assert reserved == 1                                      # stock reserved once
    httpx.post(url("orders", f"/orders/{orders[0]}/cancel"), headers=h, json={"reason": "test cleanup"})

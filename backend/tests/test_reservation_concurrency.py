"""Test 3 - Simultaneous inventory reservation.
20 customers try to reserve 1 unit each of an item with 10 units, at the same moment,
each in its own DB connection/transaction (real concurrency at the database)."""
import threading

from sqlalchemy import func, select

from shared.db import SessionLocal
from services.inventory_service import logic
from services.inventory_service.models import Reservation, StoreInventory


def _attempt(spid: int, order_id: int, barrier: threading.Barrier, results: dict):
    db = SessionLocal()
    try:
        barrier.wait()  # release all threads simultaneously
        logic.reserve_order(db, order_id, [(spid, 1)], ttl_minutes=30)
        db.commit()
        results[order_id] = "ok"
    except logic.ReservationFailed:
        db.rollback()
        results[order_id] = "rejected"
    finally:
        db.close()


def test_20_concurrent_reservations_for_10_units(db, inventory_row):
    results: dict[int, str] = {}
    barrier = threading.Barrier(20)
    base = 7_000_000 + inventory_row.id * 100
    threads = [threading.Thread(target=_attempt, args=(inventory_row.store_product_id, base + i, barrier, results))
               for i in range(20)]
    [t.start() for t in threads]
    [t.join() for t in threads]

    db.expire_all()
    inv = db.get(StoreInventory, inventory_row.id)
    ok = [k for k, v in results.items() if v == "ok"]
    active = db.scalar(select(func.count()).select_from(Reservation).where(Reservation.inventory_id == inv.id,
                                                                          Reservation.status == "active"))
    reserved_units = db.scalar(select(func.coalesce(func.sum(Reservation.quantity), 0))
                               .where(Reservation.inventory_id == inv.id))
    print(f"\nsucceeded={len(ok)} rejected={list(results.values()).count('rejected')} "
          f"available={inv.available_quantity} reserved={inv.reserved_quantity}")
    assert len(results) == 20
    assert len(ok) == 10                      # exactly 10 succeed
    assert inv.available_quantity == 0        # never negative
    assert inv.reserved_quantity == 10
    assert active == 10 and reserved_units == 10  # no duplicate successful reservations


def test_multi_item_order_is_all_or_nothing(db, inventory_row):
    try:
        logic.reserve_order(db, 8_000_001, [(inventory_row.store_product_id, 4), (123456789012, 1)], 30)
        db.commit()
        raise AssertionError("expected failure")
    except logic.ReservationFailed:
        db.rollback()
    db.expire_all()
    inv = db.get(StoreInventory, inventory_row.id)
    assert inv.available_quantity == 10 and inv.reserved_quantity == 0  # first item rolled back too


def test_release_is_idempotent_and_restores_stock(db, inventory_row):
    logic.reserve_order(db, 8_000_002, [(inventory_row.store_product_id, 4)], 30)
    db.commit()
    assert logic.release_order(db, 8_000_002) == 1
    db.commit()
    assert logic.release_order(db, 8_000_002) == 0  # second release does nothing
    db.commit()
    db.expire_all()
    inv = db.get(StoreInventory, inventory_row.id)
    assert (inv.available_quantity, inv.reserved_quantity) == (10, 0)


def test_reservation_retry_is_idempotent(db, inventory_row):
    a = logic.reserve_order(db, 8_000_003, [(inventory_row.store_product_id, 2)], 30)
    db.commit()
    b = logic.reserve_order(db, 8_000_003, [(inventory_row.store_product_id, 2)], 30)  # e.g. HTTP retry
    db.commit()
    db.expire_all()
    assert [r.reservation_id for r in a] == [r.reservation_id for r in b]
    assert db.get(StoreInventory, inventory_row.id).available_quantity == 8


def test_expiry_releases_stock(db, inventory_row):
    from datetime import timedelta
    logic.reserve_order(db, 8_000_004, [(inventory_row.store_product_id, 5)], 30)
    db.commit()
    r = db.scalar(select(Reservation).where(Reservation.order_id == 8_000_004))
    r.expires_at = logic.now() - timedelta(minutes=1)
    db.commit()
    assert 8_000_004 in logic.expire_due(db)
    db.commit()
    db.expire_all()
    assert db.get(StoreInventory, inventory_row.id).available_quantity == 10
    assert db.get(Reservation, r.id).status == "expired"


def test_stock_out_cannot_go_negative(db, inventory_row):
    try:
        logic.adjust(db, inventory_row, "stock_out", 11, "too many", None)
        raise AssertionError("expected failure")
    except logic.ReservationFailed:
        db.rollback()


def test_accepted_order_reservation_is_extended(db, inventory_row):
    from datetime import timedelta
    logic.reserve_order(db, 8_000_005, [(inventory_row.store_product_id, 1)], ttl_minutes=1)
    db.commit()
    assert logic.extend_order(db, 8_000_005) == 1
    db.commit()
    r = db.scalar(select(Reservation).where(Reservation.order_id == 8_000_005))
    assert r.expires_at > logic.now() + timedelta(hours=24)
    assert 8_000_005 not in logic.expire_due(db)
    db.rollback()

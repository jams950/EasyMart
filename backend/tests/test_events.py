"""Distributed messaging: idempotent consumers make duplicate deliveries harmless."""
import uuid

from sqlalchemy import select, text

from shared.db import SessionLocal

from services.analytics_service import consumers as analytics
from services.analytics_service.models import Notification


def test_duplicate_event_applied_once(db):
    eid = str(uuid.uuid4())
    event = {"event_id": eid, "event_type": "inventory.low_stock", "payload": {
        "store_product_id": 1, "store_id": 999_998, "business_id": 999_998, "product_name": "Dup Test",
        "available_quantity": 1, "threshold": 5}}
    assert analytics.handle(event) == "ok"
    assert analytics.handle(event) == "duplicate"   # redelivery
    assert analytics.handle(event) == "duplicate"
    n = db.scalars(select(Notification).where(Notification.business_id == 999_998)).all()
    assert len(n) == 1
    db.execute(text("DELETE FROM analytics.notifications WHERE business_id = 999998"))
    db.execute(text("DELETE FROM platform.processed_events WHERE event_id = :e"), {"e": eid})
    db.commit()


def test_price_change_is_broadcast_once():
    """listing.price_changed -> analytics consumer -> Redis channel every browser listens on.
    A redelivered event must not broadcast again."""
    import json
    import time

    import redis

    from shared.config import settings

    r = redis.Redis.from_url(settings.redis_url)
    ps = r.pubsub()
    ps.subscribe(analytics.PRICE_CHANNEL)
    ps.get_message(timeout=1)  # subscribe confirmation
    eid = str(uuid.uuid4())
    event = {"event_id": eid, "event_type": "listing.price_changed", "payload": {
        "listing_id": 42, "product_id": 1, "store_id": 1, "store_name": "Test Store", "name": "Rice",
        "old_price": "100.00", "new_price": "95.00", "changed_at": "2026-12-14T00:00:00+00:00"}}
    assert analytics.handle(event) == "ok"
    assert analytics.handle(event) == "duplicate"
    got, deadline = [], time.time() + 2
    while time.time() < deadline:
        m = ps.get_message(timeout=0.2)
        if m and m["type"] == "message":
            got.append(json.loads(m["data"]))
    assert len(got) == 1 and got[0]["type"] == "price_changed" and got[0]["new_price"] == "95.00"
    ps.close()
    with SessionLocal() as db:
        db.execute(text("DELETE FROM platform.processed_events WHERE event_id = :e"), {"e": eid})
        db.commit()

"""Analytics & notification consumers (queue analytics.events). Builds the sales_facts
read model and creates notifications, then pushes them to WebSocket clients via
Redis pub/sub (channel per user and per business)."""
import json
import logging
from datetime import datetime, timezone
from decimal import Decimal

import redis
from sqlalchemy.dialects.postgresql import insert

from shared.config import settings
from shared.db import SessionLocal
from shared.events import claim_event

from .models import Notification, SalesFact

log = logging.getLogger("stocksync.analytics.consumer")
CONSUMER = "analytics"
_redis = None

STATUS_TEXT = {
    "confirmed": "was confirmed by the store", "preparing": "is being prepared",
    "ready_for_pickup": "is ready for pickup", "out_for_delivery": "is out for delivery",
    "completed": "is completed. Thank you for shopping local!", "cancelled": "was cancelled",
    "rejected": "was rejected",
}


def _r():
    global _redis
    if _redis is None:
        _redis = redis.Redis.from_url(settings.redis_url)
    return _redis


def _notify(db, pending: list, **kw) -> None:
    n = Notification(created_at=datetime.now(timezone.utc), **kw)
    db.add(n)
    pending.append(n)


def _publish(pending: list[Notification]) -> None:
    for n in pending:
        msg = json.dumps({"type": "notification", "id": n.id, "kind": n.kind, "title": n.title, "body": n.body,
                          "link": n.link, "created_at": n.created_at.isoformat()})
        try:
            if n.user_id:
                _r().publish(f"notify:user:{n.user_id}", msg)
            if n.business_id:
                _r().publish(f"notify:business:{n.business_id}", msg)
        except redis.RedisError as exc:  # notifications are still stored; live push is best-effort
            log.warning("redis publish failed: %s", exc)


PRICE_CHANNEL = "broadcast:prices"


def _broadcast_price(p: dict) -> None:
    """Price changes are public information: pushed to every connected browser."""
    msg = json.dumps({"type": "price_changed", **p})
    try:
        _r().publish(PRICE_CHANNEL, msg)
    except redis.RedisError as exc:
        log.warning("redis publish failed: %s", exc)


def _upsert_fact(db, p: dict) -> None:
    values = dict(order_id=p["order_id"], order_number=p["order_number"], business_id=p["business_id"],
                  store_id=p["store_id"], store_name=p["store_name"], customer_user_id=p["customer_user_id"],
                  status=p["status"], fulfillment_type=p["fulfillment_type"], total=Decimal(p["total"]),
                  item_count=sum(i["quantity"] for i in p["items"]), items=p["items"],
                  created_at=datetime.fromisoformat(p["created_at"]),
                  completed_at=datetime.now(timezone.utc) if p["status"] == "completed" else None)
    stmt = insert(SalesFact).values(**values)
    update = {"status": stmt.excluded.status}
    if p["status"] == "completed":
        update["completed_at"] = stmt.excluded.completed_at
    db.execute(stmt.on_conflict_do_update(index_elements=["order_id"], set_=update))


def handle(event: dict) -> str:
    pending: list[Notification] = []
    with SessionLocal() as db:
        if not claim_event(db, CONSUMER, event["event_id"], event["event_type"]):
            db.rollback()
            return "duplicate"
        et, p = event["event_type"], event["payload"]
        if et == "order.created":
            _upsert_fact(db, p)
            if p["status"] == "rejected":
                _notify(db, pending, user_id=p["customer_user_id"], kind="order", title=f"Order {p['order_number']} not placed",
                        body=p.get("status_reason") or "Some items are no longer available.", link=f"/app/orders/{p['order_id']}")
            else:
                _notify(db, pending, user_id=p["customer_user_id"], kind="order", title=f"Order {p['order_number']} placed",
                        body=f"Your order at {p['store_name']} is waiting for the store to confirm.",
                        link=f"/app/orders/{p['order_id']}")
                _notify(db, pending, business_id=p["business_id"], store_id=p["store_id"], kind="new_order",
                        title=f"New order {p['order_number']}",
                        body=f"₱{Decimal(p['total']):,.2f} · {sum(i['quantity'] for i in p['items'])} item(s) · {p['fulfillment_type']}",
                        link=f"/business/orders/{p['order_id']}")
        elif et == "order.status_changed":
            _upsert_fact(db, p)
            text_ = STATUS_TEXT.get(p["status"])
            if text_:
                body = f"Your order from {p['store_name']} {text_}"
                if p["status"] in ("cancelled", "rejected") and p.get("status_reason"):
                    body += f" ({p['status_reason']})"
                _notify(db, pending, user_id=p["customer_user_id"], kind="order_status",
                        title=f"Order {p['order_number']} update", body=body, link=f"/app/orders/{p['order_id']}")
            if p["status"] == "cancelled":
                _notify(db, pending, business_id=p["business_id"], store_id=p["store_id"], kind="order_cancelled",
                        title=f"Order {p['order_number']} cancelled", body=p.get("status_reason") or "Order cancelled",
                        link=f"/business/orders/{p['order_id']}")
        elif et == "inventory.low_stock":
            _notify(db, pending, business_id=p["business_id"], store_id=p["store_id"], kind="low_stock",
                    title=f"Low stock: {p['product_name']}",
                    body=f"Only {p['available_quantity']} left (alert threshold {p['threshold']}).",
                    link="/business/inventory")
        elif et == "business.status_changed":
            msgs = {"approved": ("Your business is approved! 🎉", "Your products are now visible in the StockSync marketplace."),
                    "rejected": ("Business application not approved", p.get("reason") or "Please contact support."),
                    "suspended": ("Business suspended", p.get("reason") or "Please contact support.")}
            if p["status"] in msgs:
                t, b = msgs[p["status"]]
                _notify(db, pending, user_id=p["owner_user_id"], kind="business", title=t, body=b, link="/business")
        db.commit()
    _publish(pending)
    if et == "listing.price_changed":
        _broadcast_price(p)
    return "ok"

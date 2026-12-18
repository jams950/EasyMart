"""Order event consumers (queue orders.events)."""
from shared.db import SessionLocal
from shared.events import claim_event, emit

from . import logic
from .models import Order

CONSUMER = "orders"


def handle(event: dict) -> str:
    with SessionLocal() as db:
        if not claim_event(db, CONSUMER, event["event_id"], event["event_type"]):
            db.rollback()
            return "duplicate"
        if event["event_type"] == "reservation.expired":
            o = db.get(Order, event["payload"]["order_id"], with_for_update=True)
            # Stock was already released by the Inventory Service; just cancel the order.
            if o and o.status == "pending" and o.reservation_status == "reserved":
                o.reservation_status = "expired"
                logic.record_status(db, o, "cancelled", "Store did not confirm in time; reservation expired", None)
                # An unconfirmed payment ends as EXPIRED (a confirmed one becomes a refund the store owes).
                logic.close_payment(db, o, "Store did not confirm in time; reservation expired", expired=True)
                db.flush()
                emit(db, "order.status_changed", logic.order_event_payload(o), logic.SERVICE)
        db.commit()
        return "ok"

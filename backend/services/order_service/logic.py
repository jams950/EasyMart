"""Order workflow: status transitions and their side effects on inventory."""
import secrets
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from shared.config import settings
from shared.events import emit
from shared.http import ServiceUnavailable, call_service

from .models import Order, OrderStatusHistory

SERVICE = "orders"

TRANSITIONS: dict[str, set[str]] = {
    "pending": {"confirmed", "rejected", "cancelled"},
    "confirmed": {"preparing", "cancelled"},
    "preparing": {"ready_for_pickup", "out_for_delivery", "cancelled"},
    "ready_for_pickup": {"completed", "cancelled"},
    "out_for_delivery": {"completed", "cancelled"},
}
CUSTOMER_CANCELLABLE = {"pending", "confirmed"}
LABELS = {"pending": "Pending", "confirmed": "Confirmed", "preparing": "Preparing", "ready_for_pickup": "Ready for Pickup",
          "out_for_delivery": "Out for Delivery", "completed": "Completed", "cancelled": "Cancelled", "rejected": "Rejected"}


def now() -> datetime:
    return datetime.now(timezone.utc)


def new_order_number() -> str:
    return f"SS-{now():%y%m%d}-{secrets.token_hex(3).upper()}"


def order_event_payload(o: Order) -> dict:
    return {"order_id": o.id, "order_number": o.order_number, "status": o.status, "customer_user_id": o.customer_user_id,
            "business_id": o.business_id, "store_id": o.store_id, "store_name": o.store_name, "total": str(o.total),
            "fulfillment_type": o.fulfillment_type, "status_reason": o.status_reason,
            "created_at": o.created_at.isoformat() if o.created_at else now().isoformat(),
            "items": [{"store_product_id": i.store_product_id, "name": i.product_name, "quantity": i.quantity,
                       "line_total": str(i.line_total)} for i in o.items]}


def record_status(db: Session, o: Order, status: str, note: str | None, actor: int | None) -> None:
    o.status = status
    o.status_reason = note if status in ("cancelled", "rejected") else o.status_reason
    db.add(OrderStatusHistory(order_id=o.id, status=status, note=note, actor_user_id=actor, created_at=now()))


def _inventory(path: str, json: dict | None = None) -> dict:
    code, body = call_service("POST", settings.inventory_url, f"/api/inventory/internal{path}", json=json or {})
    if code >= 400:
        raise HTTPException(502, f"Inventory service error: {body}")
    return body


def transition(db: Session, o: Order, new_status: str, note: str | None, actor: int | None) -> Order:
    allowed = TRANSITIONS.get(o.status, set())
    if new_status not in allowed:
        raise HTTPException(409, f"Cannot move an order from {LABELS[o.status]} to {LABELS.get(new_status, new_status)}")
    if new_status == "ready_for_pickup" and o.fulfillment_type != "pickup":
        raise HTTPException(409, "This is a delivery order; use Out for Delivery")
    if new_status == "out_for_delivery" and o.fulfillment_type != "delivery":
        raise HTTPException(409, "This is a pickup order; use Ready for Pickup")
    if new_status in ("rejected", "cancelled") and not note:
        note = "Rejected by store" if new_status == "rejected" else "Cancelled"
    try:
        # Side effects on inventory first: if they fail, the order status is not changed.
        if new_status in ("rejected", "cancelled") and o.reservation_status == "reserved":
            _inventory(f"/reservations/{o.id}/release", {"reason": f"order {new_status}"})
            o.reservation_status = "released"
        elif new_status == "confirmed" and o.reservation_status == "reserved":
            _inventory(f"/reservations/{o.id}/extend")
        elif new_status == "completed" and o.reservation_status == "reserved":
            _inventory(f"/reservations/{o.id}/commit")
            o.reservation_status = "committed"
    except ServiceUnavailable:
        raise HTTPException(503, "Inventory service unavailable; status not changed. Please retry.")
    record_status(db, o, new_status, note, actor)
    if new_status == "completed":
        o.completed_at = now()
        if o.payment and o.payment.status == "unpaid":
            o.payment.status = "simulated_paid"
    if new_status in ("cancelled", "rejected") and o.payment and o.payment.status == "simulated_paid":
        o.payment.status = "refunded_simulated"
    db.flush()
    emit(db, "order.status_changed", order_event_payload(o), SERVICE)
    return o

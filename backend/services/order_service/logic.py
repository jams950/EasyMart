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
    # "ready_for_pickup" doubles as "Ready for Delivery" on delivery orders (same stored value, its own label).
    "ready_for_pickup": {"out_for_delivery", "completed", "cancelled"},
    "out_for_delivery": {"completed", "cancelled"},
}
CUSTOMER_CANCELLABLE = {"pending", "confirmed"}
# The customer may confirm receipt once the order is in their hands' reach.
CUSTOMER_RECEIVABLE = {"pickup": {"ready_for_pickup"}, "delivery": {"out_for_delivery"}}
LABELS = {"pending": "Order Placed", "confirmed": "Order Confirmed", "preparing": "Preparing Order",
          "ready_for_pickup": "Ready for Pickup", "out_for_delivery": "Out for Delivery", "completed": "Completed",
          "cancelled": "Cancelled", "rejected": "Rejected"}
DELIVERY_LABELS = {**LABELS, "ready_for_pickup": "Ready for Delivery", "completed": "Delivered"}
PAID = {"paid", "simulated_paid"}


def label(status: str, fulfillment: str) -> str:
    return (DELIVERY_LABELS if fulfillment == "delivery" else LABELS).get(status, status)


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
        raise HTTPException(409, f"Cannot move an order from {label(o.status, o.fulfillment_type)} to "
                                 f"{label(new_status, o.fulfillment_type)}")
    if new_status == "out_for_delivery" and o.fulfillment_type != "delivery":
        raise HTTPException(409, "This is a pickup order; use Ready for Pickup")
    if new_status == "completed" and o.status == "ready_for_pickup" and o.fulfillment_type == "delivery":
        raise HTTPException(409, "Send the order out for delivery first")
    if new_status == "completed" and o.payment and o.payment.method != "cash" and o.payment.status not in PAID:
        # Never treat an e-wallet or bank payment as received until someone has verified it.
        raise HTTPException(409, "Verify the customer's payment before completing this order")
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
        if o.payment and o.payment.method == "cash" and o.payment.status == "unpaid":
            o.payment.status = "paid"  # cash collected on delivery or at pickup
    if new_status in ("cancelled", "rejected") and o.payment:
        o.payment.status = {"simulated_paid": "refunded_simulated", "paid": "refund_pending"}.get(o.payment.status, "void")
    db.flush()
    emit(db, "order.status_changed", order_event_payload(o), SERVICE)
    return o

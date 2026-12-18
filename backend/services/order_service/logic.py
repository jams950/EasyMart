"""Order workflow: status transitions, their side effects on inventory, and payment status rules."""
import re
import secrets
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from shared.config import settings
from shared.events import emit
from shared.http import ServiceUnavailable, call_service

from .models import Order, OrderStatusHistory, PaymentEvent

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
# Only a payment the store has confirmed counts as paid. "simulated_paid" (placeholder in the original sample
# data) is deliberately NOT included: nobody ever verified those.
PAID = {"paid"}

# Payment status machine. Anything not listed is refused, so a payment can never jump to "paid" except
# through the store's own check (or the store collecting cash), and final states stay final.
PAYMENT_FLOW: dict[str, set[str]] = {
    "unpaid": {"paid", "void", "expired"},                                  # cash
    "awaiting_payment": {"pending_verification", "void", "expired"},
    "pending_verification": {"pending_verification", "paid", "payment_rejected", "void", "expired"},
    "payment_rejected": {"pending_verification", "void", "expired"},
    "paid": {"refund_pending"},
    "simulated_paid": {"refunded_simulated"},
}
# Who may cause each target status. "system" = automatic (checkout, cancellation, expiry).
PAYMENT_ACTORS: dict[str, set[str]] = {
    "pending_verification": {"customer"},
    "paid": {"owner", "employee"},           # only the store can see money arrive in its own account
    "payment_rejected": {"owner", "employee"},
    "void": {"system"}, "expired": {"system"}, "refund_pending": {"system"}, "refunded_simulated": {"system"},
}


def normalize_reference(ref: str | None) -> str | None:
    """Reference as stored: trimmed. Comparisons ignore spaces and case (same rule as uq_payment_reference)."""
    ref = (ref or "").strip()
    return ref or None


def reference_key(ref: str) -> str:
    return re.sub(r"\s", "", ref).upper()


def record_payment_event(db: Session, o: Order, from_status: str | None, to_status: str, actor: int | None,
                         role: str, note: str | None = None) -> None:
    db.add(PaymentEvent(payment_id=o.payment.id, order_id=o.id, from_status=from_status, to_status=to_status,
                        reference=o.payment.reference, amount=o.payment.amount, note=note, actor_user_id=actor,
                        actor_role=role, created_at=now()))


def set_payment_status(db: Session, o: Order, new: str, actor: int | None, role: str, note: str | None = None) -> None:
    """The only way a payment status changes after checkout. Refuses anything outside PAYMENT_FLOW /
    PAYMENT_ACTORS, checks the amount still matches the order total, and records the change."""
    p = o.payment
    if p is None:
        raise HTTPException(409, "This order has no payment record")
    if new not in PAYMENT_FLOW.get(p.status, set()):
        raise HTTPException(409, f"A payment that is {p.status.replace('_', ' ')} cannot become {new.replace('_', ' ')}")
    if role not in PAYMENT_ACTORS.get(new, set()):
        raise HTTPException(403, "You are not allowed to change this payment")
    if new == "paid":
        if p.amount != o.total:
            raise HTTPException(409, f"Payment amount {p.amount} does not match the order total {o.total}")
        if p.method != "cash" and not p.reference:
            raise HTTPException(409, "There is no payment reference to verify")
    old = p.status
    p.status = new
    record_payment_event(db, o, old, new, actor, role, note)


def close_payment(db: Session, o: Order, reason: str, expired: bool = False) -> None:
    """Order ended without being completed: settle the payment. A confirmed payment becomes a refund the store
    owes; anything not confirmed becomes void (cancelled/rejected) or expired (store did not confirm in time)."""
    if not o.payment:
        return
    target = {"paid": "refund_pending", "simulated_paid": "refunded_simulated"}.get(
        o.payment.status, "expired" if expired else "void")
    if target in PAYMENT_FLOW.get(o.payment.status, set()):
        set_payment_status(db, o, target, None, "system", reason)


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


def transition(db: Session, o: Order, new_status: str, note: str | None, actor: int | None,
               actor_role: str = "system") -> Order:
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
        # Cash counts as paid only when the store hands the order over and takes the money. A customer pressing
        # "Order received" proves nothing about cash, so the payment stays unpaid until the store records it.
        if o.payment and o.payment.method == "cash" and o.payment.status == "unpaid" and actor_role in ("owner", "employee"):
            set_payment_status(db, o, "paid", actor, actor_role, "Cash collected when the order was handed over")
    if new_status in ("cancelled", "rejected"):
        close_payment(db, o, f"Order {new_status}" + (f": {note}" if note else ""))
    db.flush()
    emit(db, "order.status_changed", order_event_payload(o), SERVICE)
    return o

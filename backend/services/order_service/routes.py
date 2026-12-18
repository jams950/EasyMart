from datetime import timedelta
from decimal import Decimal

from fastapi.encoders import jsonable_encoder
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from shared.config import settings
from shared.db import get_db
from shared.events import audit, emit
from shared.http import ServiceUnavailable, call_or_503, call_service
from shared.schemas import client_ip
from shared.security import Principal, get_principal, require_internal, require_roles

from . import logic
from .models import Cart, CartItem, Order, OrderItem, Payment, ProductReview

router = APIRouter(tags=["orders"])
internal = APIRouter(prefix="/internal", tags=["internal"], dependencies=[Depends(require_internal)])
customer_only = require_roles("customer")
staff = require_roles("owner", "employee", "admin")
DELIVERY_FEE = Decimal("49.00")


class CartItemIn(BaseModel):
    store_product_id: int
    quantity: int = Field(default=1, ge=1, le=999)


class CartQtyIn(BaseModel):
    quantity: int = Field(ge=1, le=999)


class CheckoutIn(BaseModel):
    store_id: int
    fulfillment_type: str = Field(pattern="^(pickup|delivery)$")
    delivery_address: str | None = Field(default=None, max_length=500)
    contact_phone: str | None = Field(default=None, max_length=40)
    notes: str | None = Field(default=None, max_length=1000)
    # Offered methods only. ("simulated_gcash" / "simulated_maya" are the stored names for GCash / Maya sent directly
    # to the store; card and generic e-wallet existed only in the original sample data and can no longer be chosen.)
    payment_method: str = Field(default="cash", pattern="^(cash|simulated_gcash|simulated_maya|bank_transfer)$")
    # GCash / Maya / bank transfer: the customer's transaction reference, checked by the store before the order completes.
    payment_reference: str | None = Field(default=None, max_length=64)
    # Selected cart lines (cart checkboxes). Omitted = every line from this store.
    item_ids: list[int] | None = Field(default=None, max_length=200)


class PaymentRefIn(BaseModel):
    reference: str = Field(min_length=4, max_length=64)


class PaymentReviewIn(BaseModel):
    # verify / reject: GCash, Maya or bank reference checked against the store's account.
    # collected: cash received by the store (on delivery or at pickup).
    action: str = Field(pattern="^(verify|reject|collected)$")
    note: str | None = Field(default=None, max_length=300)


class ReviewIn(BaseModel):
    order_item_id: int
    rating: int = Field(ge=1, le=5)
    comment: str | None = Field(default=None, max_length=2000)


class ReplyIn(BaseModel):
    reply: str = Field(min_length=1, max_length=1000)


class StatusIn(BaseModel):
    status: str
    note: str | None = Field(default=None, max_length=500)


class CancelIn(BaseModel):
    reason: str | None = Field(default=None, max_length=500)


def lookup_listings(ids: list[int]) -> dict:
    if not ids:
        return {}
    _, body = call_or_503("POST", settings.catalog_url, "/api/catalog/internal/listings/lookup",
                          json={"listing_ids": ids})
    return body or {}


def get_cart(db: Session, user_id: int) -> Cart:
    cart = db.scalar(select(Cart).where(Cart.customer_user_id == user_id))
    if not cart:
        cart = Cart(customer_user_id=user_id)
        db.add(cart)
        db.flush()
    return cart


def cart_view(cart: Cart) -> dict:
    info = lookup_listings([i.store_product_id for i in cart.items])
    groups: dict[int, dict] = {}
    for item in cart.items:
        li = info.get(str(item.store_product_id))
        if not li:
            continue
        g = groups.setdefault(li["store_id"], {"store_id": li["store_id"], "store_name": li["store_name"],
                                               "offers_delivery": li["offers_delivery"],
                                               "offers_pickup": li["offers_pickup"], "items": [], "subtotal": 0.0})
        price = float(li["price"])
        available = li["status"] == "active" and li["store_active"]
        g["items"].append({"id": item.id, "store_product_id": item.store_product_id, "name": li["name"], "sku": li["sku"],
                           "image_url": li["image_url"], "unit_price": price, "quantity": item.quantity,
                           "line_total": round(price * item.quantity, 2), "available_quantity": li["available_quantity"],
                           "purchasable": available})
        if available:
            g["subtotal"] = round(g["subtotal"] + price * item.quantity, 2)
    return {"groups": list(groups.values()), "item_count": sum(i.quantity for i in cart.items),
            "note": "One checkout creates a separate order for each store."}


def allowed_for(o: Order) -> list[str]:
    nxt = set(logic.TRANSITIONS.get(o.status, set()))
    if o.fulfillment_type == "pickup":
        nxt.discard("out_for_delivery")
    elif o.status == "ready_for_pickup":
        nxt.discard("completed")
    return sorted(nxt)


def payment_event_out(e) -> dict:
    return {"from_status": e.from_status, "to_status": e.to_status, "reference": e.reference, "amount": float(e.amount),
            "note": e.note, "actor_role": e.actor_role, "created_at": e.created_at}


def order_out(o: Order, detail: bool = False) -> dict:
    d = {"id": o.id, "order_number": o.order_number, "status": o.status,
         "status_label": logic.label(o.status, o.fulfillment_type),
         "reservation_status": o.reservation_status, "store_id": o.store_id, "store_name": o.store_name,
         "business_id": o.business_id, "customer_name": o.customer_name, "customer_phone": o.customer_phone,
         "fulfillment_type": o.fulfillment_type, "subtotal": float(o.subtotal), "delivery_fee": float(o.delivery_fee),
         "total": float(o.total), "item_count": sum(i.quantity for i in o.items), "status_reason": o.status_reason,
         "created_at": o.created_at, "updated_at": o.updated_at, "completed_at": o.completed_at,
         "payment": {"method": o.payment.method, "status": o.payment.status, "reference": o.payment.reference,
                     "amount": float(o.payment.amount), "verified": o.payment.status in logic.PAID,
                     "updated_at": o.payment.updated_at} if o.payment else None,
         "can_cancel": o.status in logic.CUSTOMER_CANCELLABLE,
         "can_confirm_received": o.status in logic.CUSTOMER_RECEIVABLE[o.fulfillment_type] and (
             not o.payment or o.payment.method == "cash" or o.payment.status in logic.PAID)}
    if detail:
        d.update(delivery_address=o.delivery_address, notes=o.notes,
                 items=[{"id": i.id, "store_product_id": i.store_product_id, "product_name": i.product_name, "sku": i.sku,
                         "unit_price": float(i.unit_price), "quantity": i.quantity, "line_total": float(i.line_total)}
                        for i in o.items],
                 history=[{"status": h.status, "label": logic.label(h.status, o.fulfillment_type), "note": h.note,
                           "created_at": h.created_at} for h in o.history],
                 allowed_transitions=allowed_for(o),
                 payment_history=[payment_event_out(e) for e in o.payment.events] if o.payment else [])
    return d


# ---------------------------------------------------------------- cart
@router.get("/cart")
def cart(principal: Principal = Depends(customer_only), db: Session = Depends(get_db)):
    c = get_cart(db, principal.user_id)
    db.commit()
    return cart_view(c)


@router.post("/cart/items", status_code=201)
def add_to_cart(body: CartItemIn, principal: Principal = Depends(customer_only), db: Session = Depends(get_db)):
    li = lookup_listings([body.store_product_id]).get(str(body.store_product_id))
    if not li or li["status"] != "active" or not li["store_active"]:
        raise HTTPException(404, "This product is not available")
    c = get_cart(db, principal.user_id)
    item = next((i for i in c.items if i.store_product_id == body.store_product_id), None)
    # Never let the cart hold more than the store has available right now (checkout re-checks and reserves).
    available = int(li.get("available_quantity") or 0)
    wanted = (item.quantity if item else 0) + body.quantity
    if available <= 0:
        raise HTTPException(409, f"{li['name']} is out of stock at {li['store_name']}.")
    if wanted > available:
        have = item.quantity if item else 0
        raise HTTPException(409, f"Only {available} left at {li['store_name']}"
                                 + (f" and you already have {have} in your cart." if have else "."))
    if item:
        item.quantity = min(999, wanted)
    else:
        c.items.append(CartItem(store_product_id=body.store_product_id, store_id=li["store_id"], quantity=body.quantity))
    db.commit()
    db.refresh(c)
    return cart_view(c)


@router.patch("/cart/items/{item_id}")
def update_cart_item(item_id: int, body: CartQtyIn, principal: Principal = Depends(customer_only), db: Session = Depends(get_db)):
    c = get_cart(db, principal.user_id)
    item = next((i for i in c.items if i.id == item_id), None)
    if not item:
        raise HTTPException(404, "Cart item not found")
    item.quantity = body.quantity
    db.commit()
    db.refresh(c)
    return cart_view(c)


@router.delete("/cart/items/{item_id}")
def remove_cart_item(item_id: int, principal: Principal = Depends(customer_only), db: Session = Depends(get_db)):
    c = get_cart(db, principal.user_id)
    item = next((i for i in c.items if i.id == item_id), None)
    if not item:
        raise HTTPException(404, "Cart item not found")
    c.items.remove(item)
    db.commit()
    db.refresh(c)
    return cart_view(c)


# ---------------------------------------------------------------- checkout (saga)
@router.post("/checkout", status_code=201)
def checkout(body: CheckoutIn, request: Request, response: Response, principal: Principal = Depends(customer_only),
             db: Session = Depends(get_db),
             idempotency_key: str | None = Header(default=None, alias="Idempotency-Key", max_length=64)):
    """1) price items from the Catalog Service (never trust client prices)
    2) persist the order as 'pending' with reservation_status='pending'
    3) ask the Inventory Service to atomically reserve every item
    4) success -> reservation_status='reserved', clear those cart lines
       failure -> order 'rejected' (stock not available) and nothing is reserved.

    Idempotency: the client sends an Idempotency-Key header (one per checkout
    attempt). A repeated request with the same key - double click, network retry,
    two tabs - returns the order created by the first request instead of creating
    and reserving a second one. A unique constraint makes this safe even when the
    duplicates arrive at the same instant."""
    if idempotency_key:
        replay = _replay(db, principal.user_id, idempotency_key, response)
        if replay is not None:
            return replay
    c = get_cart(db, principal.user_id)
    lines = [i for i in c.items if i.store_id == body.store_id and (body.item_ids is None or i.id in body.item_ids)]
    if not lines:
        raise HTTPException(422, "No cart items from this store. One checkout may contain products from one store only.")
    info = lookup_listings([i.store_product_id for i in lines])
    for i in lines:
        li = info.get(str(i.store_product_id))
        if not li or li["status"] != "active" or not li["store_active"] or li["store_id"] != body.store_id:
            raise HTTPException(409, f"An item in your cart is no longer available (listing {i.store_product_id}). Remove it to continue.")
    first = info[str(lines[0].store_product_id)]
    if body.fulfillment_type == "delivery":
        if not first["offers_delivery"]:
            raise HTTPException(422, "This store does not offer delivery")
        if not body.delivery_address:
            raise HTTPException(422, "A delivery address is required for delivery orders")
    elif not first["offers_pickup"]:
        raise HTTPException(422, "This store does not offer pickup")

    subtotal = sum(Decimal(info[str(i.store_product_id)]["price"]) * i.quantity for i in lines)
    fee = DELIVERY_FEE if body.fulfillment_type == "delivery" else Decimal("0")
    order = Order(order_number=logic.new_order_number(), customer_user_id=principal.user_id,
                  idempotency_key=idempotency_key, customer_name=principal.name,
                  customer_phone=body.contact_phone, store_id=body.store_id, store_name=first["store_name"],
                  business_id=first["business_id"], status="pending", reservation_status="pending",
                  fulfillment_type=body.fulfillment_type,
                  delivery_address=body.delivery_address if body.fulfillment_type == "delivery" else None,
                  notes=body.notes, subtotal=subtotal, delivery_fee=fee, total=subtotal + fee)
    for i in lines:
        li = info[str(i.store_product_id)]
        price = Decimal(li["price"])
        order.items.append(OrderItem(store_product_id=i.store_product_id, product_name=li["name"], sku=li["sku"],
                                     unit_price=price, quantity=i.quantity, line_total=price * i.quantity))
    # Payments are never marked as received at checkout: cash is collected on delivery, and an e-wallet or
    # bank payment waits for the store to check the customer's reference number.
    ref = logic.normalize_reference(body.payment_reference) if body.payment_method != "cash" else None
    if ref:
        ensure_reference_unused(db, body.payment_method, ref)
    order.payment = Payment(method=body.payment_method, amount=order.total,
                            status="unpaid" if body.payment_method == "cash"
                            else ("pending_verification" if ref else "awaiting_payment"),
                            reference=ref if body.payment_method != "cash" else None)
    db.add(order)
    try:
        db.flush()
    except IntegrityError:
        # A concurrent request with the same key inserted first: return its order.
        db.rollback()
        replay = _replay(db, principal.user_id, idempotency_key, response) if idempotency_key else None
        if replay is None:
            raise HTTPException(409, "Duplicate checkout")
        return replay
    logic.record_status(db, order, "pending", "Order placed", principal.user_id)
    logic.record_payment_event(db, order, None, order.payment.status, principal.user_id, "customer",
                               "Order placed" + (" with a payment reference" if ref else ""))
    db.commit()  # order exists before reservation (so a crash leaves a traceable record)

    reason = None
    try:
        code, res = call_service("POST", settings.inventory_url, "/api/inventory/internal/reservations", json={
            "order_id": order.id, "store_id": body.store_id,
            "items": [{"store_product_id": i.store_product_id, "quantity": i.quantity} for i in lines]})
        if code == 200:
            order.reservation_status = "reserved"
            for i in lines:
                c.items.remove(i)
        else:
            detail = (res or {}).get("detail")
            reason = detail.get("message") if isinstance(detail, dict) else str(detail)
    except ServiceUnavailable:
        reason = "Inventory service unavailable, please try again"

    if reason:
        order.reservation_status = "failed"
        logic.record_status(db, order, "rejected", f"Stock reservation failed: {reason}", None)
        logic.close_payment(db, order, f"Stock reservation failed: {reason}")
    db.flush()
    emit(db, "order.created", logic.order_event_payload(order), logic.SERVICE)
    audit(db, logic.SERVICE, "order.placed" if not reason else "order.reservation_failed", principal, "order", order.id,
          {"total": str(order.total), "reason": reason}, client_ip(request))
    db.commit()
    db.refresh(order)
    if reason:
        raise HTTPException(409, jsonable_encoder({"message": f"Order could not be placed: {reason}", "order": order_out(order)}))
    return order_out(order, detail=True)


def ensure_reference_unused(db: Session, method: str, ref: str, order_id: int | None = None) -> None:
    """One receipt pays for one order: refuse a reference already attached to another live payment of the same
    method (same rule as the database index uq_payment_reference, which also catches simultaneous requests)."""
    key = logic.reference_key(ref)
    clash = db.scalar(select(Payment.id).where(
        Payment.method == method, Payment.reference.is_not(None), Payment.status.not_in(("void", "expired")),
        func.upper(func.regexp_replace(Payment.reference, r"\s", "", "g")) == key,
        *( [Payment.order_id != order_id] if order_id else [] )))
    if clash:
        raise HTTPException(409, "This reference number is already used for another order. Check your receipt and "
                                 "enter the reference for this payment.")


def _replay(db: Session, user_id: int, key: str, response: Response):
    """Return the order an earlier request with this key created (or None)."""
    prior = db.scalar(select(Order).where(Order.customer_user_id == user_id, Order.idempotency_key == key))
    if prior is None:
        return None
    response.headers["Idempotent-Replayed"] = "true"
    if prior.status == "rejected" and prior.reservation_status == "failed":
        raise HTTPException(409, jsonable_encoder({"message": f"Order could not be placed: {prior.status_reason}",
                                                   "order": order_out(prior)}))
    response.status_code = 200
    return order_out(prior, detail=True)


# ---------------------------------------------------------------- customer orders
@router.get("/orders/mine")
def my_orders(status: str | None = None, principal: Principal = Depends(customer_only), db: Session = Depends(get_db)):
    stmt = select(Order).where(Order.customer_user_id == principal.user_id)
    if status:
        stmt = stmt.where(Order.status == status)
    rows = db.scalars(stmt.order_by(Order.id.desc()).limit(200)).all()
    # Order cards show what was bought: item names, quantities and current product photos (one batched lookup).
    try:
        info = lookup_listings(sorted({i.store_product_id for o in rows for i in o.items}))
    except HTTPException:
        info = {}  # catalog unavailable: cards simply show no thumbnails
    out = []
    for o in rows:
        d = order_out(o)
        d["items"] = [{"id": i.id, "store_product_id": i.store_product_id, "product_name": i.product_name, "quantity": i.quantity,
                       "unit_price": float(i.unit_price), "line_total": float(i.line_total),
                       "image_url": (info.get(str(i.store_product_id)) or {}).get("image_url")} for i in o.items]
        out.append(d)
    return out


def load_order(db: Session, principal: Principal, order_id: int, lock: bool = False) -> Order:
    """lock=True for every request that changes the order or its payment: the row stays locked until commit,
    so two simultaneous requests (double click, retried request) run one after the other and the second sees
    the first one's result instead of applying the same change twice."""
    o = db.get(Order, order_id, with_for_update={"of": Order} if lock else None, populate_existing=lock)
    if not o:
        raise HTTPException(404, "Order not found")
    if principal.role == "customer" and o.customer_user_id != principal.user_id:
        raise HTTPException(404, "Order not found")  # don't reveal other customers' orders
    if principal.is_staff and not principal.can_access_store(o.store_id, o.business_id):
        raise HTTPException(404, "Order not found")
    return o


@router.get("/orders/{order_id}")
def get_order(order_id: int, principal: Principal = Depends(get_principal), db: Session = Depends(get_db)):
    d = order_out(load_order(db, principal, order_id), detail=True)
    try:  # current product photos for the item list; the order itself never depends on the catalog
        info = lookup_listings([i["store_product_id"] for i in d["items"]])
    except HTTPException:
        info = {}
    for i in d["items"]:
        i["image_url"] = (info.get(str(i["store_product_id"])) or {}).get("image_url")
    return d


@router.post("/orders/{order_id}/cancel")
def cancel_order(order_id: int, body: CancelIn, request: Request, principal: Principal = Depends(customer_only),
                 db: Session = Depends(get_db)):
    o = load_order(db, principal, order_id, lock=True)
    if o.status not in logic.CUSTOMER_CANCELLABLE:
        raise HTTPException(409, "This order can no longer be cancelled. Please contact the store.")
    logic.transition(db, o, "cancelled", body.reason or "Cancelled by customer", principal.user_id, "customer")
    audit(db, logic.SERVICE, "order.cancelled", principal, "order", o.id, {"reason": body.reason}, client_ip(request))
    db.commit()
    return order_out(o, detail=True)


@router.post("/orders/{order_id}/received")
def confirm_received(order_id: int, request: Request, principal: Principal = Depends(customer_only),
                     db: Session = Depends(get_db)):
    """The customer confirms they have the order: it becomes Completed (Delivered)."""
    o = load_order(db, principal, order_id, lock=True)
    if o.status not in logic.CUSTOMER_RECEIVABLE[o.fulfillment_type]:
        raise HTTPException(409, "You can confirm receipt once the order is out for delivery or ready for pickup.")
    logic.transition(db, o, "completed", "Received by customer", principal.user_id, "customer")
    audit(db, logic.SERVICE, "order.received", principal, "order", o.id, ip=client_ip(request))
    db.commit()
    return order_out(o, detail=True)


@router.post("/orders/{order_id}/payment-reference")
def submit_payment_reference(order_id: int, body: PaymentRefIn, request: Request,
                             principal: Principal = Depends(customer_only), db: Session = Depends(get_db)):
    o = load_order(db, principal, order_id, lock=True)
    if not o.payment or o.payment.method == "cash":
        raise HTTPException(409, "This order is paid in cash")
    if o.status in ("cancelled", "rejected", "completed"):
        raise HTTPException(409, "This order is closed; its payment can no longer be changed")
    if o.payment.status not in ("awaiting_payment", "pending_verification", "payment_rejected"):
        raise HTTPException(409, "This payment can no longer be changed")
    ref = logic.normalize_reference(body.reference)
    ensure_reference_unused(db, o.payment.method, ref, o.id)
    o.payment.reference = ref
    # Sending a reference only asks the store to check; it never marks the payment as paid.
    logic.set_payment_status(db, o, "pending_verification", principal.user_id, "customer", "Customer sent a payment reference")
    emit(db, "payment.submitted", {**logic.order_event_payload(o), "method": o.payment.method}, logic.SERVICE)
    audit(db, logic.SERVICE, "payment.reference_submitted", principal, "order", o.id, ip=client_ip(request))
    try:
        db.commit()
    except IntegrityError:  # same reference sent for another order at the same moment
        db.rollback()
        raise HTTPException(409, "This reference number is already used for another order.")
    return order_out(o, detail=True)


@router.get("/orders/{order_id}/reviews")
def order_reviews(order_id: int, principal: Principal = Depends(customer_only), db: Session = Depends(get_db)):
    o = load_order(db, principal, order_id)
    rows = db.scalars(select(ProductReview).where(ProductReview.order_id == o.id)).all()
    return {str(r.order_item_id): review_out(r) for r in rows}


def review_out(r: ProductReview) -> dict:
    first = r.customer_name.split()[0] if r.customer_name else "Customer"
    return {"id": r.id, "order_item_id": r.order_item_id, "store_product_id": r.store_product_id, "store_id": r.store_id,
            "rating": r.rating, "comment": r.comment, "seller_reply": r.seller_reply,
            # Only a first name and initial are shown publicly.
            "customer_name": first + (f" {r.customer_name.split()[-1][0]}." if len(r.customer_name.split()) > 1 else ""),
            "created_at": r.created_at, "updated_at": r.updated_at}


def _emit_rating(db: Session, store_product_id: int) -> None:
    avg, n = db.execute(select(func.avg(ProductReview.rating), func.count())
                        .where(ProductReview.store_product_id == store_product_id)).one()
    emit(db, "review.changed", {"store_product_id": store_product_id, "rating_avg": float(avg) if avg else None,
                                "rating_count": n}, logic.SERVICE)


@router.post("/orders/{order_id}/reviews")
def write_review(order_id: int, body: ReviewIn, request: Request, principal: Principal = Depends(customer_only),
                 db: Session = Depends(get_db)):
    """Verified reviews only: the customer must have received this item in a completed order."""
    o = load_order(db, principal, order_id)
    if o.status != "completed":
        raise HTTPException(409, "You can rate items after the order is completed")
    item = next((i for i in o.items if i.id == body.order_item_id), None)
    if not item:
        raise HTTPException(404, "Item not found in this order")
    r = db.scalar(select(ProductReview).where(ProductReview.order_item_id == item.id))
    if r is None:
        r = ProductReview(order_id=o.id, order_item_id=item.id, store_product_id=item.store_product_id,
                          store_id=o.store_id, customer_user_id=principal.user_id, customer_name=principal.name,
                          rating=body.rating, comment=body.comment)
        db.add(r)
    else:
        r.rating, r.comment = body.rating, body.comment
    db.flush()
    _emit_rating(db, item.store_product_id)
    emit(db, "review.created", {"store_id": o.store_id, "business_id": o.business_id, "rating": body.rating,
                                "product_name": item.product_name, "order_id": o.id}, logic.SERVICE)
    audit(db, logic.SERVICE, "review.saved", principal, "review", r.id, {"rating": body.rating}, client_ip(request))
    db.commit()
    return review_out(r)


@router.get("/reviews/mine")
def my_reviews(principal: Principal = Depends(customer_only), db: Session = Depends(get_db)):
    rows = db.execute(select(ProductReview, OrderItem.product_name, Order.store_name)
                      .join(OrderItem, OrderItem.id == ProductReview.order_item_id)
                      .join(Order, Order.id == ProductReview.order_id)
                      .where(ProductReview.customer_user_id == principal.user_id)
                      .order_by(ProductReview.id.desc())).all()
    return [{**review_out(r), "product_name": name, "store_name": store, "order_id": r.order_id} for r, name, store in rows]


def _review_summary(rows) -> dict:
    dist = {str(k): 0 for k in range(1, 6)}
    for r in rows:
        dist[str(r)] += 1
    n = sum(dist.values())
    return {"count": n, "average": round(sum(int(k) * v for k, v in dist.items()) / n, 2) if n else None,
            "distribution": dist}


@router.get("/listings/{store_product_id}/reviews")
def listing_reviews(store_product_id: int, page: int = Query(1, ge=1), db: Session = Depends(get_db)):
    ratings = db.scalars(select(ProductReview.rating).where(ProductReview.store_product_id == store_product_id)).all()
    rows = db.scalars(select(ProductReview).where(ProductReview.store_product_id == store_product_id)
                      .order_by(ProductReview.id.desc()).offset((page - 1) * 10).limit(10)).all()
    return {"summary": _review_summary(ratings), "items": [review_out(r) for r in rows], "page": page}


@router.get("/stores/{store_id}/reviews")
def store_reviews(store_id: int, page: int = Query(1, ge=1), db: Session = Depends(get_db)):
    ratings = db.scalars(select(ProductReview.rating).where(ProductReview.store_id == store_id)).all()
    rows = db.execute(select(ProductReview, OrderItem.product_name)
                      .join(OrderItem, OrderItem.id == ProductReview.order_item_id)
                      .where(ProductReview.store_id == store_id)
                      .order_by(ProductReview.id.desc()).offset((page - 1) * 10).limit(10)).all()
    return {"summary": _review_summary(ratings),
            "items": [{**review_out(r), "product_name": name} for r, name in rows], "page": page}


# ---------------------------------------------------------------- store staff
@router.get("/manage/orders")
def store_orders(store_id: int | None = None, status: str | None = None, q: str | None = None,
                 page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200),
                 principal: Principal = Depends(staff), db: Session = Depends(get_db)):
    stmt = select(Order)
    if principal.role == "owner":
        stmt = stmt.where(Order.business_id == principal.business_id)
    elif principal.role == "employee":
        stmt = stmt.where(Order.store_id.in_(principal.store_ids or [-1]))
    if store_id:
        stmt = stmt.where(Order.store_id == store_id)
    if status:
        stmt = stmt.where(Order.status.in_(status.split(",")))
    if q:
        stmt = stmt.where(Order.order_number.ilike(f"%{q}%") | Order.customer_name.ilike(f"%{q}%"))
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    counts = dict(db.execute(select(Order.status, func.count()).where(Order.id.in_(stmt.with_only_columns(Order.id)))
                             .group_by(Order.status)).all())
    rows = db.scalars(stmt.order_by(Order.id.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    return {"items": [order_out(o) for o in rows], "total": total, "page": page, "page_size": page_size,
            "status_counts": counts}


@router.post("/manage/orders/{order_id}/status")
def update_status(order_id: int, body: StatusIn, request: Request, principal: Principal = Depends(staff),
                  db: Session = Depends(get_db)):
    o = load_order(db, principal, order_id, lock=True)
    if principal.role == "admin" and body.status not in ("cancelled",):
        raise HTTPException(403, "Administrators may only cancel orders")
    logic.transition(db, o, body.status, body.note, principal.user_id, principal.role)
    audit(db, logic.SERVICE, f"order.{body.status}", principal, "order", o.id, {"note": body.note}, client_ip(request))
    db.commit()
    return order_out(o, detail=True)


@router.post("/manage/orders/{order_id}/payment")
def review_payment(order_id: int, body: PaymentReviewIn, request: Request, principal: Principal = Depends(staff),
                   db: Session = Depends(get_db)):
    """The store records what it actually received.
    verify / reject: staff checked the customer's GCash / Maya / bank reference against the store's own account.
    collected: staff received the cash for a cash-on-delivery or pay-at-pickup order.
    Administrators cannot do this: the money goes to the store, so only the store can see whether it arrived."""
    o = load_order(db, principal, order_id, lock=True)
    if principal.role == "admin":
        raise HTTPException(403, "Only the store can confirm its own payments")
    if not o.payment:
        raise HTTPException(409, "This order has no payment record")
    if o.payment.method == "cash":
        if body.action != "collected":
            raise HTTPException(409, "Cash payments are confirmed by recording the cash as collected")
        if o.status not in ("ready_for_pickup", "out_for_delivery", "completed"):
            raise HTTPException(409, "Record cash once the order is handed over (ready for pickup, out for delivery or completed)")
        logic.set_payment_status(db, o, "paid", principal.user_id, principal.role, body.note or "Cash collected by the store")
        note = "Cash payment collected"
    else:
        if body.action == "collected":
            raise HTTPException(409, "This order is paid by GCash, Maya or bank transfer: verify the reference instead")
        if o.payment.status != "pending_verification":
            raise HTTPException(409, "There is no submitted payment to check")
        if body.action == "verify":
            logic.set_payment_status(db, o, "paid", principal.user_id, principal.role, body.note or "Reference found in the store's account")
            note = "Payment verified"
        else:
            logic.set_payment_status(db, o, "payment_rejected", principal.user_id, principal.role,
                                     body.note or "Reference not found in the store's account")
            note = f"Payment not found: {body.note or 'please check the reference'}"
    o.history.append(logic.OrderStatusHistory(order_id=o.id, status=o.status, note=note, actor_user_id=principal.user_id,
                                              created_at=logic.now()))
    emit(db, "payment.reviewed", {**logic.order_event_payload(o), "payment_status": o.payment.status, "note": body.note},
         logic.SERVICE)
    audit(db, logic.SERVICE, f"payment.{body.action}", principal, "order", o.id, {"note": body.note}, client_ip(request))
    db.commit()
    return order_out(o, detail=True)


# ---------------------------------------------------------------- payments overview (admin, read-only)
admin_only = require_roles("admin")


@router.get("/manage/payments")
def payments_overview(status: str | None = None, method: str | None = None, q: str | None = None,
                      page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200),
                      _: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    """Every payment across the marketplace, newest activity first, with counts per status.
    Read-only: administrators monitor payments but cannot mark them paid."""
    stmt = select(Payment, Order).join(Order, Order.id == Payment.order_id)
    if status:
        stmt = stmt.where(Payment.status.in_(status.split(",")))
    if method:
        stmt = stmt.where(Payment.method.in_(method.split(",")))
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(Order.order_number.ilike(like) | Order.store_name.ilike(like) | Order.customer_name.ilike(like)
                          | Payment.reference.ilike(like))
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    counts = dict(db.execute(select(Payment.status, func.count()).group_by(Payment.status)).all())
    rows = db.execute(stmt.order_by(Payment.updated_at.desc(), Payment.id.desc())
                      .offset((page - 1) * page_size).limit(page_size)).all()
    items = [{"order_id": o.id, "order_number": o.order_number, "store_name": o.store_name, "customer_name": o.customer_name,
              "method": p.method, "amount": float(p.amount), "order_total": float(o.total), "amount_matches": p.amount == o.total,
              "status": p.status, "verified": p.status in logic.PAID, "reference": p.reference, "order_status": o.status,
              "order_status_label": logic.label(o.status, o.fulfillment_type), "created_at": p.created_at,
              "updated_at": p.updated_at} for p, o in rows]
    return {"items": items, "total": total, "page": page, "page_size": page_size, "status_counts": counts}


@router.get("/manage/payments/{order_id}/history")
def payment_history(order_id: int, principal: Principal = Depends(staff), db: Session = Depends(get_db)):
    o = load_order(db, principal, order_id)
    return [payment_event_out(e) for e in o.payment.events] if o.payment else []


@router.get("/manage/reviews")
def manage_reviews(store_id: int | None = None, principal: Principal = Depends(staff), db: Session = Depends(get_db)):
    stmt = (select(ProductReview, OrderItem.product_name, Order.store_name, Order.business_id)
            .join(OrderItem, OrderItem.id == ProductReview.order_item_id).join(Order, Order.id == ProductReview.order_id))
    if principal.role == "owner":
        stmt = stmt.where(Order.business_id == principal.business_id)
    elif principal.role == "employee":
        stmt = stmt.where(Order.store_id.in_(principal.store_ids or [-1]))
    if store_id:
        stmt = stmt.where(ProductReview.store_id == store_id)
    rows = db.execute(stmt.order_by(ProductReview.id.desc()).limit(200)).all()
    return [{**review_out(r), "product_name": n, "store_name": sn} for r, n, sn, _ in rows]


@router.post("/manage/reviews/{review_id}/reply")
def reply_review(review_id: int, body: ReplyIn, request: Request, principal: Principal = Depends(require_roles("owner", "employee")),
                 db: Session = Depends(get_db)):
    r = db.get(ProductReview, review_id)
    o = db.get(Order, r.order_id) if r else None
    if not r or not principal.can_access_store(o.store_id, o.business_id):
        raise HTTPException(404, "Review not found")
    r.seller_reply = body.reply.strip()
    emit(db, "review.replied", {"customer_user_id": r.customer_user_id, "store_name": o.store_name, "order_id": o.id},
         logic.SERVICE)
    audit(db, logic.SERVICE, "review.replied", principal, "review", r.id, ip=client_ip(request))
    db.commit()
    return review_out(r)


# ---------------------------------------------------------------- internal
@internal.get("/stats")
def stats(db: Session = Depends(get_db)):
    by_status = dict(db.execute(select(Order.status, func.count()).group_by(Order.status)).all())
    return {"total_orders": sum(by_status.values()), "by_status": by_status}


@router.get("/trending")
def trending(days: int = Query(14, ge=1, le=90), limit: int = Query(24, ge=1, le=60), db: Session = Depends(get_db)):
    """Most-bought listings in the last N days (real order lines, cancelled and rejected orders excluded)."""
    since = logic.now() - timedelta(days=days)
    rows = db.execute(select(OrderItem.store_product_id, func.sum(OrderItem.quantity).label("qty"))
                      .join(Order, Order.id == OrderItem.order_id)
                      .where(Order.created_at >= since, Order.status.not_in(("cancelled", "rejected")))
                      .group_by(OrderItem.store_product_id).order_by(func.sum(OrderItem.quantity).desc()).limit(limit)).all()
    return [{"store_product_id": sp, "quantity": int(q)} for sp, q in rows]


# ---------------------------------------------------------------- reports (admin: marketplace, owner: own business)
REPORT_KINDS = ("sales", "stores", "customers", "products", "orders", "payments")


@router.get("/manage/reports")
def reports(kind: str = Query("sales", pattern="^(" + "|".join(REPORT_KINDS) + ")$"),
            days: int = Query(30, ge=1, le=3660), group: str = Query("day", pattern="^(day|week|month|year)$"),
            store_id: int | None = None, principal: Principal = Depends(require_roles("admin", "owner")),
            db: Session = Depends(get_db)):
    """Tabular reports from real order records. Revenue counts completed orders only."""
    since = logic.now() - timedelta(days=days)
    scope = [Order.created_at >= since]
    if principal.role == "owner":
        scope.append(Order.business_id == principal.business_id)  # a seller only ever sees their own business
    if store_id:
        scope.append(Order.store_id == store_id)
    done = Order.status == "completed"
    revenue = func.coalesce(func.sum(Order.total).filter(done), 0)

    if kind == "sales":
        period = func.date_trunc(group, Order.created_at)
        rows = db.execute(select(period.label("p"), func.count(), func.count().filter(done), revenue,
                                 func.count().filter(Order.status.in_(("cancelled", "rejected"))))
                          .where(*scope).group_by(period).order_by(period.desc())).all()
        fmt = {"day": "%Y-%m-%d", "week": "Week of %Y-%m-%d", "month": "%B %Y", "year": "%Y"}[group]
        return {"title": f"Sales by {group}", "columns": ["Period", "Orders", "Completed", "Cancelled / rejected", "Revenue (PHP)"],
                "rows": [[p.strftime(fmt), n, c, x, float(r)] for p, n, c, r, x in rows]}
    if kind == "stores":
        rows = db.execute(select(Order.store_name, func.count(), func.count().filter(done),
                                 func.count().filter(Order.status.in_(("cancelled", "rejected"))), revenue)
                          .where(*scope).group_by(Order.store_name).order_by(revenue.desc())).all()
        return {"title": "Seller performance", "columns": ["Store", "Orders", "Completed", "Cancelled / rejected", "Completion rate", "Revenue (PHP)"],
                "rows": [[s, n, c, x, f"{(c / n * 100):.0f}%" if n else "–", float(r)] for s, n, c, x, r in rows]}
    if kind == "customers":
        rows = db.execute(select(Order.customer_name, func.count(), func.count().filter(done), revenue, func.max(Order.created_at))
                          .where(*scope).group_by(Order.customer_user_id, Order.customer_name).order_by(revenue.desc()).limit(500)).all()
        return {"title": "Customer activity", "columns": ["Customer", "Orders", "Completed", "Spent (PHP)", "Last order"],
                "rows": [[n, o, c, float(r), last.strftime("%Y-%m-%d %H:%M")] for n, o, c, r, last in rows]}
    if kind == "products":
        units = func.sum(OrderItem.quantity)
        rows = db.execute(select(OrderItem.product_name, Order.store_name, units, func.sum(OrderItem.line_total))
                          .join(Order, Order.id == OrderItem.order_id).where(*scope, done)
                          .group_by(OrderItem.product_name, Order.store_name).order_by(units.desc()).limit(500)).all()
        return {"title": "Product performance (completed orders)", "columns": ["Product", "Store", "Units sold", "Revenue (PHP)"],
                "rows": [[p, s, int(u), float(r)] for p, s, u, r in rows]}
    # Plain column selects: loading Order entities would also pull every item and history row (selectin).
    if kind == "orders":
        rows = db.execute(select(Order.order_number, Order.created_at, Order.store_name, Order.customer_name,
                                 Order.fulfillment_type, Order.status, Payment.method, Order.total)
                          .outerjoin(Payment, Payment.order_id == Order.id).where(*scope)
                          .order_by(Order.id.desc()).limit(2000)).all()
        return {"title": "Order statistics", "columns": ["Order", "Date", "Store", "Customer", "Type", "Status", "Payment", "Total (PHP)"],
                "rows": [[n, c.strftime("%Y-%m-%d %H:%M"), st, cu, f, logic.label(s, f), m or "", float(t)]
                         for n, c, st, cu, f, s, m, t in rows]}
    rows = db.execute(select(Order.order_number, Order.created_at, Order.store_name, Payment.method, Payment.status,
                             Payment.reference, Payment.amount)
                      .join(Payment, Payment.order_id == Order.id).where(*scope)
                      .order_by(Order.id.desc()).limit(2000)).all()
    return {"title": "Payment transactions", "columns": ["Order", "Date", "Store", "Method", "Status", "Reference", "Amount (PHP)"],
            "rows": [[n, c.strftime("%Y-%m-%d %H:%M"), st, m, ps, ref or "", float(amt)] for n, c, st, m, ps, ref, amt in rows]}

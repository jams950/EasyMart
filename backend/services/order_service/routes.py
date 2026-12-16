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
from .models import Cart, CartItem, Order, OrderItem, Payment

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
    payment_method: str = Field(default="cash", pattern="^(cash|simulated_gcash|simulated_maya|simulated_card|simulated_ewallet)$")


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
            "note": "Each store is checked out separately."}


def order_out(o: Order, detail: bool = False) -> dict:
    d = {"id": o.id, "order_number": o.order_number, "status": o.status, "status_label": logic.LABELS[o.status],
         "reservation_status": o.reservation_status, "store_id": o.store_id, "store_name": o.store_name,
         "business_id": o.business_id, "customer_name": o.customer_name, "customer_phone": o.customer_phone,
         "fulfillment_type": o.fulfillment_type, "subtotal": float(o.subtotal), "delivery_fee": float(o.delivery_fee),
         "total": float(o.total), "item_count": sum(i.quantity for i in o.items), "status_reason": o.status_reason,
         "created_at": o.created_at, "updated_at": o.updated_at, "completed_at": o.completed_at,
         "payment": {"method": o.payment.method, "status": o.payment.status} if o.payment else None}
    if detail:
        d.update(delivery_address=o.delivery_address, notes=o.notes,
                 items=[{"id": i.id, "store_product_id": i.store_product_id, "product_name": i.product_name, "sku": i.sku,
                         "unit_price": float(i.unit_price), "quantity": i.quantity, "line_total": float(i.line_total)}
                        for i in o.items],
                 history=[{"status": h.status, "label": logic.LABELS[h.status], "note": h.note,
                           "created_at": h.created_at} for h in o.history],
                 allowed_transitions=sorted(logic.TRANSITIONS.get(o.status, set())))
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
    lines = [i for i in c.items if i.store_id == body.store_id]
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
    order.payment = Payment(method=body.payment_method, amount=order.total,
                            status="simulated_paid" if body.payment_method != "cash" else "unpaid",
                            reference=f"SIM-{order.order_number}" if body.payment_method != "cash" else None)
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
        if order.payment.status == "simulated_paid":
            order.payment.status = "void"
    db.flush()
    emit(db, "order.created", logic.order_event_payload(order), logic.SERVICE)
    audit(db, logic.SERVICE, "order.placed" if not reason else "order.reservation_failed", principal, "order", order.id,
          {"total": str(order.total), "reason": reason}, client_ip(request))
    db.commit()
    db.refresh(order)
    if reason:
        raise HTTPException(409, jsonable_encoder({"message": f"Order could not be placed: {reason}", "order": order_out(order)}))
    return order_out(order, detail=True)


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


def load_order(db: Session, principal: Principal, order_id: int) -> Order:
    o = db.get(Order, order_id)
    if not o:
        raise HTTPException(404, "Order not found")
    if principal.role == "customer" and o.customer_user_id != principal.user_id:
        raise HTTPException(404, "Order not found")  # don't reveal other customers' orders
    if principal.is_staff and not principal.can_access_store(o.store_id, o.business_id):
        raise HTTPException(404, "Order not found")
    return o


@router.get("/orders/{order_id}")
def get_order(order_id: int, principal: Principal = Depends(get_principal), db: Session = Depends(get_db)):
    return order_out(load_order(db, principal, order_id), detail=True)


@router.post("/orders/{order_id}/cancel")
def cancel_order(order_id: int, body: CancelIn, request: Request, principal: Principal = Depends(customer_only),
                 db: Session = Depends(get_db)):
    o = load_order(db, principal, order_id)
    if o.status not in logic.CUSTOMER_CANCELLABLE:
        raise HTTPException(409, "This order can no longer be cancelled. Please contact the store.")
    logic.transition(db, o, "cancelled", body.reason or "Cancelled by customer", principal.user_id)
    audit(db, logic.SERVICE, "order.cancelled", principal, "order", o.id, {"reason": body.reason}, client_ip(request))
    db.commit()
    return order_out(o, detail=True)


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
    o = load_order(db, principal, order_id)
    if principal.role == "admin" and body.status not in ("cancelled",):
        raise HTTPException(403, "Administrators may only cancel orders")
    logic.transition(db, o, body.status, body.note, principal.user_id)
    audit(db, logic.SERVICE, f"order.{body.status}", principal, "order", o.id, {"note": body.note}, client_ip(request))
    db.commit()
    return order_out(o, detail=True)


# ---------------------------------------------------------------- internal
@internal.get("/stats")
def stats(db: Session = Depends(get_db)):
    by_status = dict(db.execute(select(Order.status, func.count()).group_by(Order.status)).all())
    return {"total_orders": sum(by_status.values()), "by_status": by_status}

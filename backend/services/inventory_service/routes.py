from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from shared.config import settings
from shared.db import get_db
from shared.events import audit, emit
from shared.schemas import client_ip
from shared.security import Principal, require_internal, require_roles

from . import logic
from .models import InventoryMovement, Reservation, StoreInventory

router = APIRouter(tags=["inventory"])
internal = APIRouter(prefix="/internal", tags=["internal"], dependencies=[Depends(require_internal)])
staff = require_roles("owner", "employee", "admin")


class InitIn(BaseModel):
    store_product_id: int
    store_id: int
    business_id: int
    product_name: str
    sku: str
    initial_quantity: int = Field(ge=0)
    low_stock_threshold: int = Field(default=5, ge=0)
    actor_user_id: int | None = None


class ReserveItem(BaseModel):
    store_product_id: int
    quantity: int = Field(gt=0, le=999)


class ReserveIn(BaseModel):
    order_id: int
    store_id: int | None = None
    items: list[ReserveItem] = Field(min_length=1, max_length=100)
    ttl_minutes: int | None = Field(default=None, ge=1, le=1440)


class ReleaseIn(BaseModel):
    reason: str = "released"


class AdjustIn(BaseModel):
    movement_type: str = Field(pattern="^(stock_in|stock_out|adjustment)$")
    quantity: int = Field(ge=0, le=1_000_000)
    reason: str | None = Field(default=None, max_length=500)


class ThresholdIn(BaseModel):
    low_stock_threshold: int = Field(ge=0, le=100_000)


def inv_out(i: StoreInventory) -> dict:
    return {"id": i.id, "store_product_id": i.store_product_id, "store_id": i.store_id, "product_name": i.product_name,
            "sku": i.sku, "available_quantity": i.available_quantity, "reserved_quantity": i.reserved_quantity,
            "on_hand": i.available_quantity + i.reserved_quantity, "low_stock_threshold": i.low_stock_threshold,
            "is_low_stock": i.available_quantity <= i.low_stock_threshold, "updated_at": i.updated_at}


def check_store(principal: Principal, store_id: int, business_id: int | None = None) -> None:
    if not principal.can_access_store(store_id, business_id):
        raise HTTPException(403, "You cannot access this store's inventory")


def get_inv(db: Session, principal: Principal, inventory_id: int) -> StoreInventory:
    inv = db.get(StoreInventory, inventory_id)
    if not inv:
        raise HTTPException(404, "Inventory record not found")
    check_store(principal, inv.store_id, inv.business_id)
    return inv


# ---------------------------------------------------------------- staff endpoints
@router.get("/inventory")
def list_inventory(store_id: int, q: str | None = None, low_only: bool = False, principal: Principal = Depends(staff),
                   db: Session = Depends(get_db)):
    biz = db.scalar(select(StoreInventory.business_id).where(StoreInventory.store_id == store_id).limit(1))
    check_store(principal, store_id, biz)
    stmt = select(StoreInventory).where(StoreInventory.store_id == store_id)
    if q:
        stmt = stmt.where(StoreInventory.product_name.ilike(f"%{q}%") | StoreInventory.sku.ilike(f"%{q}%"))
    if low_only:
        stmt = stmt.where(StoreInventory.available_quantity <= StoreInventory.low_stock_threshold)
    return [inv_out(i) for i in db.scalars(stmt.order_by(StoreInventory.product_name)).all()]


@router.post("/inventory/{inventory_id}/adjust")
def adjust_inventory(inventory_id: int, body: AdjustIn, request: Request, principal: Principal = Depends(staff),
                     db: Session = Depends(get_db)):
    inv = get_inv(db, principal, inventory_id)
    if body.movement_type != "adjustment" and body.quantity == 0:
        raise HTTPException(422, "Quantity must be greater than zero")
    try:
        inv = logic.adjust(db, inv, body.movement_type, body.quantity, body.reason, principal.user_id)
    except logic.ReservationFailed as exc:
        db.rollback()
        raise HTTPException(409, exc.message)
    audit(db, logic.SERVICE, f"inventory.{body.movement_type}", principal, "inventory", inv.id,
          body.model_dump(), client_ip(request))
    db.commit()
    return inv_out(inv)


@router.patch("/inventory/{inventory_id}")
def update_threshold(inventory_id: int, body: ThresholdIn, principal: Principal = Depends(staff), db: Session = Depends(get_db)):
    inv = get_inv(db, principal, inventory_id)
    inv.low_stock_threshold = body.low_stock_threshold
    db.commit()
    return inv_out(inv)


@router.get("/inventory/movements")
def movements(store_id: int, inventory_id: int | None = None, movement_type: str | None = None,
              page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200),
              principal: Principal = Depends(staff), db: Session = Depends(get_db)):
    biz = db.scalar(select(StoreInventory.business_id).where(StoreInventory.store_id == store_id).limit(1))
    check_store(principal, store_id, biz)
    stmt = select(InventoryMovement).where(InventoryMovement.store_id == store_id)
    if inventory_id:
        stmt = stmt.where(InventoryMovement.inventory_id == inventory_id)
    if movement_type:
        stmt = stmt.where(InventoryMovement.movement_type == movement_type)
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = db.scalars(stmt.order_by(InventoryMovement.id.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    return {"total": total, "page": page, "page_size": page_size, "items": [
        {"id": m.id, "inventory_id": m.inventory_id, "product_name": m.inventory.product_name, "sku": m.inventory.sku,
         "movement_type": m.movement_type, "quantity": m.quantity, "available_after": m.available_after,
         "reserved_after": m.reserved_after, "reason": m.reason, "reference": m.reference,
         "actor_user_id": m.actor_user_id, "created_at": m.created_at} for m in rows]}


@router.get("/inventory/reservations")
def reservations(store_id: int, status: str | None = None, principal: Principal = Depends(staff), db: Session = Depends(get_db)):
    biz = db.scalar(select(StoreInventory.business_id).where(StoreInventory.store_id == store_id).limit(1))
    check_store(principal, store_id, biz)
    stmt = select(Reservation, StoreInventory.product_name).join(StoreInventory).where(Reservation.store_id == store_id)
    if status:
        stmt = stmt.where(Reservation.status == status)
    rows = db.execute(stmt.order_by(Reservation.id.desc()).limit(200)).all()
    return [{"id": r.id, "order_id": r.order_id, "product_name": n, "quantity": r.quantity, "status": r.status,
             "expires_at": r.expires_at, "created_at": r.created_at} for r, n in rows]


@router.get("/inventory/report")
def inventory_report(store_id: int, principal: Principal = Depends(staff), db: Session = Depends(get_db)):
    biz = db.scalar(select(StoreInventory.business_id).where(StoreInventory.store_id == store_id).limit(1))
    check_store(principal, store_id, biz)
    items = db.scalars(select(StoreInventory).where(StoreInventory.store_id == store_id)).all()
    by_type = dict(db.execute(select(InventoryMovement.movement_type, func.coalesce(func.sum(func.abs(InventoryMovement.quantity)), 0))
                              .where(InventoryMovement.store_id == store_id,
                                     InventoryMovement.created_at >= func.now() - func.make_interval(0, 0, 0, 30))
                              .group_by(InventoryMovement.movement_type)).all())
    sold = dict(db.execute(select(Reservation.store_product_id, func.sum(Reservation.quantity))
                           .where(Reservation.store_id == store_id, Reservation.status == "committed")
                           .group_by(Reservation.store_product_id)).all())
    return {
        "summary": {
            "sku_count": len(items),
            "units_available": sum(i.available_quantity for i in items),
            "units_reserved": sum(i.reserved_quantity for i in items),
            "low_stock_count": sum(1 for i in items if 0 < i.available_quantity <= i.low_stock_threshold),
            "out_of_stock_count": sum(1 for i in items if i.available_quantity == 0),
        },
        "movements_30d": by_type,
        "low_stock": [inv_out(i) for i in sorted(items, key=lambda x: x.available_quantity)
                      if i.available_quantity <= i.low_stock_threshold][:50],
        "top_sellers": sorted([{"product_name": i.product_name, "sku": i.sku, "units_sold": int(sold.get(i.store_product_id, 0)),
                                "available": i.available_quantity} for i in items],
                              key=lambda x: -x["units_sold"])[:10],
    }


# ---------------------------------------------------------------- internal (service-to-service)
@internal.post("/inventory", status_code=201)
def init_inventory(body: InitIn, db: Session = Depends(get_db)):
    """Called by the Catalog Service when a listing is created. Idempotent."""
    stmt = insert(StoreInventory).values(store_product_id=body.store_product_id, store_id=body.store_id,
                                         business_id=body.business_id, product_name=body.product_name, sku=body.sku,
                                         available_quantity=body.initial_quantity, reserved_quantity=0,
                                         low_stock_threshold=body.low_stock_threshold)
    row = db.execute(stmt.on_conflict_do_nothing(index_elements=["store_product_id"]).returning(StoreInventory.id)).first()
    if row:
        logic._movement(db, row.id, body.store_id, "stock_in", body.initial_quantity, body.initial_quantity, 0,
                        "initial stock", None, body.actor_user_id)
    db.commit()
    inv = db.scalar(select(StoreInventory).where(StoreInventory.store_product_id == body.store_product_id))
    return inv_out(inv)


@internal.post("/reservations")
def reserve(body: ReserveIn, db: Session = Depends(get_db)):
    try:
        items = logic.reserve_order(db, body.order_id, [(i.store_product_id, i.quantity) for i in body.items],
                                    body.ttl_minutes or settings.reservation_ttl_minutes, body.store_id)
        db.commit()
    except logic.ReservationFailed as exc:
        db.rollback()  # nothing from this order is kept
        raise HTTPException(409, {"message": exc.message, "store_product_id": exc.store_product_id,
                                  "requested": exc.requested, "available": exc.available})
    return {"order_id": body.order_id, "status": "reserved",
            "reservations": [i.__dict__ for i in items]}


@internal.post("/reservations/{order_id}/release")
def release(order_id: int, body: ReleaseIn, db: Session = Depends(get_db)):
    n = logic.release_order(db, order_id, body.reason)
    db.commit()
    return {"order_id": order_id, "released": n}


@internal.post("/reservations/{order_id}/extend")
def extend(order_id: int, db: Session = Depends(get_db)):
    n = logic.extend_order(db, order_id)
    db.commit()
    return {"order_id": order_id, "extended": n}


@internal.post("/reservations/{order_id}/commit")
def commit(order_id: int, db: Session = Depends(get_db)):
    n = logic.commit_order(db, order_id)
    db.commit()
    return {"order_id": order_id, "committed": n}


@internal.get("/stock")
def stock(store_product_ids: str, db: Session = Depends(get_db)):
    ids = [int(x) for x in store_product_ids.split(",") if x.strip().isdigit()][:200]
    rows = db.scalars(select(StoreInventory).where(StoreInventory.store_product_id.in_(ids))).all()
    return {str(r.store_product_id): r.available_quantity for r in rows}

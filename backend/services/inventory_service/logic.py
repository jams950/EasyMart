"""Inventory domain logic: atomic stock reservation, release, commit, adjustments.

Overselling is prevented by a conditional atomic UPDATE:

    UPDATE inventory.store_inventory
       SET available_quantity = available_quantity - :q,
           reserved_quantity  = reserved_quantity  + :q
     WHERE id = :id AND available_quantity >= :q
    RETURNING ...

PostgreSQL takes a row lock for the UPDATE; concurrent reservers of the same row are
serialized and each re-checks `available_quantity >= :q` against the latest committed
value. If no row is returned the reservation failed. All items of an order are
reserved in ONE transaction together with the reservation records, so an order is
either fully reserved or not at all. A CHECK constraint (available_quantity >= 0)
is a second safety net.
"""
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from shared.events import emit

from .models import InventoryMovement, Reservation, StoreInventory

SERVICE = "inventory"


class ReservationFailed(Exception):
    def __init__(self, store_product_id: int, requested: int, available: int | None, message: str):
        super().__init__(message)
        self.store_product_id = store_product_id
        self.requested = requested
        self.available = available
        self.message = message


@dataclass
class ReservedItem:
    reservation_id: int
    store_product_id: int
    quantity: int


def now() -> datetime:
    return datetime.now(timezone.utc)


def _movement(db: Session, inv_id: int, store_id: int, mtype: str, qty: int, available: int, reserved: int,
              reason: str | None = None, reference: str | None = None, actor: int | None = None) -> None:
    db.add(InventoryMovement(inventory_id=inv_id, store_id=store_id, movement_type=mtype, quantity=qty,
                             available_after=available, reserved_after=reserved, reason=reason, reference=reference,
                             actor_user_id=actor, created_at=now()))


def _changed(db: Session, row, threshold: int, prev_available: int | None = None) -> None:
    """Emit inventory.updated (and inventory.low_stock when crossing the threshold)."""
    emit(db, "inventory.updated", {"store_product_id": row.store_product_id, "store_id": row.store_id,
                                   "available_quantity": row.available_quantity,
                                   "reserved_quantity": row.reserved_quantity, "updated_at": now().isoformat()}, SERVICE)
    crossed = row.available_quantity <= threshold and (prev_available is None or prev_available > threshold)
    if crossed:
        emit(db, "inventory.low_stock", {"store_product_id": row.store_product_id, "store_id": row.store_id,
                                         "business_id": row.business_id, "product_name": row.product_name,
                                         "available_quantity": row.available_quantity, "threshold": threshold}, SERVICE)


RESERVE_SQL = text("""
    UPDATE inventory.store_inventory
       SET available_quantity = available_quantity - :q,
           reserved_quantity  = reserved_quantity  + :q,
           updated_at = now()
     WHERE store_product_id = :spid AND available_quantity >= :q
 RETURNING id, store_product_id, store_id, business_id, product_name, available_quantity, reserved_quantity,
           low_stock_threshold
""")


def reserve_order(db: Session, order_id: int, items: list[tuple[int, int]], ttl_minutes: int,
                  store_id: int | None = None) -> list[ReservedItem]:
    """All-or-nothing reservation of (store_product_id, quantity) pairs. Caller commits.
    Idempotent: if this order already holds active reservations they are returned."""
    existing = db.scalars(select(Reservation).where(Reservation.order_id == order_id)).all()
    if existing:
        return [ReservedItem(r.id, r.store_product_id, r.quantity) for r in existing if r.status == "active"]

    merged: dict[int, int] = {}
    for spid, q in items:
        if q <= 0:
            raise ReservationFailed(spid, q, None, "Quantity must be positive")
        merged[spid] = merged.get(spid, 0) + q
    expires = now() + timedelta(minutes=ttl_minutes)
    reserved: list[ReservedItem] = []
    # Lock rows in a consistent order (by id) to avoid deadlocks between multi-item orders.
    for spid in sorted(merged):
        q = merged[spid]
        row = db.execute(RESERVE_SQL, {"q": q, "spid": spid}).first()
        if row is None:
            inv = db.scalar(select(StoreInventory).where(StoreInventory.store_product_id == spid))
            if inv is None:
                raise ReservationFailed(spid, q, None, "Product has no inventory record")
            raise ReservationFailed(spid, q, inv.available_quantity,
                                    f"Only {inv.available_quantity} unit(s) of {inv.product_name} available")
        if store_id is not None and row.store_id != store_id:
            raise ReservationFailed(spid, q, None, "Product does not belong to the checkout store")
        res = Reservation(order_id=order_id, inventory_id=row.id, store_product_id=spid, store_id=row.store_id,
                          quantity=q, status="active", expires_at=expires)
        db.add(res)
        db.flush()  # unique(order_id, inventory_id) guards against duplicate reservations
        _movement(db, row.id, row.store_id, "reservation", -q, row.available_quantity, row.reserved_quantity,
                  reference=f"order:{order_id}")
        _changed(db, row, row.low_stock_threshold, row.available_quantity + q)
        reserved.append(ReservedItem(res.id, spid, q))
    return reserved


def release_order(db: Session, order_id: int, reason: str = "released", final_status: str = "released") -> int:
    """Return reserved stock to available. Only 'active' reservations are touched, so
    calling this twice (or after expiry) is harmless. Caller commits."""
    rows = db.scalars(select(Reservation).where(Reservation.order_id == order_id, Reservation.status == "active")
                      .with_for_update()).all()
    for r in rows:
        inv = db.execute(text("""
            UPDATE inventory.store_inventory
               SET available_quantity = available_quantity + :q, reserved_quantity = reserved_quantity - :q,
                   updated_at = now()
             WHERE id = :id
         RETURNING id, store_product_id, store_id, business_id, product_name, available_quantity, reserved_quantity,
                   low_stock_threshold"""), {"q": r.quantity, "id": r.inventory_id}).first()
        r.status = final_status
        _movement(db, inv.id, inv.store_id, "expired" if final_status == "expired" else "release", r.quantity,
                  inv.available_quantity, inv.reserved_quantity, reason, f"order:{order_id}")
        _changed(db, inv, inv.low_stock_threshold, inv.available_quantity - r.quantity)
    return len(rows)


def commit_order(db: Session, order_id: int) -> int:
    """Order completed: reserved units leave the store (sale)."""
    rows = db.scalars(select(Reservation).where(Reservation.order_id == order_id, Reservation.status == "active")
                      .with_for_update()).all()
    for r in rows:
        inv = db.execute(text("""
            UPDATE inventory.store_inventory SET reserved_quantity = reserved_quantity - :q, updated_at = now()
             WHERE id = :id RETURNING id, store_id, available_quantity, reserved_quantity"""),
                         {"q": r.quantity, "id": r.inventory_id}).first()
        r.status = "committed"
        _movement(db, inv.id, inv.store_id, "sale", 0, inv.available_quantity, inv.reserved_quantity,
                  f"{r.quantity} unit(s) sold", f"order:{order_id}")
    return len(rows)


def adjust(db: Session, inv: StoreInventory, mtype: str, quantity: int, reason: str | None, actor: int | None) -> StoreInventory:
    """stock_in (+), stock_out (-), adjustment (set absolute available quantity)."""
    prev = inv.available_quantity
    if mtype == "stock_in":
        delta = quantity
    elif mtype == "stock_out":
        delta = -quantity
    else:  # adjustment: quantity is the counted on-hand available amount
        delta = quantity - prev
    row = db.execute(text("""
        UPDATE inventory.store_inventory SET available_quantity = available_quantity + :d, updated_at = now()
         WHERE id = :id AND available_quantity + :d >= 0
     RETURNING id, store_product_id, store_id, business_id, product_name, available_quantity, reserved_quantity,
               low_stock_threshold"""), {"d": delta, "id": inv.id}).first()
    if row is None:
        raise ReservationFailed(inv.store_product_id, quantity, prev, "Not enough available stock for this stock-out")
    _movement(db, row.id, row.store_id, mtype, delta, row.available_quantity, row.reserved_quantity, reason, None, actor)
    _changed(db, row, row.low_stock_threshold, prev)
    db.refresh(inv)
    return inv


def extend_order(db: Session, order_id: int, hours: int = 72) -> int:
    """Store accepted the order: keep its stock held while it is prepared and fulfilled."""
    rows = db.scalars(select(Reservation).where(Reservation.order_id == order_id, Reservation.status == "active")).all()
    for r in rows:
        r.expires_at = now() + timedelta(hours=hours)
    return len(rows)


def expire_due(db: Session) -> list[int]:
    """Release reservations whose TTL passed; returns affected order ids."""
    order_ids = db.scalars(select(Reservation.order_id).where(Reservation.status == "active",
                                                              Reservation.expires_at < now()).distinct()).all()
    for oid in order_ids:
        release_order(db, oid, reason="reservation expired", final_status="expired")
        emit(db, "reservation.expired", {"order_id": oid}, SERVICE)
    return list(order_ids)

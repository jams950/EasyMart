import os
import random

import pytest
from sqlalchemy import delete, text

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://postgres@localhost:5432/stocksync")

from shared.db import SessionLocal  # noqa: E402
from services.inventory_service.models import InventoryMovement, Reservation, StoreInventory  # noqa: E402


@pytest.fixture
def db():
    s = SessionLocal()
    yield s
    s.close()


@pytest.fixture
def inventory_row(db):
    """A throwaway inventory record with 10 units (ids far outside seeded ranges)."""
    spid = random.randint(10**9, 2 * 10**9)
    inv = StoreInventory(store_product_id=spid, store_id=999_999, business_id=999_999, product_name="Test Item",
                         sku=f"T-{spid}", available_quantity=10, reserved_quantity=0, low_stock_threshold=2)
    db.add(inv)
    db.commit()
    yield inv
    db.execute(delete(Reservation).where(Reservation.inventory_id == inv.id))
    db.execute(delete(InventoryMovement).where(InventoryMovement.inventory_id == inv.id))
    db.execute(delete(StoreInventory).where(StoreInventory.id == inv.id))
    db.execute(text("DELETE FROM platform.event_outbox WHERE payload->>'store_product_id' = :s"), {"s": str(spid)})
    db.commit()

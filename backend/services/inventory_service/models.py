"""Inventory & Reservation Service data (schema: inventory)."""
from datetime import datetime

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from shared.db import Base, TimestampMixin

S = {"schema": "inventory"}


class StoreInventory(TimestampMixin, Base):
    __tablename__ = "store_inventory"
    __table_args__ = (
        CheckConstraint("available_quantity >= 0", name="ck_inv_available_nonneg"),
        CheckConstraint("reserved_quantity >= 0", name="ck_inv_reserved_nonneg"),
        S,
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    store_product_id: Mapped[int] = mapped_column(BigInteger, unique=True, nullable=False)
    store_id: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    business_id: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    product_name: Mapped[str] = mapped_column(String(200), nullable=False)
    sku: Mapped[str] = mapped_column(String(64), nullable=False)
    available_quantity: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    reserved_quantity: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    low_stock_threshold: Mapped[int] = mapped_column(Integer, default=5, nullable=False)


class InventoryMovement(Base):
    __tablename__ = "inventory_movements"
    __table_args__ = (
        CheckConstraint(
            "movement_type in ('stock_in','stock_out','adjustment','reservation','release','sale','expired')",
            name="ck_movement_type",
        ),
        Index("ix_movements_store_created", "store_id", "created_at"),
        S,
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    inventory_id: Mapped[int] = mapped_column(ForeignKey("inventory.store_inventory.id", ondelete="CASCADE"), index=True)
    store_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    movement_type: Mapped[str] = mapped_column(String(20), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)  # signed change to available
    available_after: Mapped[int] = mapped_column(Integer, nullable=False)
    reserved_after: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str | None] = mapped_column(Text)
    reference: Mapped[str | None] = mapped_column(String(64))  # e.g. order id
    actor_user_id: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    inventory: Mapped[StoreInventory] = relationship(lazy="joined")


class Reservation(TimestampMixin, Base):
    __tablename__ = "reservations"
    __table_args__ = (
        UniqueConstraint("order_id", "inventory_id", name="uq_reservation_order_item"),
        CheckConstraint("quantity > 0", name="ck_reservation_qty"),
        CheckConstraint("status in ('active','released','committed','expired')", name="ck_reservation_status"),
        Index("ix_reservations_status_expires", "status", "expires_at"),
        S,
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    order_id: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    inventory_id: Mapped[int] = mapped_column(ForeignKey("inventory.store_inventory.id"), index=True, nullable=False)
    store_product_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    store_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="active", nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

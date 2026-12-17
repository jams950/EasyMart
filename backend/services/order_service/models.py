"""Order Management Service data (schema: orders)."""
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (BigInteger, CheckConstraint, DateTime, ForeignKey, Index, Integer, Numeric, SmallInteger, String, Text,
                        UniqueConstraint)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from shared.db import Base, TimestampMixin

S = {"schema": "orders"}

ORDER_STATUSES = ("pending", "confirmed", "preparing", "ready_for_pickup", "out_for_delivery", "completed",
                  "cancelled", "rejected")


class Cart(TimestampMixin, Base):
    __tablename__ = "carts"
    __table_args__ = S

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    customer_user_id: Mapped[int] = mapped_column(BigInteger, unique=True, nullable=False)
    items: Mapped[list["CartItem"]] = relationship(back_populates="cart", cascade="all, delete-orphan", lazy="selectin")


class CartItem(TimestampMixin, Base):
    __tablename__ = "cart_items"
    __table_args__ = (UniqueConstraint("cart_id", "store_product_id", name="uq_cart_item"),
                      CheckConstraint("quantity > 0 AND quantity <= 999", name="ck_cart_qty"), S)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    cart_id: Mapped[int] = mapped_column(ForeignKey("orders.carts.id", ondelete="CASCADE"), index=True)
    store_product_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    store_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    cart: Mapped[Cart] = relationship(back_populates="items")


class Order(TimestampMixin, Base):
    __tablename__ = "orders"
    __table_args__ = (
        CheckConstraint("status in " + str(ORDER_STATUSES), name="ck_order_status"),
        CheckConstraint("fulfillment_type in ('pickup','delivery')", name="ck_fulfillment"),
        Index("ix_orders_store_status", "store_id", "status"),
        # One order per (customer, idempotency key): a retried or double-submitted
        # checkout returns the first order instead of creating a second one.
        UniqueConstraint("customer_user_id", "idempotency_key", name="uq_orders_idempotency"),
        S,
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    order_number: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    customer_user_id: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    idempotency_key: Mapped[str | None] = mapped_column(String(64))
    customer_name: Mapped[str] = mapped_column(String(150), nullable=False)
    customer_phone: Mapped[str | None] = mapped_column(String(40))
    store_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    store_name: Mapped[str] = mapped_column(String(150), nullable=False)
    business_id: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    status: Mapped[str] = mapped_column(String(30), default="pending", nullable=False)
    reservation_status: Mapped[str] = mapped_column(String(20), default="pending", nullable=False)
    fulfillment_type: Mapped[str] = mapped_column(String(20), nullable=False)
    delivery_address: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)
    subtotal: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    delivery_fee: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0, nullable=False)
    total: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    status_reason: Mapped[str | None] = mapped_column(Text)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    items: Mapped[list["OrderItem"]] = relationship(back_populates="order", cascade="all, delete-orphan", lazy="selectin")
    history: Mapped[list["OrderStatusHistory"]] = relationship(
        back_populates="order", cascade="all, delete-orphan", lazy="selectin", order_by="OrderStatusHistory.id"
    )
    payment: Mapped["Payment"] = relationship(back_populates="order", uselist=False, lazy="joined")


class OrderItem(Base):
    __tablename__ = "order_items"
    __table_args__ = (CheckConstraint("quantity > 0", name="ck_order_item_qty"), S)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.orders.id", ondelete="CASCADE"), index=True)
    store_product_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    product_name: Mapped[str] = mapped_column(String(200), nullable=False)
    sku: Mapped[str] = mapped_column(String(64), nullable=False)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    line_total: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    order: Mapped[Order] = relationship(back_populates="items")


class OrderStatusHistory(Base):
    __tablename__ = "order_status_history"
    __table_args__ = S

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.orders.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(30), nullable=False)
    note: Mapped[str | None] = mapped_column(Text)
    actor_user_id: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    order: Mapped[Order] = relationship(back_populates="history")


class Payment(TimestampMixin, Base):
    """Simulated payment record. StockSync does NOT process real payments."""

    __tablename__ = "payments"
    __table_args__ = (CheckConstraint("method in ('cash','simulated_gcash','simulated_maya','simulated_card','simulated_ewallet','bank_transfer')", name="ck_pay_method"), S)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.orders.id", ondelete="CASCADE"), unique=True)
    method: Mapped[str] = mapped_column(String(30), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    # unpaid | pending_verification (customer sent a reference) | paid (seller verified or cash collected)
    # | payment_rejected | simulated_paid / refunded_simulated (older demo records) | void
    status: Mapped[str] = mapped_column(String(30), default="unpaid", nullable=False)
    reference: Mapped[str | None] = mapped_column(String(64))
    order: Mapped[Order] = relationship(back_populates="payment")


class ProductReview(TimestampMixin, Base):
    """A rating from a customer who bought the item (one per order line, completed orders only)."""

    __tablename__ = "product_reviews"
    __table_args__ = (UniqueConstraint("order_item_id", name="uq_review_order_item"),
                      CheckConstraint("rating between 1 and 5", name="ck_review_rating"), S)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.orders.id", ondelete="CASCADE"), index=True)
    order_item_id: Mapped[int] = mapped_column(ForeignKey("orders.order_items.id", ondelete="CASCADE"), nullable=False)
    store_product_id: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    store_id: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    customer_user_id: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    customer_name: Mapped[str] = mapped_column(String(150), nullable=False)
    rating: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    comment: Mapped[str | None] = mapped_column(Text)
    seller_reply: Mapped[str | None] = mapped_column(Text)

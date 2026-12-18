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


# Every value a payment status may take (also enforced by a database CHECK constraint, migration 0006).
#   unpaid                cash on delivery / at pickup, not collected yet ("Pay on delivery")
#   awaiting_payment      GCash / Maya / bank transfer chosen, customer has not sent a reference yet
#   pending_verification  customer sent a reference; the store has not checked its account yet
#   paid                  the store found the money in its own account, or collected the cash
#   payment_rejected      the store could not find the payment (the customer may send a corrected reference)
#   void                  order cancelled or rejected before any payment was confirmed
#   expired               order cancelled because the store did not confirm in time, before payment was confirmed
#   refund_pending        order cancelled after the payment was confirmed: the store owes a refund
#   simulated_paid / refunded_simulated   placeholder values from the original sample data only; never "verified"
PAYMENT_STATUSES = ("unpaid", "awaiting_payment", "pending_verification", "paid", "payment_rejected", "void", "expired",
                    "refund_pending", "simulated_paid", "refunded_simulated")


class Payment(TimestampMixin, Base):
    """How an order is paid. EasyMart never holds money: e-wallet and bank payments go straight to the store,
    and only the store's staff can confirm them (see logic.set_payment_status)."""

    __tablename__ = "payments"
    __table_args__ = (CheckConstraint("method in ('cash','simulated_gcash','simulated_maya','simulated_card','simulated_ewallet','bank_transfer')", name="ck_pay_method"),
                      CheckConstraint("status in (" + ",".join(f"'{v}'" for v in PAYMENT_STATUSES) + ")", name="ck_pay_status"),
                      CheckConstraint("amount >= 0", name="ck_pay_amount"), S)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.orders.id", ondelete="CASCADE"), unique=True)
    method: Mapped[str] = mapped_column(String(30), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    status: Mapped[str] = mapped_column(String(30), default="unpaid", nullable=False)
    # Transaction reference from the customer's GCash / Maya / bank receipt. Unique per method among live
    # payments (index uq_payment_reference, migration 0006), so one receipt cannot pay for two orders.
    reference: Mapped[str | None] = mapped_column(String(64))
    order: Mapped[Order] = relationship(back_populates="payment")
    events: Mapped[list["PaymentEvent"]] = relationship(back_populates="payment", order_by="PaymentEvent.id",
                                                        cascade="all, delete-orphan")


class PaymentEvent(Base):
    """Append-only history of every payment status change: who, when, from what, to what, and why."""

    __tablename__ = "payment_events"
    __table_args__ = S

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    payment_id: Mapped[int] = mapped_column(ForeignKey("orders.payments.id", ondelete="CASCADE"), index=True, nullable=False)
    order_id: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    from_status: Mapped[str | None] = mapped_column(String(30))
    to_status: Mapped[str] = mapped_column(String(30), nullable=False)
    reference: Mapped[str | None] = mapped_column(String(64))
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    note: Mapped[str | None] = mapped_column(Text)
    actor_user_id: Mapped[int | None] = mapped_column(BigInteger)
    actor_role: Mapped[str] = mapped_column(String(20), nullable=False)  # customer | owner | employee | system
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    payment: Mapped[Payment] = relationship(back_populates="events")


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

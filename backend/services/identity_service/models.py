"""Identity & Business Service data (schema: identity)."""
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (BigInteger, Boolean, CheckConstraint, Date, DateTime, ForeignKey, Integer, Numeric, String,
                        Text, UniqueConstraint)
from sqlalchemy import func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from shared.db import Base, TimestampMixin

S = {"schema": "identity"}


class User(TimestampMixin, Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("role in ('admin','owner','employee','customer')", name="ck_users_role"),
                      CheckConstraint("status in ('active','suspended','disabled')", name="ck_users_status"), S)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(40))
    role: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(20), default="active", nullable=False)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    avatar_url: Mapped[str | None] = mapped_column(String(500))


class Customer(TimestampMixin, Base):
    __tablename__ = "customers"
    __table_args__ = S

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("identity.users.id", ondelete="CASCADE"), unique=True, nullable=False)
    default_address: Mapped[str | None] = mapped_column(Text)
    city: Mapped[str | None] = mapped_column(String(80))
    user: Mapped[User] = relationship(lazy="joined")


class Business(TimestampMixin, Base):
    __tablename__ = "businesses"
    __table_args__ = (CheckConstraint("status in ('pending','approved','rejected','suspended')", name="ck_business_status"), S)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    owner_user_id: Mapped[int] = mapped_column(ForeignKey("identity.users.id"), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(150), nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(60), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    contact_number: Mapped[str] = mapped_column(String(40), nullable=False)
    logo_url: Mapped[str | None] = mapped_column(String(500))
    supporting_info: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="pending", nullable=False, index=True)
    status_reason: Mapped[str | None] = mapped_column(Text)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_benchmark: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Invented demo business (seed script): never shown on the public marketplace.
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    owner: Mapped[User] = relationship(lazy="joined")
    stores: Mapped[list["Store"]] = relationship(back_populates="business", lazy="selectin")


class Store(TimestampMixin, Base):
    __tablename__ = "stores"
    __table_args__ = (CheckConstraint("status in ('active','inactive')", name="ck_store_status"), S)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey("identity.businesses.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    address: Mapped[str] = mapped_column(Text, nullable=False)
    city: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    phone: Mapped[str | None] = mapped_column(String(40))
    opening_hours: Mapped[str | None] = mapped_column(String(120))
    offers_delivery: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    offers_pickup: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="active", nullable=False)
    cover_url: Mapped[str | None] = mapped_column(String(500))  # the admin-approved cover photo only
    barangay: Mapped[str | None] = mapped_column(String(80))
    street: Mapped[str | None] = mapped_column(String(200))  # purok / street
    # pending | approved | rejected: a store is public only once an admin has checked it.
    review_status: Mapped[str] = mapped_column(String(20), default="approved", nullable=False)
    review_note: Mapped[str | None] = mapped_column(Text)

    business: Mapped[Business] = relationship(back_populates="stores")
    photos: Mapped[list["StorePhoto"]] = relationship(lazy="selectin", order_by="StorePhoto.id",
                                                      cascade="all, delete-orphan")


class StorePhoto(Base):
    """A photo of the physical store, shown publicly only after an admin approves it."""
    __tablename__ = "store_photos"
    __table_args__ = S

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    store_id: Mapped[int] = mapped_column(ForeignKey("identity.stores.id", ondelete="CASCADE"), index=True, nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)  # profile | cover | interior | other
    url: Mapped[str] = mapped_column(String(500), nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="pending", nullable=False)  # pending | approved | rejected
    review_note: Mapped[str | None] = mapped_column(Text)
    uploaded_by: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Employee(TimestampMixin, Base):
    __tablename__ = "employees"
    __table_args__ = S

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("identity.users.id", ondelete="CASCADE"), unique=True, nullable=False)
    business_id: Mapped[int] = mapped_column(ForeignKey("identity.businesses.id", ondelete="CASCADE"), index=True, nullable=False)
    store_id: Mapped[int] = mapped_column(ForeignKey("identity.stores.id"), index=True, nullable=False)
    position: Mapped[str | None] = mapped_column(String(80))
    permissions: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    user: Mapped[User] = relationship(lazy="joined")
    store: Mapped[Store] = relationship(lazy="joined")


class SubscriptionPlan(TimestampMixin, Base):
    __tablename__ = "subscription_plans"
    __table_args__ = S

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    monthly_price: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    features: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    max_stores: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    max_employees: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class Subscription(TimestampMixin, Base):
    __tablename__ = "subscriptions"
    __table_args__ = (CheckConstraint("status in ('trial','active','past_due','cancelled')", name="ck_sub_status"), S)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey("identity.businesses.id", ondelete="CASCADE"), unique=True, nullable=False)
    plan_id: Mapped[int] = mapped_column(ForeignKey("identity.subscription_plans.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="trial", nullable=False)
    current_period_start: Mapped[date] = mapped_column(Date, nullable=False)
    current_period_end: Mapped[date] = mapped_column(Date, nullable=False)

    plan: Mapped[SubscriptionPlan] = relationship(lazy="joined")
    business: Mapped[Business] = relationship(lazy="joined")


class SubscriptionInvoice(Base):
    """Simulated billing records. No real payment is processed."""

    __tablename__ = "subscription_invoices"
    __table_args__ = S

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    subscription_id: Mapped[int] = mapped_column(ForeignKey("identity.subscriptions.id", ondelete="CASCADE"), index=True)
    business_id: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    plan_code: Mapped[str] = mapped_column(String(20), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="simulated_paid", nullable=False)
    period_start: Mapped[date] = mapped_column(Date, nullable=False)
    period_end: Mapped[date] = mapped_column(Date, nullable=False)
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class ContactMessage(Base):
    __tablename__ = "contact_messages"
    __table_args__ = S

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    subject: Mapped[str] = mapped_column(String(200), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class CustomerAddress(TimestampMixin, Base):
    """A saved delivery address. A customer may keep several; one is the default."""

    __tablename__ = "customer_addresses"
    __table_args__ = S

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("identity.users.id", ondelete="CASCADE"), index=True, nullable=False)
    label: Mapped[str] = mapped_column(String(40), default="Home", nullable=False)
    recipient_name: Mapped[str] = mapped_column(String(150), nullable=False)
    phone: Mapped[str] = mapped_column(String(40), nullable=False)
    municipality: Mapped[str] = mapped_column(String(80), nullable=False)
    barangay: Mapped[str] = mapped_column(String(100), nullable=False)
    street: Mapped[str] = mapped_column(String(200), nullable=False)
    landmark: Mapped[str | None] = mapped_column(String(200))
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


DIRECTORY_CATEGORIES = ("mall", "supermarket", "grocery", "public_market", "pharmacy", "hardware", "construction",
                        "general_merchandise", "other")
DIRECTORY_VERIFICATION = ("verified", "partially_verified", "unverified", "not_found")
DIRECTORY_OPERATING = ("operating", "temporarily_closed", "permanently_closed", "unknown")
DIRECTORY_REVIEW = ("pending", "approved", "rejected")


def _in(col: str, values: tuple[str, ...]) -> str:
    return f"{col} in (" + ",".join(f"'{v}'" for v in values) + ")"


class DirectoryListing(TimestampMixin, Base):
    """A local business in the Biliran directory and store map.

    Not an EasyMart account: a listing is information about a place (name, category, location), shown on the
    public map once an admin approves it. It can be linked to a registered EasyMart store (linked_store_id)
    when that business joins. Coordinates are stored only when they come from a traceable source (OpenStreetMap)
    or were placed by an admin; never guessed or set to a town centre.
    """

    __tablename__ = "directory_listings"
    __table_args__ = (
        CheckConstraint(_in("category", DIRECTORY_CATEGORIES), name="ck_dir_category"),
        CheckConstraint(_in("verification_status", DIRECTORY_VERIFICATION), name="ck_dir_verification"),
        CheckConstraint(_in("image_verification_status", DIRECTORY_VERIFICATION), name="ck_dir_image_verification"),
        CheckConstraint(_in("operating_status", DIRECTORY_OPERATING), name="ck_dir_operating"),
        CheckConstraint(_in("review_status", DIRECTORY_REVIEW), name="ck_dir_review"),
        CheckConstraint("(latitude IS NULL) = (longitude IS NULL)", name="ck_dir_coords_pair"),
        CheckConstraint("latitude IS NULL OR (latitude BETWEEN 11.3 AND 11.9 AND longitude BETWEEN 124.2 AND 124.7)",
                        name="ck_dir_coords_biliran"),
        UniqueConstraint("source_ref", name="uq_dir_source_ref"),
        S,
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    also_known_as: Mapped[str | None] = mapped_column(String(150))
    category: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    municipality: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    barangay: Mapped[str | None] = mapped_column(String(100))
    address: Mapped[str] = mapped_column(String(300), nullable=False)
    latitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 7))
    longitude: Mapped[Decimal | None] = mapped_column(Numeric(10, 7))
    logo_url: Mapped[str | None] = mapped_column(String(500))
    storefront_url: Mapped[str | None] = mapped_column(String(500))
    logo_source_url: Mapped[str | None] = mapped_column(String(500))
    storefront_source_url: Mapped[str | None] = mapped_column(String(500))
    verification_status: Mapped[str] = mapped_column(String(20), nullable=False, default="unverified")
    image_verification_status: Mapped[str] = mapped_column(String(20), nullable=False, default="not_found")
    operating_status: Mapped[str] = mapped_column(String(20), nullable=False, default="unknown")
    review_status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending", index=True)
    source: Mapped[str] = mapped_column(String(20), nullable=False, default="admin")  # osm | research_list | admin
    source_ref: Mapped[str | None] = mapped_column(String(60))  # e.g. "node/123" for OpenStreetMap
    linked_store_id: Mapped[int | None] = mapped_column(ForeignKey("identity.stores.id", ondelete="SET NULL"))
    remarks: Mapped[str | None] = mapped_column(Text)
    reviewed_by: Mapped[int | None] = mapped_column(BigInteger)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    linked_store: Mapped["Store | None"] = relationship()

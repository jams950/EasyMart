"""Product Catalog Service data (schema: catalog).

products       = standardized product record (shared across stores)
store_products = a store-specific listing (own price, SKU, description, image)
store_directory = read-model replica of stores, kept in sync via store.upserted events
"""
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (BigInteger, Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, Numeric, String,
                        Text, UniqueConstraint)
from sqlalchemy import func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from shared.db import Base, TimestampMixin

S = {"schema": "catalog"}


class Category(TimestampMixin, Base):
    __tablename__ = "categories"
    __table_args__ = S

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    slug: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    icon: Mapped[str | None] = mapped_column(String(40))
    description: Mapped[str | None] = mapped_column(String(255))


class Product(TimestampMixin, Base):
    __tablename__ = "products"
    __table_args__ = (UniqueConstraint("normalized_key", name="uq_products_normalized_key"), S)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    brand: Mapped[str | None] = mapped_column(String(100))
    unit: Mapped[str | None] = mapped_column(String(40))
    variant: Mapped[str | None] = mapped_column(String(100))  # flavour / variant, e.g. "Original", "Chilimansi"
    barcode: Mapped[str | None] = mapped_column(String(64), index=True)
    category_id: Mapped[int] = mapped_column(ForeignKey("catalog.categories.id"), index=True, nullable=False)
    normalized_key: Mapped[str] = mapped_column(String(320), nullable=False)
    category: Mapped[Category] = relationship(lazy="joined")


class StoreDirectory(Base):
    __tablename__ = "store_directory"
    __table_args__ = S

    store_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    business_id: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    business_name: Mapped[str] = mapped_column(String(150), nullable=False)
    business_category: Mapped[str] = mapped_column(String(60), nullable=False)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    address: Mapped[str] = mapped_column(Text, nullable=False)
    city: Mapped[str] = mapped_column(String(80), index=True, nullable=False)
    logo_url: Mapped[str | None] = mapped_column(String(500))
    cover_url: Mapped[str | None] = mapped_column(String(500))
    business_status: Mapped[str] = mapped_column(String(20), nullable=False)
    store_status: Mapped[str] = mapped_column(String(20), nullable=False)
    offers_delivery: Mapped[bool] = mapped_column(Boolean, default=True)
    offers_pickup: Mapped[bool] = mapped_column(Boolean, default=True)
    is_benchmark: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    barangay: Mapped[str | None] = mapped_column(String(80))
    photo_url: Mapped[str | None] = mapped_column(String(500))  # admin-approved photo of the physical store
    review_status: Mapped[str] = mapped_column(String(20), default="approved", nullable=False)
    synced_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class StoreProduct(TimestampMixin, Base):
    __tablename__ = "store_products"
    __table_args__ = (
        UniqueConstraint("store_id", "product_id", name="uq_store_product"),
        UniqueConstraint("store_id", "sku", name="uq_store_sku"),
        CheckConstraint("price >= 0", name="ck_price_positive"),
        CheckConstraint("compare_at_price is null or compare_at_price >= 0", name="ck_compare_at_price"),
        CheckConstraint("status in ('active','archived','unavailable')", name="ck_listing_status"),
        Index("ix_store_products_store_status", "store_id", "status"),
        S,
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    store_id: Mapped[int] = mapped_column(ForeignKey("catalog.store_directory.store_id"), nullable=False)
    business_id: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    product_id: Mapped[int] = mapped_column(ForeignKey("catalog.products.id"), index=True, nullable=False)
    sku: Mapped[str] = mapped_column(String(64), nullable=False)
    price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    image_url: Mapped[str | None] = mapped_column(String(500))
    # Original price before a discount; a listing is "on sale" when compare_at_price > price.
    compare_at_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    video_url: Mapped[str | None] = mapped_column(String(500))
    # pending | approved | rejected | changes_requested (admin product verification)
    review_status: Mapped[str] = mapped_column(String(20), default="approved", nullable=False, index=True)
    review_note: Mapped[str | None] = mapped_column(Text)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(20), default="active", nullable=False)
    # Counters maintained from order and review events (never typed in by hand).
    sold_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False, index=True)
    rating_avg: Mapped[Decimal | None] = mapped_column(Numeric(3, 2))
    rating_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # Snapshot of inventory, updated asynchronously by inventory.updated events.
    # Display only: a sale is never guaranteed until the Inventory Service reserves stock.
    available_quantity: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    low_stock_threshold: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    inventory_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    product: Mapped[Product] = relationship(lazy="joined")
    store: Mapped[StoreDirectory] = relationship(lazy="joined")
    images: Mapped[list["ProductImage"]] = relationship(lazy="selectin", order_by="ProductImage.position",
                                                        cascade="all, delete-orphan")


class ProductImage(Base):
    """Extra gallery photos for a listing (the main photo stays in store_products.image_url)."""

    __tablename__ = "product_images"
    __table_args__ = S

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    store_product_id: Mapped[int] = mapped_column(ForeignKey("catalog.store_products.id", ondelete="CASCADE"), index=True)
    url: Mapped[str] = mapped_column(String(500), nullable=False)
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class WishlistItem(Base):
    __tablename__ = "wishlist_items"
    __table_args__ = (UniqueConstraint("user_id", "store_product_id", name="uq_wishlist_user_listing"), S)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    store_product_id: Mapped[int] = mapped_column(ForeignKey("catalog.store_products.id", ondelete="CASCADE"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    listing: Mapped[StoreProduct] = relationship(lazy="joined")


class StoreFollow(Base):
    __tablename__ = "store_follows"
    __table_args__ = (UniqueConstraint("user_id", "store_id", name="uq_follow_user_store"), S)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    store_id: Mapped[int] = mapped_column(ForeignKey("catalog.store_directory.store_id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    store: Mapped[StoreDirectory] = relationship(lazy="joined")


class PromoBanner(TimestampMixin, Base):
    """Homepage carousel slide, managed by the administrator."""

    __tablename__ = "promo_banners"
    __table_args__ = S

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    subtitle: Mapped[str | None] = mapped_column(String(255))
    image_url: Mapped[str | None] = mapped_column(String(500))
    link_url: Mapped[str | None] = mapped_column(String(300))
    cta_label: Mapped[str | None] = mapped_column(String(40))
    tone: Mapped[str] = mapped_column(String(20), default="navy", nullable=False)
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    starts_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PhotoReport(Base):
    """A shopper's report that a product photo does not match the product."""
    __tablename__ = "photo_reports"
    __table_args__ = {"schema": "catalog"}

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    store_product_id: Mapped[int | None] = mapped_column(ForeignKey("catalog.store_products.id", ondelete="CASCADE"), index=True)
    store_id: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    reporter_user_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    reason: Mapped[str] = mapped_column(String(40), nullable=False)
    details: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="open", nullable=False, index=True)
    admin_note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    listing: Mapped["StoreProduct"] = relationship(lazy="joined")

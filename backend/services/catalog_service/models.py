"""Product Catalog Service data (schema: catalog).

products       = standardized product record (shared across stores)
store_products = a store-specific listing (own price, SKU, description, image)
store_directory = read-model replica of stores, kept in sync via store.upserted events
"""
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (BigInteger, Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, Numeric, String,
                        Text, UniqueConstraint)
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
    business_status: Mapped[str] = mapped_column(String(20), nullable=False)
    store_status: Mapped[str] = mapped_column(String(20), nullable=False)
    offers_delivery: Mapped[bool] = mapped_column(Boolean, default=True)
    offers_pickup: Mapped[bool] = mapped_column(Boolean, default=True)
    is_benchmark: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    synced_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class StoreProduct(TimestampMixin, Base):
    __tablename__ = "store_products"
    __table_args__ = (
        UniqueConstraint("store_id", "product_id", name="uq_store_product"),
        UniqueConstraint("store_id", "sku", name="uq_store_sku"),
        CheckConstraint("price >= 0", name="ck_price_positive"),
        CheckConstraint("status in ('active','archived')", name="ck_listing_status"),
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
    status: Mapped[str] = mapped_column(String(20), default="active", nullable=False)
    # Snapshot of inventory, updated asynchronously by inventory.updated events.
    # Display only: a sale is never guaranteed until the Inventory Service reserves stock.
    available_quantity: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    low_stock_threshold: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    inventory_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    product: Mapped[Product] = relationship(lazy="joined")
    store: Mapped[StoreDirectory] = relationship(lazy="joined")

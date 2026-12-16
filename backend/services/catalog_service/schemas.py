from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, Field

from shared.schemas import ORMModel


class CategoryOut(ORMModel):
    id: int
    name: str
    slug: str
    icon: str | None
    description: str | None


class CategoryIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    icon: str | None = Field(default=None, max_length=40)
    description: str | None = Field(default=None, max_length=255)


class ProductIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    brand: str | None = Field(default=None, max_length=100)
    unit: str | None = Field(default=None, max_length=40)
    barcode: str | None = Field(default=None, pattern=r"^\d{8,14}$")
    category_id: int


class ListingCreate(BaseModel):
    store_id: int
    product: ProductIn
    sku: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_\-]{1,63}$")
    price: Decimal = Field(ge=0, le=1_000_000, decimal_places=2)
    description: str | None = Field(default=None, max_length=4000)
    initial_stock: int = Field(default=0, ge=0, le=1_000_000)
    low_stock_threshold: int = Field(default=5, ge=0, le=100_000)


class ListingUpdate(BaseModel):
    price: Decimal | None = Field(default=None, ge=0, le=1_000_000, decimal_places=2)
    description: str | None = Field(default=None, max_length=4000)
    sku: str | None = Field(default=None, pattern=r"^[A-Za-z0-9][A-Za-z0-9_\-]{1,63}$")
    low_stock_threshold: int | None = Field(default=None, ge=0, le=100_000)
    name: str | None = Field(default=None, min_length=2, max_length=200)
    brand: str | None = Field(default=None, max_length=100)
    unit: str | None = Field(default=None, max_length=40)
    category_id: int | None = None


class ListingOut(BaseModel):
    listing_id: int
    product_id: int
    store_id: int
    business_id: int
    name: str
    brand: str | None
    unit: str | None
    barcode: str | None = None
    category_id: int
    category: str
    description: str | None
    price: float
    sku: str
    image_url: str | None
    status: str
    store_name: str
    city: str
    address: str
    available_quantity: int
    low_stock_threshold: int
    stock_status: str
    inventory_updated_at: datetime | None
    updated_at: datetime
    created_at: datetime


class LookupIn(BaseModel):
    listing_ids: list[int] = Field(min_length=1, max_length=200)


class BenchmarkIn(BaseModel):
    query: str = Field(default="rice", max_length=100)
    store_count: int | None = Field(default=None, ge=1, le=1000)
    workers: list[int] = Field(default=[2, 4, 8])
    repeats: int = Field(default=5, ge=1, le=30)

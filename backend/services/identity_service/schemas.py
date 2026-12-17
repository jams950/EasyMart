from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, EmailStr, Field, field_validator

from shared.schemas import ORMModel

BUSINESS_CATEGORIES = ["Grocery", "Convenience", "Hardware", "Clothing", "School & Office Supplies", "General Merchandise"]


def _strong(v: str) -> str:
    if len(v) < 8 or not any(c.isdigit() for c in v) or not any(c.isalpha() for c in v):
        raise ValueError("Password must be at least 8 characters and contain letters and numbers")
    return v


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class CustomerRegisterIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=150)
    email: EmailStr
    phone: str | None = Field(default=None, max_length=40)
    city: str | None = Field(default=None, max_length=80)
    password: str = Field(max_length=128)
    _pw = field_validator("password")(_strong)


class BusinessRegisterIn(BaseModel):
    business_name: str = Field(min_length=2, max_length=150)
    business_category: str
    owner_name: str = Field(min_length=2, max_length=150)
    email: EmailStr
    contact_number: str = Field(min_length=5, max_length=40)
    store_address: str = Field(min_length=5, max_length=500)
    city: str = Field(min_length=2, max_length=80)
    barangay: str = Field(min_length=2, max_length=80)
    street: str = Field(min_length=2, max_length=200)
    opening_hours: str = Field(min_length=3, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    supporting_info: str | None = Field(default=None, max_length=2000)
    plan_code: str = "basic"
    password: str = Field(max_length=128)
    _pw = field_validator("password")(_strong)

    @field_validator("business_category")
    @classmethod
    def _cat(cls, v: str) -> str:
        if v not in BUSINESS_CATEGORIES:
            raise ValueError(f"Category must be one of: {', '.join(BUSINESS_CATEGORIES)}")
        return v


class UserOut(ORMModel):
    id: int
    email: str
    full_name: str
    phone: str | None
    role: str
    status: str
    created_at: datetime
    last_login_at: datetime | None = None
    avatar_url: str | None = None


class MeOut(BaseModel):
    user: UserOut
    business_id: int | None = None
    business_name: str | None = None
    business_status: str | None = None
    store_ids: list[int] = []
    plan: str | None = None
    customer: dict | None = None


class AuthOut(MeOut):
    access_token: str
    token_type: str = "bearer"


class ProfileUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    phone: str | None = Field(default=None, max_length=40)
    default_address: str | None = Field(default=None, max_length=500)
    city: str | None = Field(default=None, max_length=80)


class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(max_length=128)
    _pw = field_validator("new_password")(_strong)


class StoreOut(ORMModel):
    id: int
    business_id: int
    name: str
    address: str
    city: str
    phone: str | None
    opening_hours: str | None
    offers_delivery: bool
    offers_pickup: bool
    status: str
    created_at: datetime
    cover_url: str | None = None
    barangay: str | None = None
    street: str | None = None
    review_status: str = "approved"
    review_note: str | None = None


class StorePhotoOut(ORMModel):
    id: int
    store_id: int
    kind: str
    url: str
    status: str
    review_note: str | None
    created_at: datetime


class PublicStoreOut(StoreOut):
    business_name: str
    business_category: str
    business_description: str | None
    logo_url: str | None
    photo_url: str | None = None          # admin-approved photo of the physical store
    photos: list[StorePhotoOut] = []      # approved photos only
    owner_name: str | None = None         # business owner / authorized representative


class ReviewIn(BaseModel):
    action: str = Field(pattern="^(approve|reject)$")
    note: str | None = Field(default=None, max_length=500)


class StoreIn(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    address: str = Field(min_length=5, max_length=500)
    city: str = Field(min_length=2, max_length=80)
    barangay: str = Field(min_length=2, max_length=80)
    street: str = Field(min_length=2, max_length=200)
    phone: str | None = Field(default=None, max_length=40)
    opening_hours: str | None = Field(default=None, max_length=120)
    offers_delivery: bool = True
    offers_pickup: bool = True


class StoreUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    address: str | None = Field(default=None, min_length=5, max_length=500)
    city: str | None = Field(default=None, min_length=2, max_length=80)
    barangay: str | None = Field(default=None, min_length=2, max_length=80)
    street: str | None = Field(default=None, min_length=2, max_length=200)
    phone: str | None = None
    opening_hours: str | None = None
    offers_delivery: bool | None = None
    offers_pickup: bool | None = None
    status: str | None = Field(default=None, pattern="^(active|inactive)$")


class BusinessOut(ORMModel):
    id: int
    name: str
    category: str
    description: str | None
    email: str
    contact_number: str
    logo_url: str | None
    supporting_info: str | None
    status: str
    status_reason: str | None
    created_at: datetime
    reviewed_at: datetime | None


class BusinessAdminOut(BusinessOut):
    owner_name: str
    owner_email: str
    store_count: int
    plan: str | None


class BusinessUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    description: str | None = Field(default=None, max_length=2000)
    email: EmailStr | None = None
    contact_number: str | None = Field(default=None, min_length=5, max_length=40)


class EmployeeIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=150)
    email: EmailStr
    phone: str | None = None
    store_id: int
    position: str | None = Field(default="Store Staff", max_length=80)
    password: str = Field(max_length=128)
    _pw = field_validator("password")(_strong)


class EmployeeUpdate(BaseModel):
    store_id: int | None = None
    position: str | None = None
    is_active: bool | None = None


class EmployeeOut(BaseModel):
    id: int
    user_id: int
    full_name: str
    email: str
    phone: str | None
    store_id: int
    store_name: str
    position: str | None
    is_active: bool
    created_at: datetime


class PlanOut(ORMModel):
    id: int
    code: str
    name: str
    monthly_price: Decimal
    description: str | None
    features: list
    max_stores: int
    max_employees: int
    is_active: bool
    sort_order: int


class PlanIn(BaseModel):
    code: str = Field(pattern="^[a-z_]{2,20}$")
    name: str = Field(min_length=2, max_length=60)
    monthly_price: Decimal = Field(ge=0)
    description: str | None = None
    features: list[str] = []
    max_stores: int = Field(default=1, ge=1)
    max_employees: int = Field(default=0, ge=0)
    is_active: bool = True
    sort_order: int = 0


class PlanUpdate(BaseModel):
    name: str | None = None
    monthly_price: Decimal | None = Field(default=None, ge=0)
    description: str | None = None
    features: list[str] | None = None
    max_stores: int | None = Field(default=None, ge=1)
    max_employees: int | None = Field(default=None, ge=0)
    is_active: bool | None = None


class SubscriptionOut(BaseModel):
    id: int
    business_id: int
    business_name: str
    status: str
    plan: PlanOut
    current_period_start: date
    current_period_end: date


class InvoiceOut(ORMModel):
    id: int
    plan_code: str
    amount: Decimal
    status: str
    period_start: date
    period_end: date
    issued_at: datetime


class ChangePlanIn(BaseModel):
    plan_code: str


class StatusChangeIn(BaseModel):
    status: str
    reason: str | None = Field(default=None, max_length=1000)


class ContactIn(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    email: EmailStr
    subject: str = Field(min_length=2, max_length=200)
    message: str = Field(min_length=5, max_length=5000)


class AddressIn(BaseModel):
    label: str = Field(default="Home", min_length=1, max_length=40)
    recipient_name: str = Field(min_length=2, max_length=150)
    phone: str = Field(pattern=r"^(\+?63|0)9\d{9}$")
    municipality: str = Field(min_length=2, max_length=80)
    barangay: str = Field(min_length=2, max_length=100)
    street: str = Field(min_length=2, max_length=200)
    landmark: str | None = Field(default=None, max_length=200)
    is_default: bool = False


class AddressOut(ORMModel):
    id: int
    label: str
    recipient_name: str
    phone: str
    municipality: str
    barangay: str
    street: str
    landmark: str | None
    is_default: bool

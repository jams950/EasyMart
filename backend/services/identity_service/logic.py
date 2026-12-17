"""Identity domain helpers: building principals, emitting store events, plan checks."""
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from shared.events import emit
from shared.security import Principal

from .models import Business, Customer, Employee, Store, Subscription, SubscriptionInvoice, SubscriptionPlan, User

SERVICE = "identity"


def build_principal(db: Session, user: User) -> tuple[Principal, dict]:
    extra: dict = {"business_name": None, "business_status": None, "customer": None}
    p = Principal(user_id=user.id, role=user.role, name=user.full_name, email=user.email)
    if user.role == "owner":
        biz = db.scalar(select(Business).where(Business.owner_user_id == user.id))
        if biz:
            p.business_id = biz.id
            p.store_ids = [s.id for s in biz.stores]
            sub = db.scalar(select(Subscription).where(Subscription.business_id == biz.id))
            p.plan = sub.plan.code if sub and sub.status in ("trial", "active") else None
            extra.update(business_name=biz.name, business_status=biz.status)
    elif user.role == "employee":
        emp = db.scalar(select(Employee).where(Employee.user_id == user.id))
        if emp and emp.is_active:
            p.business_id = emp.business_id
            p.store_ids = [emp.store_id]
            biz = db.get(Business, emp.business_id)
            extra.update(business_name=biz.name if biz else None, business_status=biz.status if biz else None)
            sub = db.scalar(select(Subscription).where(Subscription.business_id == emp.business_id))
            p.plan = sub.plan.code if sub else None
    elif user.role == "customer":
        cust = db.scalar(select(Customer).where(Customer.user_id == user.id))
        if cust:
            p.customer_id = cust.id
            extra["customer"] = {"id": cust.id, "default_address": cust.default_address, "city": cust.city}
    return p, extra


# ---------------------------------------------------------------- Biliran locations and store visibility
DEFAULT_LOCATIONS = {"province": "Biliran",
                     "municipalities": ["Naval", "Biliran", "Cabucgayan", "Caibiran", "Almeria", "Kawayan", "Culaba",
                                        "Maripipi"]}


def served_locations(db: Session) -> dict:
    from shared.platform_models import PlatformSetting
    row = db.get(PlatformSetting, "locations")
    return {**DEFAULT_LOCATIONS, **(row.value if row else {})}


def check_municipality(db: Session, city: str | None) -> str | None:
    """Stores must be physically located in one of the municipalities StockSync serves (Biliran Province)."""
    if city is None:
        return None
    towns = served_locations(db)["municipalities"]
    match = next((t for t in towns if t.lower() == city.strip().lower()), None)
    if not match:
        raise HTTPException(422, f"StockSync only lists stores located in {served_locations(db)['province']} "
                                 f"Province: {', '.join(towns)}.")
    return match


def public_store_conditions() -> list:
    """A store is on the public marketplace only when its business is approved, it is a real business (not a
    benchmark or invented demo record), the store is open and an admin has verified the store's details."""
    return [Business.status == "approved", Business.is_benchmark.is_(False), Business.is_demo.is_(False),
            Store.status == "active", Store.review_status == "approved"]


PHOTO_PRIORITY = {"profile": 0, "interior": 1, "other": 2, "cover": 3}


def store_photo_url(store: Store) -> str | None:
    """The store's main public photo: an admin-approved photo of the actual establishment."""
    ok = sorted((p for p in store.photos if p.status == "approved"), key=lambda p: (PHOTO_PRIORITY.get(p.kind, 9), -p.id))
    return ok[0].url if ok else None


def emit_store_upserted(db: Session, store: Store, business: Business) -> None:
    emit(
        db,
        "store.upserted",
        {
            "store_id": store.id,
            "business_id": business.id,
            "business_name": business.name,
            "business_category": business.category,
            "name": store.name,
            "address": store.address,
            "city": store.city,
            "logo_url": business.logo_url,
            "business_status": business.status,
            "store_status": store.status,
            "offers_delivery": store.offers_delivery,
            "offers_pickup": store.offers_pickup,
            "is_benchmark": business.is_benchmark,
            "cover_url": store.cover_url,
            "is_demo": business.is_demo,
            "barangay": store.barangay,
            "review_status": store.review_status,
            "photo_url": store_photo_url(store),
        },
        SERVICE,
    )


def get_owned_business(db: Session, principal: Principal) -> Business:
    if principal.role != "owner" or not principal.business_id:
        raise HTTPException(403, "Only business owners can do this")
    biz = db.get(Business, principal.business_id)
    if not biz or biz.owner_user_id != principal.user_id:
        raise HTTPException(404, "Business not found")
    return biz


def current_plan(db: Session, business_id: int) -> SubscriptionPlan | None:
    sub = db.scalar(select(Subscription).where(Subscription.business_id == business_id))
    return sub.plan if sub and sub.status in ("trial", "active") else None


def start_subscription(db: Session, business: Business, plan: SubscriptionPlan, status: str = "trial") -> Subscription:
    today = date.today()
    sub = db.scalar(select(Subscription).where(Subscription.business_id == business.id))
    if sub is None:
        sub = Subscription(business_id=business.id, plan_id=plan.id, status=status,
                           current_period_start=today, current_period_end=today + timedelta(days=30))
        db.add(sub)
    else:
        sub.plan_id = plan.id
        sub.status = status
        sub.current_period_start = today
        sub.current_period_end = today + timedelta(days=30)
    db.flush()
    if status == "active":
        db.add(SubscriptionInvoice(subscription_id=sub.id, business_id=business.id, plan_code=plan.code,
                                   amount=plan.monthly_price, status="simulated_paid", period_start=today,
                                   period_end=today + timedelta(days=30), issued_at=datetime.now(timezone.utc)))
    return sub

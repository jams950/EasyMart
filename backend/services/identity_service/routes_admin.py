from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from shared.db import get_db
from shared.events import audit, emit
from shared.platform_models import AuditLog, PlatformSetting
from shared.schemas import client_ip
from shared.security import Principal, require_internal, require_roles

from .logic import DEFAULT_LOCATIONS, SERVICE, emit_store_upserted, store_photo_url
from .models import (Business, ContactMessage, Customer, Employee, Store, StorePhoto, Subscription, SubscriptionInvoice,
                     SubscriptionPlan, User)
from .routes_business import _public_store, _sub_out
from .schemas import (BusinessAdminOut, PlanIn, PlanOut, PlanUpdate, PublicStoreOut, ReviewIn, StatusChangeIn,
                      UserOut)

router = APIRouter(prefix="/admin", tags=["admin"])
internal = APIRouter(prefix="/internal", tags=["internal"], dependencies=[Depends(require_internal)])
admin_only = require_roles("admin")

BUSINESS_TRANSITIONS = {
    "pending": {"approved", "rejected"},
    "approved": {"suspended"},
    "suspended": {"approved"},
    "rejected": {"approved"},
}

DEFAULT_SETTINGS = {
    "marketplace": {"reservation_ttl_minutes": 30, "default_delivery_fee": 49, "maintenance_mode": False},
    "search": {"default_workers": 4, "parallel_threshold_stores": 8},
    "support": {"email": "support@stocksync.ph", "phone": "+63 53 500 1234"},
    # Served municipalities. Stores must be located in one of these; add one here to open it up.
    "locations": DEFAULT_LOCATIONS,
    # Product verification: when on, new and changed listings wait for an admin before going public.
    "verification": {"require_product_approval": True},
}


def _biz_out(db: Session, b: Business) -> BusinessAdminOut:
    sub = db.scalar(select(Subscription).where(Subscription.business_id == b.id))
    return BusinessAdminOut.model_validate(
        {**{c: getattr(b, c) for c in BusinessAdminOut.model_fields if hasattr(b, c)},
         "owner_name": b.owner.full_name, "owner_email": b.owner.email, "store_count": len(b.stores),
         "plan": sub.plan.code if sub else None})


@router.get("/stats")
def stats(_: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    return platform_stats(db)


def platform_stats(db: Session) -> dict:
    real = Business.is_benchmark.is_(False)
    by_status = dict(db.execute(select(Business.status, func.count()).where(real).group_by(Business.status)).all())
    mrr = db.scalar(select(func.coalesce(func.sum(SubscriptionPlan.monthly_price), 0)).select_from(Subscription)
                    .join(SubscriptionPlan).join(Business, Business.id == Subscription.business_id)
                    .where(Subscription.status == "active", real))
    return {
        "total_businesses": sum(by_status.values()),
        "businesses_by_status": by_status,
        "total_customers": db.scalar(select(func.count()).select_from(Customer)),
        "total_stores": db.scalar(select(func.count()).select_from(Store).join(Business).where(real)),
        "total_employees": db.scalar(select(func.count()).select_from(Employee)),
        "active_subscriptions": db.scalar(select(func.count()).select_from(Subscription).join(Business)
                                          .where(Subscription.status == "active", real)),
        "mrr": float(mrr or 0),
    }


@router.get("/businesses", response_model=list[BusinessAdminOut])
def list_businesses(status: str | None = None, q: str | None = None, _: Principal = Depends(admin_only),
                    db: Session = Depends(get_db)):
    stmt = select(Business).where(Business.is_benchmark.is_(False))
    if status:
        stmt = stmt.where(Business.status == status)
    if q:
        stmt = stmt.where(Business.name.ilike(f"%{q}%"))
    return [_biz_out(db, b) for b in db.scalars(stmt.order_by(Business.created_at.desc())).all()]


@router.get("/businesses/{business_id}")
def get_business(business_id: int, _: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    b = db.get(Business, business_id)
    if not b:
        raise HTTPException(404, "Business not found")
    return {"business": _biz_out(db, b), "stores": [_public_store(s) for s in b.stores]}


@router.post("/businesses/{business_id}/status", response_model=BusinessAdminOut)
def change_business_status(business_id: int, body: StatusChangeIn, request: Request,
                           principal: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    b = db.get(Business, business_id)
    if not b:
        raise HTTPException(404, "Business not found")
    allowed = BUSINESS_TRANSITIONS.get(b.status, set())
    if body.status not in allowed:
        raise HTTPException(409, f"Cannot change status from {b.status} to {body.status}")
    if body.status in ("rejected", "suspended") and not body.reason:
        raise HTTPException(422, "A reason is required when rejecting or suspending a business")
    old = b.status
    b.status = body.status
    b.status_reason = body.reason
    b.reviewed_at = datetime.now(timezone.utc)
    if body.status == "approved":
        sub = db.scalar(select(Subscription).where(Subscription.business_id == b.id))
        if sub and sub.status == "trial":
            from .logic import start_subscription
            start_subscription(db, b, sub.plan, status="active")
    for s in b.stores:
        # Approving the application approves the store details submitted with it.
        if body.status == "approved" and s.review_status == "pending":
            s.review_status, s.review_note = "approved", None
        emit_store_upserted(db, s, b)
    emit(db, "business.status_changed", {"business_id": b.id, "owner_user_id": b.owner_user_id, "name": b.name,
                                         "old_status": old, "status": b.status, "reason": body.reason}, SERVICE)
    audit(db, SERVICE, f"business.{body.status}", principal, "business", b.id, {"from": old, "reason": body.reason},
          client_ip(request))
    db.commit()
    return _biz_out(db, b)


@router.get("/stores", response_model=list[PublicStoreOut])
def admin_stores(q: str | None = None, _: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    stmt = select(Store).join(Business).where(Business.is_benchmark.is_(False))
    if q:
        stmt = stmt.where(or_(Store.name.ilike(f"%{q}%"), Store.city.ilike(f"%{q}%")))
    return [_public_store(s) for s in db.scalars(stmt.order_by(Store.id)).all()]


# ---------------------------------------------------------------- store verification
def _verification_row(s: Store) -> dict:
    out = _public_store(s, all_photos=True).model_dump()
    b = s.business
    return {**out, "business_status": b.status, "is_demo": b.is_demo, "owner_email": b.owner.email,
            "contact_number": b.contact_number, "supporting_info": b.supporting_info,
            "pending_photos": sum(p.status == "pending" for p in s.photos),
            "approved_photos": sum(p.status == "approved" for p in s.photos)}


@router.get("/verification/stores")
def verification_stores(status: str = Query("pending", pattern="^(pending|photos|missing_photo|all)$"),
                        _: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    """pending: store details to check · photos: stores with photos to check · missing_photo: public-eligible
    stores with no approved photo yet · all: every real store."""
    stmt = select(Store).join(Business).where(Business.is_benchmark.is_(False))
    if status == "pending":
        stmt = stmt.where(Store.review_status == "pending")
    elif status == "photos":
        stmt = stmt.where(Store.id.in_(select(StorePhoto.store_id).where(StorePhoto.status == "pending")))
    elif status == "missing_photo":
        stmt = stmt.where(Business.is_demo.is_(False),
                          ~Store.id.in_(select(StorePhoto.store_id).where(StorePhoto.status == "approved")))
    return [_verification_row(s) for s in db.scalars(stmt.order_by(Store.id)).all()]


@router.post("/stores/{store_id}/review")
def review_store(store_id: int, body: ReviewIn, request: Request, principal: Principal = Depends(admin_only),
                 db: Session = Depends(get_db)):
    s = db.get(Store, store_id)
    if not s or s.business.is_benchmark:
        raise HTTPException(404, "Store not found")
    if body.action == "reject" and not (body.note or "").strip():
        raise HTTPException(422, "Give the seller a reason so they can correct the store details")
    s.review_status = "approved" if body.action == "approve" else "rejected"
    s.review_note = (body.note or "").strip() or None
    emit_store_upserted(db, s, s.business)
    emit(db, "store.reviewed", {"store_id": s.id, "store_name": s.name, "business_id": s.business_id,
                                "status": s.review_status, "note": s.review_note}, SERVICE)
    audit(db, SERVICE, f"store.{s.review_status}", principal, "store", s.id, {"note": s.review_note}, client_ip(request))
    db.commit()
    return _verification_row(s)


@router.get("/store-photos")
def list_store_photos(status: str | None = Query(None, pattern="^(pending|approved|rejected)$"),
                      _: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    stmt = select(StorePhoto, Store.name, Store.city).join(Store, Store.id == StorePhoto.store_id).join(Business).where(
        Business.is_benchmark.is_(False))
    if status:
        stmt = stmt.where(StorePhoto.status == status)
    return [{"id": p.id, "store_id": p.store_id, "store_name": n, "city": c, "kind": p.kind, "url": p.url,
             "status": p.status, "review_note": p.review_note, "created_at": p.created_at}
            for p, n, c in db.execute(stmt.order_by(StorePhoto.id.desc()).limit(500)).all()]


@router.post("/store-photos/{photo_id}/review")
def review_store_photo(photo_id: int, body: ReviewIn, request: Request, principal: Principal = Depends(admin_only),
                       db: Session = Depends(get_db)):
    p = db.get(StorePhoto, photo_id)
    if not p:
        raise HTTPException(404, "Photo not found")
    if body.action == "reject" and not (body.note or "").strip():
        raise HTTPException(422, "Say why the photo was not accepted, e.g. it does not show this store")
    s = db.get(Store, p.store_id)
    p.status = "approved" if body.action == "approve" else "rejected"
    p.review_note = (body.note or "").strip() or None
    p.reviewed_at = datetime.now(timezone.utc)
    if p.kind == "cover":
        if p.status == "approved":
            s.cover_url = p.url
        elif s.cover_url == p.url:
            s.cover_url = None
    db.flush()
    emit_store_upserted(db, s, s.business)
    emit(db, "store_photo.reviewed", {"store_id": s.id, "store_name": s.name, "business_id": s.business_id,
                                      "kind": p.kind, "status": p.status, "note": p.review_note}, SERVICE)
    audit(db, SERVICE, f"store.photo_{p.status}", principal, "store", s.id, {"photo_id": p.id, "note": p.review_note},
          client_ip(request))
    db.commit()
    return {"id": p.id, "status": p.status, "review_note": p.review_note, "store_photo_url": store_photo_url(s)}


@router.get("/users")
def list_users(role: str | None = None, q: str | None = None, page: int = Query(1, ge=1),
               page_size: int = Query(25, ge=1, le=100), _: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    stmt = select(User).outerjoin(Business, Business.owner_user_id == User.id).where(
        or_(Business.id.is_(None), Business.is_benchmark.is_(False)))
    if role:
        stmt = stmt.where(User.role == role)
    if q:
        stmt = stmt.where(or_(User.full_name.ilike(f"%{q}%"), User.email.ilike(f"%{q}%")))
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = db.scalars(stmt.order_by(User.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    return {"items": [UserOut.model_validate(u) for u in rows], "total": total, "page": page, "page_size": page_size}


@router.post("/users/{user_id}/status", response_model=UserOut)
def change_user_status(user_id: int, body: StatusChangeIn, request: Request, principal: Principal = Depends(admin_only),
                       db: Session = Depends(get_db)):
    if body.status not in ("active", "suspended", "disabled"):
        raise HTTPException(422, "Invalid status")
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    if u.id == principal.user_id:
        raise HTTPException(409, "You cannot change your own account status")
    u.status = body.status
    audit(db, SERVICE, "user.status_changed", principal, "user", u.id, {"status": body.status, "reason": body.reason},
          client_ip(request))
    db.commit()
    return u


@router.get("/plans", response_model=list[PlanOut])
def admin_plans(_: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    return db.scalars(select(SubscriptionPlan).order_by(SubscriptionPlan.sort_order)).all()


@router.post("/plans", response_model=PlanOut, status_code=201)
def create_plan(body: PlanIn, request: Request, principal: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    plan = SubscriptionPlan(**body.model_dump())
    db.add(plan)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Plan code already exists")
    audit(db, SERVICE, "plan.created", principal, "plan", plan.id, body.model_dump(mode="json"), client_ip(request))
    db.commit()
    return plan


@router.patch("/plans/{plan_id}", response_model=PlanOut)
def update_plan(plan_id: int, body: PlanUpdate, request: Request, principal: Principal = Depends(admin_only),
                db: Session = Depends(get_db)):
    plan = db.get(SubscriptionPlan, plan_id)
    if not plan:
        raise HTTPException(404, "Plan not found")
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(plan, k, v)
    audit(db, SERVICE, "plan.updated", principal, "plan", plan.id, body.model_dump(exclude_none=True, mode="json"),
          client_ip(request))
    db.commit()
    return plan


@router.get("/subscriptions")
def admin_subscriptions(_: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    subs = db.scalars(select(Subscription).join(Business).where(Business.is_benchmark.is_(False))
                      .order_by(Subscription.id)).all()
    return [_sub_out(s) for s in subs]


@router.post("/subscriptions/{sub_id}/status")
def admin_sub_status(sub_id: int, body: StatusChangeIn, request: Request, principal: Principal = Depends(admin_only),
                     db: Session = Depends(get_db)):
    if body.status not in ("trial", "active", "past_due", "cancelled"):
        raise HTTPException(422, "Invalid subscription status")
    sub = db.get(Subscription, sub_id)
    if not sub:
        raise HTTPException(404, "Subscription not found")
    sub.status = body.status
    audit(db, SERVICE, "subscription.status_changed", principal, "subscription", sub.id, {"status": body.status},
          client_ip(request))
    db.commit()
    return _sub_out(sub)


@router.get("/revenue")
def revenue(months: int = Query(6, ge=1, le=24), _: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    since = date.today().replace(day=1) - timedelta(days=31 * (months - 1))
    month = func.date_trunc("month", SubscriptionInvoice.issued_at)
    monthly = db.execute(select(month.label("m"), func.sum(SubscriptionInvoice.amount), func.count())
                         .where(SubscriptionInvoice.issued_at >= since).group_by("m").order_by("m")).all()
    by_plan = db.execute(select(SubscriptionInvoice.plan_code, func.sum(SubscriptionInvoice.amount), func.count())
                         .where(SubscriptionInvoice.issued_at >= since).group_by(SubscriptionInvoice.plan_code)).all()
    mrr_by_plan = db.execute(select(SubscriptionPlan.code, SubscriptionPlan.name, func.count(Subscription.id),
                                    func.coalesce(func.sum(SubscriptionPlan.monthly_price), 0))
                             .select_from(SubscriptionPlan)
                             .outerjoin(Subscription, (Subscription.plan_id == SubscriptionPlan.id) &
                                        (Subscription.status == "active"))
                             .group_by(SubscriptionPlan.code, SubscriptionPlan.name, SubscriptionPlan.sort_order)
                             .order_by(SubscriptionPlan.sort_order)).all()
    recent = db.scalars(select(SubscriptionInvoice).order_by(SubscriptionInvoice.issued_at.desc()).limit(20)).all()
    names = dict(db.execute(select(Business.id, Business.name)).all())
    return {
        "note": "Simulated billing: no real payments are processed.",
        "monthly": [{"month": m.strftime("%Y-%m"), "revenue": float(r), "invoices": c} for m, r, c in monthly],
        "by_plan": [{"plan": p, "revenue": float(r), "invoices": c} for p, r, c in by_plan],
        "mrr_by_plan": [{"plan": code, "name": n, "subscribers": c, "mrr": float(m)} for code, n, c, m in mrr_by_plan],
        "recent_invoices": [{"id": i.id, "business": names.get(i.business_id, "?"), "plan": i.plan_code,
                             "amount": float(i.amount), "status": i.status, "issued_at": i.issued_at} for i in recent],
    }


@router.get("/audit-logs")
def audit_logs(q: str | None = None, service: str | None = None, page: int = Query(1, ge=1),
               page_size: int = Query(50, ge=1, le=200), _: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    stmt = select(AuditLog)
    if q:
        stmt = stmt.where(AuditLog.action.ilike(f"%{q}%"))
    if service:
        stmt = stmt.where(AuditLog.service == service)
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = db.scalars(stmt.order_by(AuditLog.id.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    names = dict(db.execute(select(User.id, User.full_name)).all())
    return {"total": total, "page": page, "page_size": page_size, "items": [
        {"id": r.id, "service": r.service, "actor": names.get(r.actor_user_id) if r.actor_user_id else "system",
         "actor_role": r.actor_role, "action": r.action, "entity_type": r.entity_type, "entity_id": r.entity_id,
         "details": r.details, "ip_address": r.ip_address, "created_at": r.created_at} for r in rows]}


@router.get("/settings")
def get_settings_(_: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    stored = {s.key: s.value for s in db.scalars(select(PlatformSetting)).all()}
    return {k: {**v, **stored.get(k, {})} for k, v in DEFAULT_SETTINGS.items()}


@router.put("/settings/{key}")
def put_setting(key: str, value: dict, request: Request, principal: Principal = Depends(admin_only),
                db: Session = Depends(get_db)):
    if key not in DEFAULT_SETTINGS:
        raise HTTPException(404, "Unknown settings group")
    unknown = set(value) - set(DEFAULT_SETTINGS[key])
    if unknown:
        raise HTTPException(422, f"Unknown settings: {', '.join(sorted(unknown))}")
    row = db.get(PlatformSetting, key)
    if row:
        row.value = {**row.value, **value}
    else:
        db.add(PlatformSetting(key=key, value=value))
    audit(db, SERVICE, "settings.updated", principal, "settings", key, value, client_ip(request))
    db.commit()
    return get_settings_(principal, db)


@router.get("/messages")
def contact_messages(_: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    rows = db.scalars(select(ContactMessage).order_by(ContactMessage.id.desc()).limit(100)).all()
    return [{"id": m.id, "name": m.name, "email": m.email, "subject": m.subject, "message": m.message,
             "created_at": m.created_at} for m in rows]


# ---------- internal (service-to-service) ----------
@internal.get("/stats")
def internal_stats(db: Session = Depends(get_db)):
    return platform_stats(db)


@internal.get("/stores/{store_id}")
def internal_store(store_id: int, db: Session = Depends(get_db)):
    s = db.get(Store, store_id)
    if not s:
        raise HTTPException(404, "Store not found")
    return {"id": s.id, "business_id": s.business_id, "name": s.name, "city": s.city, "status": s.status,
            "business_status": s.business.status, "owner_user_id": s.business.owner_user_id}

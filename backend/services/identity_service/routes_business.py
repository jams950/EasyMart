from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from shared.config import settings
from shared.db import get_db
from shared.events import audit
from shared.schemas import client_ip
from shared.uploads import save_image
from shared.security import Principal, get_principal, hash_password, require_roles

from .logic import SERVICE, current_plan, emit_store_upserted, get_owned_business, start_subscription
from .models import Business, Employee, Store, Subscription, SubscriptionInvoice, SubscriptionPlan, User
from .schemas import (BusinessOut, BusinessUpdate, ChangePlanIn, EmployeeIn, EmployeeOut, EmployeeUpdate, InvoiceOut,
                      PlanOut, PublicStoreOut, StoreIn, StoreOut, StoreUpdate, SubscriptionOut)

router = APIRouter(tags=["business"])
owner_only = require_roles("owner")

def _public_store(s: Store) -> PublicStoreOut:
    return PublicStoreOut(**StoreOut.model_validate(s).model_dump(), business_name=s.business.name,
                          business_category=s.business.category, business_description=s.business.description,
                          logo_url=s.business.logo_url)


# ---------- Public store directory ----------
@router.get("/stores", response_model=list[PublicStoreOut])
def list_public_stores(q: str | None = None, city: str | None = None, category: str | None = None,
                       db: Session = Depends(get_db)):
    stmt = (select(Store).join(Business).where(Business.status == "approved", Store.status == "active",
                                               Business.is_benchmark.is_(False)))
    if q and q.strip():
        term = q.strip()
        # A municipality name ("Naval", "Biliran") means "every store in that town". Matching the address
        # instead would also catch the province ("..., Naval, Biliran") and return the wrong towns.
        town = db.scalar(select(Store.city).where(func.lower(Store.city) == term.lower()).limit(1))
        if town:
            stmt = stmt.where(Store.city == town)
        else:
            like = f"%{term}%"
            stmt = stmt.where(or_(Store.name.ilike(like), Business.name.ilike(like), Business.description.ilike(like),
                                  Business.category.ilike(like), Store.city.ilike(like), Store.address.ilike(like)))
    if city:
        stmt = stmt.where(Store.city == city)
    if category:
        stmt = stmt.where(Business.category == category)
    return [_public_store(s) for s in db.scalars(stmt.order_by(Store.name)).all()]


@router.get("/stores/cities", response_model=list[str])
def list_cities(db: Session = Depends(get_db)):
    rows = db.scalars(select(Store.city).join(Business).where(Business.status == "approved",
                                                              Business.is_benchmark.is_(False)).distinct())
    return sorted(rows.all())


@router.get("/stores/{store_id}", response_model=PublicStoreOut)
def get_public_store(store_id: int, db: Session = Depends(get_db)):
    s = db.get(Store, store_id)
    if not s or s.business.status != "approved":
        raise HTTPException(404, "Store not found")
    return _public_store(s)


@router.get("/plans", response_model=list[PlanOut])
def list_plans(db: Session = Depends(get_db)):
    return db.scalars(select(SubscriptionPlan).where(SubscriptionPlan.is_active).order_by(SubscriptionPlan.sort_order)).all()


# ---------- Business owner ----------
@router.get("/business", response_model=BusinessOut)
def my_business(principal: Principal = Depends(require_roles("owner", "employee")), db: Session = Depends(get_db)):
    biz = db.get(Business, principal.business_id) if principal.business_id else None
    if not biz:
        raise HTTPException(404, "Business not found")
    return biz


@router.patch("/business", response_model=BusinessOut)
def update_business(body: BusinessUpdate, request: Request, principal: Principal = Depends(owner_only),
                    db: Session = Depends(get_db)):
    biz = get_owned_business(db, principal)
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(biz, k, v)
    for s in biz.stores:
        emit_store_upserted(db, s, biz)
    audit(db, SERVICE, "business.updated", principal, "business", biz.id, body.model_dump(exclude_none=True, mode="json"),
          client_ip(request))
    db.commit()
    return biz


@router.post("/business/logo", response_model=BusinessOut)
async def upload_logo(file: UploadFile = File(...), principal: Principal = Depends(owner_only), db: Session = Depends(get_db)):
    biz = get_owned_business(db, principal)
    biz.logo_url = await save_image(file, "logos")
    for s in biz.stores:
        emit_store_upserted(db, s, biz)
    db.commit()
    return biz


@router.get("/business/stores", response_model=list[StoreOut])
def my_stores(principal: Principal = Depends(require_roles("owner", "employee")), db: Session = Depends(get_db)):
    stmt = select(Store).where(Store.business_id == principal.business_id)
    if principal.role == "employee":
        stmt = stmt.where(Store.id.in_(principal.store_ids or [-1]))
    return db.scalars(stmt.order_by(Store.id)).all()


@router.post("/business/stores", response_model=StoreOut, status_code=201)
def create_store(body: StoreIn, request: Request, principal: Principal = Depends(owner_only), db: Session = Depends(get_db)):
    biz = get_owned_business(db, principal)
    plan = current_plan(db, biz.id)
    limit = plan.max_stores if plan else 1
    if len(biz.stores) >= limit:
        raise HTTPException(402, f"Your plan allows {limit} store(s). Upgrade to Business Pro for multi-store management.")
    store = Store(business_id=biz.id, **body.model_dump())
    db.add(store)
    db.flush()
    emit_store_upserted(db, store, biz)
    audit(db, SERVICE, "store.created", principal, "store", store.id, {"name": store.name}, client_ip(request))
    db.commit()
    return store


@router.patch("/business/stores/{store_id}", response_model=StoreOut)
def update_store(store_id: int, body: StoreUpdate, request: Request, principal: Principal = Depends(owner_only),
                 db: Session = Depends(get_db)):
    biz = get_owned_business(db, principal)
    store = db.get(Store, store_id)
    if not store or store.business_id != biz.id:
        raise HTTPException(404, "Store not found")
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(store, k, v)
    db.flush()
    emit_store_upserted(db, store, biz)
    audit(db, SERVICE, "store.updated", principal, "store", store.id, body.model_dump(exclude_none=True), client_ip(request))
    db.commit()
    return store


# ---------- Employees ----------
def _emp_out(e: Employee) -> EmployeeOut:
    return EmployeeOut(id=e.id, user_id=e.user_id, full_name=e.user.full_name, email=e.user.email, phone=e.user.phone,
                       store_id=e.store_id, store_name=e.store.name, position=e.position, is_active=e.is_active,
                       created_at=e.created_at)


@router.get("/business/employees", response_model=list[EmployeeOut])
def list_employees(principal: Principal = Depends(owner_only), db: Session = Depends(get_db)):
    biz = get_owned_business(db, principal)
    return [_emp_out(e) for e in db.scalars(select(Employee).where(Employee.business_id == biz.id).order_by(Employee.id))]


@router.post("/business/employees", response_model=EmployeeOut, status_code=201)
def create_employee(body: EmployeeIn, request: Request, principal: Principal = Depends(owner_only),
                    db: Session = Depends(get_db)):
    biz = get_owned_business(db, principal)
    plan = current_plan(db, biz.id)
    count = db.scalar(select(func.count()).select_from(Employee).where(Employee.business_id == biz.id, Employee.is_active))
    if not plan or plan.max_employees == 0:
        raise HTTPException(402, "Employee accounts require the Growth plan or higher.")
    if count >= plan.max_employees:
        raise HTTPException(402, f"Your plan allows up to {plan.max_employees} active employees.")
    store = db.get(Store, body.store_id)
    if not store or store.business_id != biz.id:
        raise HTTPException(422, "Store does not belong to your business")
    user = User(email=body.email.lower(), password_hash=hash_password(body.password), full_name=body.full_name,
                phone=body.phone, role="employee")
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "An account with this email already exists")
    emp = Employee(user_id=user.id, business_id=biz.id, store_id=store.id, position=body.position,
                   permissions={"inventory": True, "orders": True})
    db.add(emp)
    audit(db, SERVICE, "employee.created", principal, "employee", user.id, {"store_id": store.id}, client_ip(request))
    db.commit()
    db.refresh(emp)
    return _emp_out(emp)


@router.patch("/business/employees/{employee_id}", response_model=EmployeeOut)
def update_employee(employee_id: int, body: EmployeeUpdate, request: Request, principal: Principal = Depends(owner_only),
                    db: Session = Depends(get_db)):
    biz = get_owned_business(db, principal)
    emp = db.get(Employee, employee_id)
    if not emp or emp.business_id != biz.id:
        raise HTTPException(404, "Employee not found")
    if body.store_id is not None:
        store = db.get(Store, body.store_id)
        if not store or store.business_id != biz.id:
            raise HTTPException(422, "Store does not belong to your business")
        emp.store_id = store.id
    if body.position is not None:
        emp.position = body.position
    if body.is_active is not None:
        emp.is_active = body.is_active
        emp.user.status = "active" if body.is_active else "disabled"
    audit(db, SERVICE, "employee.updated", principal, "employee", emp.id, body.model_dump(exclude_none=True), client_ip(request))
    db.commit()
    db.refresh(emp)
    return _emp_out(emp)


@router.get("/employee/me")
def employee_me(principal: Principal = Depends(require_roles("employee")), db: Session = Depends(get_db)):
    emp = db.scalar(select(Employee).where(Employee.user_id == principal.user_id))
    if not emp:
        raise HTTPException(404, "Employee record not found")
    return {"employee": _emp_out(emp), "store": StoreOut.model_validate(emp.store),
            "business_name": emp.store.business.name}


# ---------- Subscription (simulated billing) ----------
def _sub_out(sub: Subscription) -> SubscriptionOut:
    return SubscriptionOut(id=sub.id, business_id=sub.business_id, business_name=sub.business.name, status=sub.status,
                           plan=PlanOut.model_validate(sub.plan), current_period_start=sub.current_period_start,
                           current_period_end=sub.current_period_end)


@router.get("/business/subscription")
def my_subscription(principal: Principal = Depends(owner_only), db: Session = Depends(get_db)):
    biz = get_owned_business(db, principal)
    sub = db.scalar(select(Subscription).where(Subscription.business_id == biz.id))
    invoices = db.scalars(select(SubscriptionInvoice).where(SubscriptionInvoice.business_id == biz.id)
                          .order_by(SubscriptionInvoice.issued_at.desc())).all()
    emp_count = db.scalar(select(func.count()).select_from(Employee).where(Employee.business_id == biz.id, Employee.is_active))
    return {"subscription": _sub_out(sub) if sub else None,
            "invoices": [InvoiceOut.model_validate(i) for i in invoices],
            "usage": {"stores": len(biz.stores), "employees": emp_count}}


@router.post("/business/subscription")
def change_plan(body: ChangePlanIn, request: Request, principal: Principal = Depends(owner_only),
                db: Session = Depends(get_db)):
    biz = get_owned_business(db, principal)
    plan = db.scalar(select(SubscriptionPlan).where(SubscriptionPlan.code == body.plan_code, SubscriptionPlan.is_active))
    if not plan:
        raise HTTPException(404, "Plan not found")
    if len(biz.stores) > plan.max_stores:
        raise HTTPException(409, f"You have {len(biz.stores)} stores; {plan.name} allows {plan.max_stores}. "
                                 "Deactivate stores before downgrading.")
    start_subscription(db, biz, plan, status="active")
    audit(db, SERVICE, "subscription.changed", principal, "business", biz.id, {"plan": plan.code}, client_ip(request))
    db.commit()
    return my_subscription(principal, db)

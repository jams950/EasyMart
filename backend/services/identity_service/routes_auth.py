from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from shared.config import settings
from shared.db import get_db
from shared.events import audit, emit
from shared.schemas import client_ip
from shared.security import (Principal, create_access_token, extract_token, get_principal, hash_password, revoke_token,
                             verify_password)

from .logic import SERVICE, build_principal, check_municipality, emit_store_upserted, start_subscription
from .models import Business, ContactMessage, Customer, CustomerAddress, Store, SubscriptionPlan, User
from .schemas import (AddressIn, AddressOut, AuthOut, BusinessRegisterIn, ContactIn, CustomerRegisterIn, LoginIn, MeOut, PasswordChange,
                      ProfileUpdate, UserOut)

router = APIRouter(tags=["auth"])


def _auth_response(db: Session, user: User, response: Response) -> AuthOut:
    principal, extra = build_principal(db, user)
    response.headers["Cache-Control"] = "no-store"
    token = create_access_token(principal)
    response.set_cookie(settings.cookie_name, token, httponly=True, samesite="strict", secure=settings.cookie_secure,
                        max_age=settings.jwt_expire_minutes * 60, path="/")
    return AuthOut(access_token=token, user=UserOut.model_validate(user), business_id=principal.business_id,
                   store_ids=principal.store_ids, plan=principal.plan, **extra)


@router.post("/auth/register/customer", response_model=AuthOut, status_code=201)
def register_customer(body: CustomerRegisterIn, request: Request, response: Response, db: Session = Depends(get_db)):
    user = User(email=body.email.lower(), password_hash=hash_password(body.password), full_name=body.full_name,
                phone=body.phone, role="customer")
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "An account with this email already exists")
    db.add(Customer(user_id=user.id, city=body.city))
    audit(db, SERVICE, "customer.registered", entity_type="user", entity_id=user.id, ip=client_ip(request))
    emit(db, "user.registered", {"user_id": user.id, "role": "customer", "name": user.full_name}, SERVICE)
    db.commit()
    return _auth_response(db, user, response)


@router.post("/auth/register/business", response_model=AuthOut, status_code=201)
def register_business(body: BusinessRegisterIn, request: Request, response: Response, db: Session = Depends(get_db)):
    plan = db.scalar(select(SubscriptionPlan).where(SubscriptionPlan.code == body.plan_code, SubscriptionPlan.is_active))
    if not plan:
        raise HTTPException(422, "Unknown subscription plan")
    town = check_municipality(db, body.city)
    user = User(email=body.email.lower(), password_hash=hash_password(body.password), full_name=body.owner_name,
                phone=body.contact_number, role="owner")
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "An account with this email already exists")
    biz = Business(owner_user_id=user.id, name=body.business_name, category=body.business_category,
                   description=body.description, email=body.email.lower(), contact_number=body.contact_number,
                   supporting_info=body.supporting_info, status="pending")
    db.add(biz)
    db.flush()
    store = Store(business_id=biz.id, name=body.business_name, address=body.store_address, city=town,
                  barangay=body.barangay.strip(), street=body.street.strip(), phone=body.contact_number,
                  opening_hours=body.opening_hours.strip(), review_status="pending")
    db.add(store)
    db.flush()
    start_subscription(db, biz, plan, status="trial")
    emit_store_upserted(db, store, biz)
    audit(db, SERVICE, "business.registered", entity_type="business", entity_id=biz.id, ip=client_ip(request),
          details={"name": biz.name, "plan": plan.code})
    emit(db, "business.registered", {"business_id": biz.id, "name": biz.name, "city": town,
                                     "category": biz.category}, SERVICE)
    db.commit()
    db.refresh(biz)
    return _auth_response(db, user, response)


@router.post("/auth/login", response_model=AuthOut)
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    hashed = user.password_hash if user else None
    # bcrypt is deliberately slow (~0.25 s). Return the DB connection to the pool while
    # hashing so a burst of logins cannot exhaust the pool and starve other requests.
    db.rollback()
    if not user or not verify_password(body.password, hashed):
        audit(db, SERVICE, "auth.login_failed", details={"email": body.email.lower()}, ip=client_ip(request))
        db.commit()
        raise HTTPException(401, "Incorrect email or password")
    if user.status != "active":
        raise HTTPException(403, f"This account is {user.status}. Contact StockSync support.")
    # Logging in over an existing session (switching accounts) ends that session first, so the
    # previous account's token can never be picked up again.
    revoke_token(extract_token(request))
    user.last_login_at = datetime.now(timezone.utc)
    audit(db, SERVICE, "auth.login", entity_type="user", entity_id=user.id, ip=client_ip(request),
          details={"role": user.role})
    db.commit()
    return _auth_response(db, user, response)


@router.post("/auth/refresh", response_model=AuthOut)
def refresh(response: Response, principal: Principal = Depends(get_principal), db: Session = Depends(get_db)):
    """Re-issue the token with fresh claims (e.g. after a plan change or new store)."""
    user = db.get(User, principal.user_id)
    if not user or user.status != "active":
        raise HTTPException(401, "Account not active")
    return _auth_response(db, user, response)


@router.post("/auth/logout", status_code=204)
def logout(request: Request, response: Response):
    """End the session on the server (deny-list the token) and delete the browser cookie."""
    revoke_token(extract_token(request))
    response.delete_cookie(settings.cookie_name, path="/", httponly=True, samesite="strict", secure=settings.cookie_secure)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Clear-Site-Data"] = '"cache"'


@router.get("/me", response_model=MeOut)
def me(response: Response, principal: Principal = Depends(get_principal), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    user = db.get(User, principal.user_id)
    if not user:
        raise HTTPException(404, "User not found")
    p, extra = build_principal(db, user)
    return MeOut(user=UserOut.model_validate(user), business_id=p.business_id, store_ids=p.store_ids, plan=p.plan, **extra)


@router.patch("/me", response_model=MeOut)
def update_me(body: ProfileUpdate, principal: Principal = Depends(get_principal), db: Session = Depends(get_db)):
    user = db.get(User, principal.user_id)
    if body.full_name is not None:
        user.full_name = body.full_name
    if body.phone is not None:
        user.phone = body.phone
    if user.role == "customer":
        cust = db.scalar(select(Customer).where(Customer.user_id == user.id))
        if cust:
            if body.default_address is not None:
                cust.default_address = body.default_address
            if body.city is not None:
                cust.city = body.city
    db.commit()
    return me(principal, db)


@router.post("/me/password", status_code=204)
def change_password(body: PasswordChange, request: Request, principal: Principal = Depends(get_principal),
                    db: Session = Depends(get_db)):
    user = db.get(User, principal.user_id)
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(400, "Current password is incorrect")
    user.password_hash = hash_password(body.new_password)
    audit(db, SERVICE, "auth.password_changed", principal, "user", user.id, ip=client_ip(request))
    db.commit()


@router.post("/contact", status_code=201)
def contact(body: ContactIn, db: Session = Depends(get_db)):
    db.add(ContactMessage(name=body.name, email=body.email, subject=body.subject, message=body.message,
                          created_at=datetime.now(timezone.utc)))
    emit(db, "contact.received", {"name": body.name, "subject": body.subject}, SERVICE)
    db.commit()
    return {"message": "Thanks! Our team will get back to you within 1-2 business days."}



# ---------------------------------------------------------------- profile photo & saved addresses
@router.post("/me/avatar", response_model=UserOut)
async def upload_avatar(file: UploadFile = File(...), principal: Principal = Depends(get_principal),
                        db: Session = Depends(get_db)):
    from shared.uploads import save_image
    user = db.get(User, principal.user_id)
    user.avatar_url = await save_image(file, "avatars")
    db.commit()
    return UserOut.model_validate(user)


@router.delete("/me/avatar", response_model=UserOut)
def remove_avatar(principal: Principal = Depends(get_principal), db: Session = Depends(get_db)):
    user = db.get(User, principal.user_id)
    user.avatar_url = None
    db.commit()
    return UserOut.model_validate(user)


def _customer(principal: Principal = Depends(get_principal)) -> Principal:
    if principal.role != "customer":
        raise HTTPException(403, "Only customers have saved addresses")
    return principal


def _own_address(db: Session, principal: Principal, address_id: int) -> CustomerAddress:
    a = db.get(CustomerAddress, address_id)
    if not a or a.user_id != principal.user_id:
        raise HTTPException(404, "Address not found")
    return a


def _make_default(db: Session, principal: Principal, a: CustomerAddress) -> None:
    for other in db.scalars(select(CustomerAddress).where(CustomerAddress.user_id == principal.user_id)).all():
        other.is_default = other.id == a.id
    # Keep the older single-address fields in step, so existing screens show the same address.
    cust = db.scalar(select(Customer).where(Customer.user_id == principal.user_id))
    if cust:
        cust.default_address = f"{a.street}, Brgy. {a.barangay}, {a.municipality}"
        cust.city = a.municipality


@router.get("/me/addresses", response_model=list[AddressOut])
def list_addresses(principal: Principal = Depends(_customer), db: Session = Depends(get_db)):
    return db.scalars(select(CustomerAddress).where(CustomerAddress.user_id == principal.user_id)
                      .order_by(CustomerAddress.is_default.desc(), CustomerAddress.id)).all()


@router.post("/me/addresses", response_model=AddressOut, status_code=201)
def add_address(body: AddressIn, principal: Principal = Depends(_customer), db: Session = Depends(get_db)):
    count = db.scalar(select(func.count()).select_from(CustomerAddress).where(CustomerAddress.user_id == principal.user_id))
    if count >= 10:
        raise HTTPException(422, "You can save up to 10 addresses")
    a = CustomerAddress(user_id=principal.user_id, **body.model_dump())
    db.add(a)
    db.flush()
    if body.is_default or count == 0:
        _make_default(db, principal, a)
    db.commit()
    db.refresh(a)
    return a


@router.put("/me/addresses/{address_id}", response_model=AddressOut)
def edit_address(address_id: int, body: AddressIn, principal: Principal = Depends(_customer), db: Session = Depends(get_db)):
    a = _own_address(db, principal, address_id)
    for k, v in body.model_dump().items():
        if k != "is_default":
            setattr(a, k, v)
    if body.is_default or a.is_default:
        _make_default(db, principal, a)
    db.commit()
    db.refresh(a)
    return a


@router.delete("/me/addresses/{address_id}", status_code=204)
def delete_address(address_id: int, principal: Principal = Depends(_customer), db: Session = Depends(get_db)):
    a = _own_address(db, principal, address_id)
    was_default = a.is_default
    db.delete(a)
    db.flush()
    if was_default:
        nxt = db.scalar(select(CustomerAddress).where(CustomerAddress.user_id == principal.user_id).order_by(CustomerAddress.id))
        if nxt:
            _make_default(db, principal, nxt)
    db.commit()

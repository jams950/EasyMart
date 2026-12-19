"""Biliran business directory and store map.

Public:  GET /directory, /directory/{id}, /directory/locations  (approved listings only)
Admin:   /admin/directory ... add, edit, place on the map, upload logo / storefront photo, approve or reject.

A listing describes a local business; it is not an EasyMart account and has no products or checkout.
Coordinates are accepted only inside Biliran and only as a pair, and are never filled in automatically.
"""
import json
import os
from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from shared.db import get_db
from shared.events import audit
from shared.schemas import client_ip
from shared.security import Principal, require_roles
from shared.uploads import save_image

from .logic import SERVICE
from .models import (DIRECTORY_CATEGORIES, DIRECTORY_OPERATING, DIRECTORY_REVIEW, DIRECTORY_VERIFICATION,
                     DirectoryListing, Store)

router = APIRouter(tags=["directory"])
admin_only = require_roles("admin")

_DATA = os.path.join(os.path.dirname(__file__), "data", "biliran_barangays.json")
with open(_DATA, encoding="utf-8") as f:
    LOCATIONS = json.load(f)
MUNICIPALITIES: dict[str, list[str]] = LOCATIONS["municipalities"]

CATEGORY_LABELS = {
    "mall": "Mall / Department Store", "supermarket": "Supermarket", "grocery": "Grocery / Sari-sari Store",
    "public_market": "Public Market", "pharmacy": "Pharmacy / Drugstore", "hardware": "Hardware",
    "construction": "Construction Supply", "general_merchandise": "General Merchandise", "other": "Other Local Business",
}


# ---------- schemas ----------

class ListingIn(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    also_known_as: str | None = Field(default=None, max_length=150)
    category: str
    municipality: str
    barangay: str | None = None
    address: str = Field(min_length=3, max_length=300)
    latitude: Decimal | None = None
    longitude: Decimal | None = None
    logo_source_url: str | None = Field(default=None, max_length=500)
    storefront_source_url: str | None = Field(default=None, max_length=500)
    verification_status: str = "unverified"
    image_verification_status: str = "not_found"
    operating_status: str = "unknown"
    linked_store_id: int | None = None
    remarks: str | None = Field(default=None, max_length=2000)

    @field_validator("name", "also_known_as", "address", "barangay", "remarks", "logo_source_url",
                     "storefront_source_url", mode="before")
    @classmethod
    def strip(cls, v):
        if isinstance(v, str):
            v = v.strip()
            return v or None
        return v


class ListingUpdate(ListingIn):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    category: str | None = None
    municipality: str | None = None
    address: str | None = Field(default=None, min_length=3, max_length=300)
    verification_status: str | None = None
    image_verification_status: str | None = None
    operating_status: str | None = None


class ReviewListingIn(BaseModel):
    action: str = Field(pattern="^(approve|reject|reopen)$")
    note: str | None = Field(default=None, max_length=500)


def listing_out(x: DirectoryListing, admin: bool = False) -> dict:
    d = {
        "id": x.id, "name": x.name, "also_known_as": x.also_known_as, "category": x.category,
        "category_label": CATEGORY_LABELS.get(x.category, x.category), "municipality": x.municipality,
        "barangay": x.barangay, "address": x.address,
        "latitude": float(x.latitude) if x.latitude is not None else None,
        "longitude": float(x.longitude) if x.longitude is not None else None,
        "logo_url": x.logo_url, "storefront_url": x.storefront_url,
        "logo_source_url": x.logo_source_url, "storefront_source_url": x.storefront_source_url,
        "verification_status": x.verification_status, "image_verification_status": x.image_verification_status,
        "operating_status": x.operating_status, "source": x.source, "source_ref": x.source_ref,
        "linked_store": ({"id": x.linked_store.id, "name": x.linked_store.name} if x.linked_store else None),
        "updated_at": x.updated_at,
    }
    if admin:
        d.update({"review_status": x.review_status, "remarks": x.remarks, "linked_store_id": x.linked_store_id,
                  "reviewed_at": x.reviewed_at, "created_at": x.created_at})
    return d


# ---------- validation ----------

def _check(db: Session, data: dict, current: DirectoryListing | None = None) -> None:
    def val(k):
        return data[k] if k in data else (getattr(current, k) if current else None)

    if val("category") not in DIRECTORY_CATEGORIES:
        raise HTTPException(422, "Unknown business category")
    m = val("municipality")
    if m not in MUNICIPALITIES:
        raise HTTPException(422, "Municipality must be one of the 8 municipalities of Biliran")
    b = val("barangay")
    if b and b not in MUNICIPALITIES[m]:
        raise HTTPException(422, f"{b} is not a barangay of {m}")
    for k, allowed in (("verification_status", DIRECTORY_VERIFICATION),
                       ("image_verification_status", DIRECTORY_VERIFICATION),
                       ("operating_status", DIRECTORY_OPERATING)):
        if val(k) not in allowed:
            raise HTTPException(422, f"Invalid {k.replace('_', ' ')}")
    lat, lng = val("latitude"), val("longitude")
    if (lat is None) != (lng is None):
        raise HTTPException(422, "Give both latitude and longitude, or neither")
    if lat is not None and not (Decimal("11.3") <= Decimal(lat) <= Decimal("11.9")
                                and Decimal("124.2") <= Decimal(lng) <= Decimal("124.7")):
        raise HTTPException(422, "That location is outside Biliran Province")
    sid = val("linked_store_id")
    if sid is not None and not db.get(Store, sid):
        raise HTTPException(422, "Linked store not found")


def _get(db: Session, listing_id: int) -> DirectoryListing:
    x = db.get(DirectoryListing, listing_id)
    if not x:
        raise HTTPException(404, "Business not found")
    return x


def _commit(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A business with this name is already listed in this municipality")


# ---------- public ----------

@router.get("/directory/locations")
def locations():
    return {"province": "Biliran", "municipalities": MUNICIPALITIES, "categories": CATEGORY_LABELS,
            "source": LOCATIONS.get("source")}


@router.get("/directory")
def public_directory(municipality: str | None = None, category: str | None = None,
                     q: str | None = Query(default=None, max_length=100), db: Session = Depends(get_db)):
    """Approved listings only. `category` may be a comma-separated list."""
    stmt = select(DirectoryListing).where(DirectoryListing.review_status == "approved",
                                          DirectoryListing.operating_status != "permanently_closed")
    if municipality and municipality != "all":
        stmt = stmt.where(DirectoryListing.municipality == municipality)
    if category:
        cats = [c for c in category.split(",") if c in DIRECTORY_CATEGORIES]
        stmt = stmt.where(DirectoryListing.category.in_(cats or ["-"]))
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(DirectoryListing.name.ilike(like), DirectoryListing.also_known_as.ilike(like),
                              DirectoryListing.address.ilike(like), DirectoryListing.barangay.ilike(like)))
    rows = db.scalars(stmt.order_by(DirectoryListing.municipality, DirectoryListing.name)).all()
    return {"items": [listing_out(x) for x in rows],
            "attribution": "Locations marked OpenStreetMap: © OpenStreetMap contributors (ODbL)."}


@router.get("/directory/{listing_id}")
def public_listing(listing_id: int, db: Session = Depends(get_db)):
    x = _get(db, listing_id)
    if x.review_status != "approved":
        raise HTTPException(404, "Business not found")
    return listing_out(x)


# ---------- admin ----------

@router.get("/admin/directory")
def admin_directory(review_status: str | None = None, verification_status: str | None = None,
                    municipality: str | None = None, category: str | None = None, has_location: bool | None = None,
                    q: str | None = Query(default=None, max_length=100),
                    _: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    stmt = select(DirectoryListing)
    if review_status in DIRECTORY_REVIEW:
        stmt = stmt.where(DirectoryListing.review_status == review_status)
    if verification_status in DIRECTORY_VERIFICATION:
        stmt = stmt.where(DirectoryListing.verification_status == verification_status)
    if municipality in MUNICIPALITIES:
        stmt = stmt.where(DirectoryListing.municipality == municipality)
    if category in DIRECTORY_CATEGORIES:
        stmt = stmt.where(DirectoryListing.category == category)
    if has_location is not None:
        stmt = stmt.where(DirectoryListing.latitude.is_not(None) if has_location else DirectoryListing.latitude.is_(None))
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(DirectoryListing.name.ilike(like), DirectoryListing.also_known_as.ilike(like),
                              DirectoryListing.address.ilike(like)))
    rows = db.scalars(stmt.order_by(DirectoryListing.municipality, DirectoryListing.name)).all()
    counts = dict(db.execute(select(DirectoryListing.review_status, func.count())
                             .group_by(DirectoryListing.review_status)).all())
    return {"items": [listing_out(x, admin=True) for x in rows], "review_counts": counts,
            "without_location": db.scalar(select(func.count()).where(DirectoryListing.latitude.is_(None)))}


@router.post("/admin/directory", status_code=201)
def create_listing(body: ListingIn, request: Request, principal: Principal = Depends(admin_only),
                   db: Session = Depends(get_db)):
    data = body.model_dump()
    _check(db, data)
    x = DirectoryListing(**data, source="admin", review_status="pending")
    db.add(x)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A business with this name is already listed in this municipality")
    audit(db, SERVICE, "directory.created", principal, "directory_listing", x.id, {"name": x.name}, client_ip(request))
    _commit(db)
    db.refresh(x)
    return listing_out(x, admin=True)


@router.patch("/admin/directory/{listing_id}")
def update_listing(listing_id: int, body: ListingUpdate, request: Request, principal: Principal = Depends(admin_only),
                   db: Session = Depends(get_db)):
    x = _get(db, listing_id)
    data = body.model_dump(exclude_unset=True)
    for k in ("name", "category", "municipality", "address", "verification_status", "image_verification_status",
              "operating_status"):
        if k in data and data[k] is None:
            data.pop(k)  # required fields cannot be cleared
    _check(db, data, x)
    changes = {}
    for k, v in data.items():
        old = getattr(x, k)
        if (float(old) if isinstance(old, Decimal) else old) != (float(v) if isinstance(v, Decimal) else v):
            changes[k] = {"from": str(old) if old is not None else None, "to": str(v) if v is not None else None}
            setattr(x, k, v)
    if changes:
        audit(db, SERVICE, "directory.updated", principal, "directory_listing", x.id, changes, client_ip(request))
    _commit(db)
    db.refresh(x)
    return listing_out(x, admin=True)


@router.post("/admin/directory/{listing_id}/review")
def review_listing(listing_id: int, body: ReviewListingIn, request: Request, principal: Principal = Depends(admin_only),
                   db: Session = Depends(get_db)):
    x = _get(db, listing_id)
    new = {"approve": "approved", "reject": "rejected", "reopen": "pending"}[body.action]
    if new == "approved" and x.verification_status == "not_found":
        raise HTTPException(409, "A business marked Not found cannot be approved")
    old = x.review_status
    x.review_status = new
    x.reviewed_by, x.reviewed_at = principal.user_id, datetime.now(timezone.utc)
    if body.note:
        x.remarks = (x.remarks + "\n" if x.remarks else "") + f"Review ({new}): {body.note}"
    audit(db, SERVICE, f"directory.{body.action}", principal, "directory_listing", x.id,
          {"from": old, "to": new, "note": body.note}, client_ip(request))
    db.commit()
    db.refresh(x)
    return listing_out(x, admin=True)


async def _upload(listing_id: int, kind: str, file: UploadFile, request: Request, principal: Principal,
                  db: Session) -> dict:
    x = _get(db, listing_id)
    url = await save_image(file, "directory")
    setattr(x, f"{kind}_url", url)
    audit(db, SERVICE, f"directory.{kind}_uploaded", principal, "directory_listing", x.id, {"url": url},
          client_ip(request))
    db.commit()
    db.refresh(x)
    return listing_out(x, admin=True)


@router.post("/admin/directory/{listing_id}/logo")
async def upload_listing_logo(listing_id: int, request: Request, file: UploadFile = File(...),
                              principal: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    return await _upload(listing_id, "logo", file, request, principal, db)


@router.post("/admin/directory/{listing_id}/storefront")
async def upload_listing_storefront(listing_id: int, request: Request, file: UploadFile = File(...),
                                    principal: Principal = Depends(admin_only), db: Session = Depends(get_db)):
    return await _upload(listing_id, "storefront", file, request, principal, db)


@router.delete("/admin/directory/{listing_id}/{kind}")
def remove_listing_image(listing_id: int, kind: str, request: Request, principal: Principal = Depends(admin_only),
                         db: Session = Depends(get_db)):
    if kind not in ("logo", "storefront"):
        raise HTTPException(404, "Not found")
    x = _get(db, listing_id)
    setattr(x, f"{kind}_url", None)
    audit(db, SERVICE, f"directory.{kind}_removed", principal, "directory_listing", x.id, None, client_ip(request))
    db.commit()
    db.refresh(x)
    return listing_out(x, admin=True)

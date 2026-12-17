import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from sqlalchemy import and_, delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from shared.config import settings
from shared.db import get_db
from shared.events import audit, emit
from shared.http import call_service, ServiceUnavailable
from shared.platform_models import BenchmarkRun, PlatformSetting
from shared.schemas import client_ip
from shared.uploads import save_image, save_video
from shared.security import Principal, get_optional_principal, require_internal, require_roles

from . import search_engine as se
from .benchmark import run_search_benchmark
from .importer import parse_csv, validate_rows
from .models import (Category, PhotoReport, Product, ProductImage, PromoBanner, StoreDirectory, StoreFollow, StoreProduct,
                     WishlistItem)
from .schemas import (BannerIn, BannerUpdate, BenchmarkIn, CategoryIn, CategoryOut, CategoryUpdate, ListingCreate, ListingOut,
                      ListingReviewIn, ListingUpdate, LookupIn, PhotoReportAction, PhotoReportIn)

SERVICE = "catalog"
router = APIRouter(tags=["catalog"])
internal = APIRouter(prefix="/internal", tags=["internal"], dependencies=[Depends(require_internal)])
staff = require_roles("owner", "employee", "admin")
owner_or_admin = require_roles("owner", "admin")
customer = require_roles("customer")
admin = require_roles("admin")
MAX_GALLERY = 8


# ------------------------------------------------------------------ public visibility
def public_store_cond() -> tuple:
    """A store is public only if its business is approved, it is a real business (not a benchmark or an
    invented demo record), it is open, and an admin has verified its details."""
    return (StoreDirectory.business_status == "approved", StoreDirectory.store_status == "active",
            StoreDirectory.is_benchmark.is_(False), StoreDirectory.is_demo.is_(False),
            StoreDirectory.review_status == "approved")


def is_public_store(s: StoreDirectory | None) -> bool:
    return bool(s and s.business_status == "approved" and s.store_status == "active" and not s.is_benchmark
                and not s.is_demo and s.review_status == "approved")


# A listing is shown only when the seller has it on sale and (with verification on) an admin approved it.
LISTED = (StoreProduct.status == "active", StoreProduct.review_status == "approved")


def approval_required(db: Session) -> bool:
    row = db.get(PlatformSetting, "verification")
    return bool((row.value if row else {}).get("require_product_approval", True))


def photo_source(url: str | None) -> str:
    """seller: the store's own upload · library: a bundled reference photo, not the seller's own · none"""
    if not url:
        return "none"
    return "seller" if url.startswith("/uploads/") else "library"


def slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def normalized_key(name: str, brand: str | None, unit: str | None, barcode: str | None) -> str:
    if barcode:
        return f"bc:{barcode}"
    norm = lambda x: " ".join(se.tokenize(x or ""))  # noqa: E731
    return f"nk:{norm(brand)}|{norm(name)}|{norm(unit)}"[:320]


def listing_out(sp: StoreProduct) -> ListingOut:
    qty = sp.available_quantity
    return ListingOut(
        listing_id=sp.id, product_id=sp.product_id, store_id=sp.store_id, business_id=sp.business_id,
        name=sp.product.name, brand=sp.product.brand, unit=sp.product.unit, barcode=sp.product.barcode,
        category_id=sp.product.category_id, category=sp.product.category.name, description=sp.description,
        price=float(sp.price), sku=sp.sku, image_url=sp.image_url, status=sp.status, store_name=sp.store.name,
        city=sp.store.city, address=sp.store.address, available_quantity=qty, low_stock_threshold=sp.low_stock_threshold,
        stock_status="unavailable" if sp.status == "unavailable" else (
            "out_of_stock" if qty <= 0 else ("low_stock" if qty <= sp.low_stock_threshold else "in_stock")),
        variant=sp.product.variant, review_status=sp.review_status, review_note=sp.review_note,
        reviewed_at=sp.reviewed_at, photo_source=photo_source(sp.image_url),
        store_photo_url=sp.store.photo_url, barangay=sp.store.barangay,
        inventory_updated_at=sp.inventory_updated_at, updated_at=sp.updated_at, created_at=sp.created_at,
        **se.commerce_fields({"price": sp.price, "compare_at_price": sp.compare_at_price, "sold_count": sp.sold_count,
                              "rating_avg": sp.rating_avg, "rating_count": sp.rating_count, "video_url": sp.video_url}),
        images=[{"id": i.id, "url": i.url} for i in sp.images])


def store_for_staff(db: Session, principal: Principal, store_id: int, write: bool = False) -> StoreDirectory:
    store = db.get(StoreDirectory, store_id)
    if not store:
        raise HTTPException(404, "Store not found (it may still be syncing; try again in a moment)")
    if not principal.can_access_store(store.store_id, store.business_id):
        raise HTTPException(403, "You cannot access this store")
    if write and principal.role == "employee":
        raise HTTPException(403, "Only the business owner can change product listings")
    return store


# ------------------------------------------------------------------ public: categories & search
@router.get("/categories", response_model=list[CategoryOut])
def categories(db: Session = Depends(get_db)):
    return db.scalars(select(Category).order_by(Category.name)).all()


@router.get("/categories/summary")
def categories_summary(db: Session = Depends(get_db)):
    rows = db.execute(
        select(Category.id, Category.name, Category.slug, Category.icon, Category.description, func.count(StoreProduct.id))
        .select_from(Category).outerjoin(Product, Product.category_id == Category.id)
        .outerjoin(StoreProduct, and_(StoreProduct.product_id == Product.id, *LISTED))
        .outerjoin(StoreDirectory, StoreDirectory.store_id == StoreProduct.store_id)
        .where((StoreDirectory.store_id.is_(None)) | and_(*public_store_cond()))
        .group_by(Category.id).order_by(Category.name)).all()
    return [{"id": i, "name": n, "slug": s, "icon": ic, "description": d, "listing_count": c} for i, n, s, ic, d, c in rows]


@router.post("/categories", response_model=CategoryOut, status_code=201)
def create_category(body: CategoryIn, request: Request, principal: Principal = Depends(owner_or_admin),
                    db: Session = Depends(get_db)):
    cat = Category(name=body.name.strip(), slug=slugify(body.name), icon=body.icon, description=body.description)
    db.add(cat)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Category already exists")
    audit(db, SERVICE, "category.created", principal, "category", cat.id, {"name": cat.name}, client_ip(request))
    db.commit()
    return cat


@router.get("/search")
def search(
    q: str = Query("", max_length=100),
    category_id: int | None = None,
    store_id: int | None = None,
    city: str | None = None,
    min_price: float | None = Query(None, ge=0),
    max_price: float | None = Query(None, ge=0),
    in_stock: bool = False,
    on_sale: bool = False,
    has_video: bool = False,
    sort: str = Query("relevance",
                      pattern="^(relevance|price_asc|price_desc|newest|availability|best_selling|top_rated|discount)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(24, ge=1, le=100),
    mode: str = Query("auto", pattern="^(auto|sequential|parallel)$"),
    workers: int | None = Query(None, ge=1, le=16),
    db: Session = Depends(get_db),
):
    """Multi-store product discovery. Each participating store is searched as an
    independent task; in parallel mode the tasks run in separate worker processes."""
    stmt = select(StoreDirectory.store_id).where(*public_store_cond())
    if store_id:
        stmt = stmt.where(StoreDirectory.store_id == store_id)
    if city:
        stmt = stmt.where(StoreDirectory.city == city)
    store_ids = list(db.scalars(stmt.order_by(StoreDirectory.store_id)).all())
    criteria = se.SearchCriteria(q=q.strip(), category_id=category_id, min_price=min_price, max_price=max_price,
                                 in_stock_only=in_stock, on_sale=on_sale, has_video=has_video)
    n_workers = min(workers or settings.search_default_workers, settings.search_max_workers)
    use_parallel = mode == "parallel" or (mode == "auto" and len(store_ids) >= settings.search_parallel_threshold)
    run = se.run_parallel(store_ids, criteria, n_workers) if use_parallel and store_ids else se.run_sequential(store_ids, criteria)
    hits = se.sort_hits(run.hits, sort)

    # group offers of the same standardized product (for price comparison badges)
    offers: dict[int, list[float]] = {}
    for h in hits:
        offers.setdefault(h["product_id"], []).append(h["price"])
    for h in hits:
        prices = offers[h["product_id"]]
        h["offer_count"] = len(prices)
        h["lowest_price"] = min(prices)
    start = (page - 1) * page_size
    return {"items": hits[start:start + page_size], "total": len(hits), "page": page, "page_size": page_size,
            "search": run.meta()}


@router.get("/listings/{listing_id}")
def listing_detail(listing_id: int, db: Session = Depends(get_db),
                   principal: Principal | None = Depends(get_optional_principal)):
    sp = db.get(StoreProduct, listing_id)
    visible = (sp and sp.status in ("active", "unavailable") and sp.review_status == "approved"
               and is_public_store(sp.store))
    if sp and not visible and principal and principal.can_access_store(sp.store_id, sp.business_id):
        visible = True
    if not visible:
        raise HTTPException(404, "Product not found")
    others = db.scalars(
        select(StoreProduct).join(StoreDirectory).where(
            StoreProduct.product_id == sp.product_id, StoreProduct.id != sp.id, *LISTED,
            *public_store_cond()).order_by(StoreProduct.price)).all()
    related = db.scalars(
        _public_listings().where(Product.category_id == sp.product.category_id, StoreProduct.id != sp.id,
                                 StoreProduct.product_id != sp.product_id, StoreProduct.available_quantity > 0)
        .order_by(StoreProduct.sold_count.desc(), StoreProduct.id).limit(12)).all()
    return {"listing": listing_out(sp), "other_offers": [listing_out(o) for o in others],
            "related": [listing_out(o) for o in related],
            "availability_note": "Stock shown is a recent snapshot. Items are only guaranteed once your order "
                                 "reserves them at checkout."}


@router.get("/stores/product-counts")
def store_product_counts(db: Session = Depends(get_db)):
    """Active listings per store, and how many of them are in stock: for store search results."""
    rows = db.execute(select(StoreProduct.store_id, func.count(),
                             func.count().filter(StoreProduct.available_quantity > 0))
                      .where(*LISTED).group_by(StoreProduct.store_id)).all()
    return {str(sid): {"products": total, "in_stock": in_stock} for sid, total, in_stock in rows}


@router.get("/stores/{store_id}/listings", response_model=list[ListingOut])
def store_listings(store_id: int, category_id: int | None = None, db: Session = Depends(get_db)):
    if not is_public_store(db.get(StoreDirectory, store_id)):
        raise HTTPException(404, "Store not found")
    # Temporarily unavailable items stay on the store page (labelled) so shoppers know the store carries them.
    stmt = select(StoreProduct).join(Product).where(StoreProduct.store_id == store_id, StoreProduct.review_status == "approved",
                                                    StoreProduct.status.in_(("active", "unavailable")))
    if category_id:
        stmt = stmt.where(Product.category_id == category_id)
    return [listing_out(sp) for sp in db.scalars(stmt.order_by(Product.name)).all()]


@router.get("/featured")
def featured(db: Session = Depends(get_db)):
    stores = db.scalars(select(StoreDirectory).where(*public_store_cond())
                        .order_by(StoreDirectory.store_id).limit(6)).all()
    counts = dict(db.execute(select(StoreProduct.store_id, func.count()).where(*LISTED)
                             .group_by(StoreProduct.store_id)).all())
    return [{"store_id": s.store_id, "name": s.name, "business_name": s.business_name, "category": s.business_category,
             "city": s.city, "address": s.address, "logo_url": s.logo_url, "photo_url": s.photo_url,
             "barangay": s.barangay, "listing_count": counts.get(s.store_id, 0),
             "offers_delivery": s.offers_delivery, "offers_pickup": s.offers_pickup} for s in stores]


# ------------------------------------------------------------------ staff: listing management
@router.get("/manage/listings", response_model=list[ListingOut])
def manage_listings(store_id: int, status: str | None = Query(None, pattern="^(active|archived|unavailable)$"),
                    review: str | None = Query(None, pattern="^(pending|approved|rejected|changes_requested|attention)$"),
                    q: str | None = None, principal: Principal = Depends(staff), db: Session = Depends(get_db)):
    store_for_staff(db, principal, store_id)
    stmt = select(StoreProduct).join(Product).where(StoreProduct.store_id == store_id)
    if status:
        stmt = stmt.where(StoreProduct.status == status)
    if review == "attention":
        stmt = stmt.where(StoreProduct.review_status.in_(("rejected", "changes_requested")))
    elif review:
        stmt = stmt.where(StoreProduct.review_status == review)
    if q:
        stmt = stmt.where(Product.name.ilike(f"%{q}%") | StoreProduct.sku.ilike(f"%{q}%"))
    return [listing_out(sp) for sp in db.scalars(stmt.order_by(Product.name)).all()]


def get_or_create_product(db: Session, body) -> Product:
    variant = (getattr(body, "variant", None) or "").strip() or None
    # The variant is part of the product's identity (Pancit Canton Original vs Chilimansi are different products).
    key = normalized_key(f"{body.name} {variant}" if variant else body.name, body.brand, body.unit, body.barcode)
    product = db.scalar(select(Product).where(Product.normalized_key == key))
    if product:
        return product
    # Fall back to matching on brand + name + unit, so a listing without a barcode still
    # attaches to the same standardized product other stores sell (enables price comparison).
    same = db.scalar(select(Product).where(
        func.lower(Product.name) == body.name.strip().lower(),
        func.lower(func.coalesce(Product.brand, "")) == (body.brand or "").strip().lower(),
        func.lower(func.coalesce(Product.unit, "")) == (body.unit or "").strip().lower(),
        func.lower(func.coalesce(Product.variant, "")) == (variant or "").lower(),
    ).order_by(Product.id).limit(1))
    if same and (not body.barcode or not same.barcode or same.barcode == body.barcode):
        return same
    if not db.get(Category, body.category_id):
        raise HTTPException(422, "Unknown category")
    product = Product(name=body.name.strip(), brand=body.brand, unit=body.unit, variant=variant, barcode=body.barcode,
                      category_id=body.category_id, normalized_key=key)
    db.add(product)
    db.flush()
    return product


def init_inventory(sp: StoreProduct, name: str, initial: int, actor: int | None) -> None:
    status_code, body = call_service("POST", settings.inventory_url, "/api/inventory/internal/inventory", json={
        "store_product_id": sp.id, "store_id": sp.store_id, "business_id": sp.business_id, "product_name": name,
        "sku": sp.sku, "initial_quantity": initial, "low_stock_threshold": sp.low_stock_threshold, "actor_user_id": actor})
    if status_code >= 400:
        raise HTTPException(502, f"Inventory service rejected initialization: {body}")


@router.post("/manage/listings", response_model=ListingOut, status_code=201)
def create_listing(body: ListingCreate, request: Request, principal: Principal = Depends(owner_or_admin),
                   db: Session = Depends(get_db)):
    store = store_for_staff(db, principal, body.store_id, write=True)
    product = get_or_create_product(db, body.product)
    sp = StoreProduct(store_id=store.store_id, business_id=store.business_id, product_id=product.id, sku=body.sku,
                      price=body.price, description=body.description, low_stock_threshold=body.low_stock_threshold,
                      compare_at_price=body.compare_at_price if body.compare_at_price and body.compare_at_price > body.price else None,
                      available_quantity=body.initial_stock, inventory_updated_at=datetime.now(timezone.utc))
    needs_review = principal.role != "admin" and approval_required(db)
    if needs_review:
        sp.review_status, sp.submitted_at = "pending", datetime.now(timezone.utc)
    db.add(sp)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "This store already lists this product or uses this SKU")
    # Synchronous REST call: the Inventory Service owns stock, so it must create the record.
    try:
        init_inventory(sp, product.name, body.initial_stock, principal.user_id)
    except ServiceUnavailable:
        db.rollback()
        raise HTTPException(503, "Inventory service unavailable; the product was not created. Please retry.")
    audit(db, SERVICE, "listing.created", principal, "store_product", sp.id, {"sku": sp.sku, "price": str(sp.price)},
          client_ip(request))
    if needs_review:
        _emit_submitted(db, sp, "new product")
    db.commit()
    db.refresh(sp)
    return listing_out(sp)


def _emit_submitted(db: Session, sp: StoreProduct, reason: str) -> None:
    emit(db, "listing.submitted", {"listing_id": sp.id, "store_id": sp.store_id, "business_id": sp.business_id,
                                   "store_name": sp.store.name, "name": sp.product.name, "reason": reason}, SERVICE)


def resubmit(db: Session, sp: StoreProduct, principal: Principal, reason: str) -> None:
    """A changed product name, brand, variant, size or photo has to be checked again before it is public."""
    if principal.role == "admin" or not approval_required(db):
        return
    if sp.review_status != "pending":
        sp.review_status, sp.submitted_at = "pending", datetime.now(timezone.utc)
        _emit_submitted(db, sp, reason)


def owned_listing(db: Session, principal: Principal, listing_id: int, write: bool = True) -> StoreProduct:
    sp = db.get(StoreProduct, listing_id)
    if not sp:
        raise HTTPException(404, "Listing not found")
    store_for_staff(db, principal, sp.store_id, write=write)
    return sp


@router.get("/manage/listings/{listing_id}", response_model=ListingOut)
def manage_get(listing_id: int, principal: Principal = Depends(staff), db: Session = Depends(get_db)):
    return listing_out(owned_listing(db, principal, listing_id, write=False))


@router.patch("/manage/listings/{listing_id}", response_model=ListingOut)
def update_listing(listing_id: int, body: ListingUpdate, request: Request, principal: Principal = Depends(owner_or_admin),
                   db: Session = Depends(get_db)):
    sp = owned_listing(db, principal, listing_id)
    data = body.model_dump(exclude_none=True)
    old_price = sp.price
    for k in ("price", "description", "sku", "low_stock_threshold"):
        if k in data:
            setattr(sp, k, data[k])
    if "compare_at_price" in data:
        was = data["compare_at_price"]
        if was and was <= sp.price:
            raise HTTPException(422, "The original price must be higher than the selling price")
        sp.compare_at_price = was or None
    if "video_url" in data:
        url = data["video_url"].strip()
        if url and not (url.startswith("https://") or url.startswith("/uploads/")):
            raise HTTPException(422, "Video link must start with https://")
        sp.video_url = url or None
    identity_changed = any(k in data and data[k] != getattr(sp.product, k) for k in ("name", "brand", "unit", "variant",
                                                                                     "category_id"))
    if any(k in data for k in ("name", "brand", "unit", "variant", "category_id")):
        # Standardized product shared across stores: re-link this listing to the matching
        # (or a new) standardized record instead of editing other stores' data.
        from .schemas import ProductIn
        p = sp.product
        new = ProductIn(name=data.get("name", p.name), brand=data.get("brand", p.brand), unit=data.get("unit", p.unit),
                        variant=data.get("variant", p.variant),
                        barcode=p.barcode if "name" not in data and "brand" not in data else None,
                        category_id=data.get("category_id", p.category_id))
        sp.product_id = get_or_create_product(db, new).id
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "SKU or product already used in this store")
    if "price" in data and data["price"] != old_price:
        # Live price update: relayed through the outbox -> RabbitMQ -> analytics worker
        # -> Redis pub/sub -> every open browser (WebSocket).
        emit(db, "listing.price_changed", {
            "listing_id": sp.id, "product_id": sp.product_id, "store_id": sp.store_id,
            "store_name": sp.store.name, "name": sp.product.name, "old_price": str(old_price),
            "new_price": str(sp.price), "changed_at": datetime.now(timezone.utc).isoformat()}, SERVICE)
    if identity_changed:
        db.refresh(sp)
        resubmit(db, sp, principal, "product details changed")
    audit(db, SERVICE, "listing.updated", principal, "store_product", sp.id, body.model_dump(exclude_none=True, mode="json"),
          client_ip(request))
    db.commit()
    db.refresh(sp)
    return listing_out(sp)


@router.post("/manage/listings/{listing_id}/archive", response_model=ListingOut)
def archive_listing(listing_id: int, request: Request, restore: bool = False,
                    principal: Principal = Depends(owner_or_admin), db: Session = Depends(get_db)):
    sp = owned_listing(db, principal, listing_id)
    sp.status = "active" if restore else "archived"
    audit(db, SERVICE, "listing.restored" if restore else "listing.archived", principal, "store_product", sp.id,
          ip=client_ip(request))
    db.commit()
    db.refresh(sp)
    return listing_out(sp)


@router.post("/manage/listings/{listing_id}/availability", response_model=ListingOut)
def set_availability(listing_id: int, request: Request, available: bool = Query(...),
                     principal: Principal = Depends(owner_or_admin), db: Session = Depends(get_db)):
    """Temporarily unavailable: still shown on the store page (labelled) but cannot be ordered."""
    sp = owned_listing(db, principal, listing_id)
    if sp.status == "archived":
        raise HTTPException(409, "Restore the product from the archive first")
    sp.status = "active" if available else "unavailable"
    audit(db, SERVICE, "listing.available" if available else "listing.unavailable", principal, "store_product", sp.id,
          ip=client_ip(request))
    db.commit()
    db.refresh(sp)
    return listing_out(sp)


@router.post("/manage/listings/{listing_id}/submit", response_model=ListingOut)
def submit_for_review(listing_id: int, principal: Principal = Depends(owner_or_admin), db: Session = Depends(get_db)):
    """Send a rejected listing back to the admin after correcting it."""
    sp = owned_listing(db, principal, listing_id)
    if sp.review_status not in ("rejected", "changes_requested"):
        raise HTTPException(409, "This product is not waiting for corrections")
    sp.review_status, sp.submitted_at = "pending", datetime.now(timezone.utc)
    _emit_submitted(db, sp, "corrected by seller")
    db.commit()
    db.refresh(sp)
    return listing_out(sp)


@router.post("/manage/listings/{listing_id}/image", response_model=ListingOut)
async def upload_listing_image(listing_id: int, file: UploadFile = File(...), principal: Principal = Depends(owner_or_admin),
                               db: Session = Depends(get_db)):
    sp = owned_listing(db, principal, listing_id)
    sp.image_url = await save_image(file, "products")
    resubmit(db, sp, principal, "new product photo")
    db.commit()
    db.refresh(sp)
    return listing_out(sp)


@router.post("/manage/import")
async def import_products(request: Request, store_id: int = Form(...), file: UploadFile = File(...),
                          dry_run: bool = Form(False), principal: Principal = Depends(owner_or_admin),
                          db: Session = Depends(get_db)):
    """CSV columns: name, category, sku, price, stock, [brand, unit, barcode, description]."""
    store = store_for_staff(db, principal, store_id, write=True)
    content = await file.read()
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(413, "CSV must be 5 MB or smaller")
    try:
        rows = parse_csv(content)
    except UnicodeDecodeError:
        raise HTTPException(422, "File must be UTF-8 CSV")
    if not rows:
        raise HTTPException(422, "CSV is empty or missing a header row")
    if len(rows) > 5000:
        raise HTTPException(422, "Maximum 5,000 rows per import")
    cats = {c.name.lower(): c.id for c in db.scalars(select(Category)).all()}
    cats.update({c.slug: c.id for c in db.scalars(select(Category)).all()})
    results, meta = validate_rows(rows, cats, workers=4)
    existing = set(db.scalars(select(StoreProduct.sku).where(StoreProduct.store_id == store_id)).all())
    for r in results:
        if r["ok"] and r["data"]["sku"] in existing:
            r["ok"] = False
            r["errors"].append("sku already exists in this store")
    created = 0
    if not dry_run:
        from .schemas import ProductIn
        for r in results:
            if not r["ok"]:
                continue
            d = r["data"]
            product = get_or_create_product(db, ProductIn(name=d["name"], brand=d["brand"], unit=d["unit"],
                                                          barcode=d["barcode"], category_id=d["category_id"]))
            if db.scalar(select(StoreProduct.id).where(StoreProduct.store_id == store_id,
                                                       StoreProduct.product_id == product.id)):
                r["ok"] = False
                r["errors"].append("this product is already listed in the store")
                continue
            sp = StoreProduct(store_id=store_id, business_id=store.business_id, product_id=product.id, sku=d["sku"],
                              price=d["price"], description=d["description"], available_quantity=d["stock"],
                              inventory_updated_at=datetime.now(timezone.utc))
            db.add(sp)
            db.flush()
            try:
                init_inventory(sp, product.name, d["stock"], principal.user_id)
            except ServiceUnavailable:
                db.rollback()
                raise HTTPException(503, "Inventory service unavailable; import aborted (nothing was saved).")
            created += 1
        audit(db, SERVICE, "listing.imported", principal, "store", store_id, {"created": created, "rows": len(rows)},
              client_ip(request))
        db.commit()
    errors = [{"row": r["row"], "errors": r["errors"]} for r in results if not r["ok"]]
    return {"rows": len(rows), "valid": sum(1 for r in results if r["ok"]), "created": created, "dry_run": dry_run,
            "errors": errors[:200], "validation": meta}


# ------------------------------------------------------------------ benchmarks (admin)
@router.post("/benchmarks/search")
def benchmark_search(body: BenchmarkIn, _: Principal = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    workers = sorted({w for w in body.workers if 1 <= w <= 16})
    try:
        return run_search_benchmark(db, body.query, body.store_count, workers, body.repeats)
    except ValueError as exc:
        raise HTTPException(409, str(exc))


@router.get("/benchmarks")
def benchmark_history(limit: int = Query(20, le=100), _: Principal = Depends(require_roles("admin")),
                      db: Session = Depends(get_db)):
    runs = db.scalars(select(BenchmarkRun).order_by(BenchmarkRun.id.desc()).limit(limit)).all()
    return [{"id": r.id, "kind": r.kind, "params": r.params, "results": r.results, "created_at": r.created_at} for r in runs]


# ------------------------------------------------------------------ discovery: home sections, suggestions
def _public_listings():
    return (select(StoreProduct).join(StoreDirectory, StoreDirectory.store_id == StoreProduct.store_id)
            .join(Product, Product.id == StoreProduct.product_id)
            .where(*LISTED, *public_store_cond()))


def _in_city(stmt, city: str | None):
    return stmt.where(StoreDirectory.city == city) if city else stmt


@router.get("/home")
def home_sections(city: str | None = None, limit: int = Query(12, ge=4, le=24), db: Session = Depends(get_db)):
    """Homepage shelves, all from real data. A shelf with nothing real to show comes back empty
    (the page then hides it) instead of being padded with made-up items."""
    base = _in_city(_public_listings(), city)
    in_stock = base.where(StoreProduct.available_quantity > 0)
    pick = lambda stmt: [listing_out(sp) for sp in db.scalars(stmt.limit(limit)).all()]  # noqa: E731
    wished = (select(WishlistItem.store_product_id, func.count().label("n")).group_by(WishlistItem.store_product_id)
              .subquery())
    popular = in_stock.join(wished, wished.c.store_product_id == StoreProduct.id, isouter=True).order_by(
        (func.coalesce(wished.c.n, 0) * 5 + StoreProduct.sold_count + StoreProduct.rating_count * 3).desc(),
        StoreProduct.id)
    stores = db.scalars(_in_city(select(StoreDirectory).where(*public_store_cond()), city)).all()
    sold = dict(db.execute(select(StoreProduct.store_id, func.sum(StoreProduct.sold_count))
                           .where(*LISTED).group_by(StoreProduct.store_id)).all())
    counts = dict(db.execute(select(StoreProduct.store_id, func.count()).where(*LISTED)
                             .group_by(StoreProduct.store_id)).all())
    followers = dict(db.execute(select(StoreFollow.store_id, func.count()).group_by(StoreFollow.store_id)).all())
    stores = sorted(stores, key=lambda s: (-(sold.get(s.store_id) or 0), -counts.get(s.store_id, 0)))[:8]
    return {
        "flash_deals": pick(in_stock.where(StoreProduct.compare_at_price > StoreProduct.price)
                            .order_by(((StoreProduct.compare_at_price - StoreProduct.price) / StoreProduct.compare_at_price).desc())),
        "best_sellers": pick(in_stock.where(StoreProduct.sold_count > 0).order_by(StoreProduct.sold_count.desc(), StoreProduct.id)),
        "new_arrivals": pick(in_stock.order_by(StoreProduct.created_at.desc(), StoreProduct.id.desc())),
        "top_rated": pick(in_stock.where(StoreProduct.rating_count > 0)
                          .order_by(StoreProduct.rating_avg.desc(), StoreProduct.rating_count.desc())),
        "popular": pick(popular),
        "videos": pick(in_stock.where(StoreProduct.video_url.is_not(None)).order_by(StoreProduct.sold_count.desc())),
        "featured_stores": [_store_card(s, counts, sold, followers) for s in stores],
    }


def _store_card(s: StoreDirectory, counts: dict, sold: dict, followers: dict) -> dict:
    return {"store_id": s.store_id, "name": s.name, "business_name": s.business_name, "category": s.business_category,
            "city": s.city, "barangay": s.barangay, "address": s.address, "logo_url": s.logo_url,
            "cover_url": s.cover_url, "photo_url": s.photo_url,
            "listing_count": counts.get(s.store_id, 0), "sold_count": int(sold.get(s.store_id) or 0),
            "followers": followers.get(s.store_id, 0), "offers_delivery": s.offers_delivery,
            "offers_pickup": s.offers_pickup}


@router.post("/listings/batch", response_model=list[ListingOut])
def listings_batch(body: LookupIn, db: Session = Depends(get_db)):
    """Public cards for a list of ids (recently viewed, trending), in the order asked, hidden ones skipped."""
    rows = {sp.id: sp for sp in db.scalars(_public_listings().where(StoreProduct.id.in_(body.listing_ids))).all()}
    return [listing_out(rows[i]) for i in body.listing_ids if i in rows]


@router.get("/recommended", response_model=list[ListingOut])
def recommended(category_ids: str = Query("", max_length=200), exclude: str = Query("", max_length=1000),
                city: str | None = None, limit: int = Query(12, ge=1, le=24), db: Session = Depends(get_db),
                principal: Principal | None = Depends(get_optional_principal)):
    """Personal picks: the categories the shopper browsed (sent by the browser) plus their wishlist
    and followed stores, best sellers first. Falls back to popular items for new shoppers."""
    cats = {int(c) for c in category_ids.split(",") if c.strip().isdigit()}
    skip = {int(c) for c in exclude.split(",") if c.strip().isdigit()}
    store_ids: set[int] = set()
    if principal and principal.role == "customer":
        cats |= set(db.scalars(select(Product.category_id).join(StoreProduct, StoreProduct.product_id == Product.id)
                               .join(WishlistItem, WishlistItem.store_product_id == StoreProduct.id)
                               .where(WishlistItem.user_id == principal.user_id)).all())
        skip |= set(db.scalars(select(WishlistItem.store_product_id).where(WishlistItem.user_id == principal.user_id)).all())
        store_ids = set(db.scalars(select(StoreFollow.store_id).where(StoreFollow.user_id == principal.user_id)).all())
    stmt = _in_city(_public_listings(), city).where(StoreProduct.available_quantity > 0)
    if skip:
        stmt = stmt.where(StoreProduct.id.not_in(skip))
    picks: list[StoreProduct] = []
    if cats or store_ids:
        cond = Product.category_id.in_(cats or {-1}) | StoreProduct.store_id.in_(store_ids or {-1})
        picks = list(db.scalars(stmt.where(cond).order_by(StoreProduct.sold_count.desc(), StoreProduct.rating_count.desc(),
                                                          StoreProduct.id).limit(limit)).all())
    if len(picks) < limit:
        have = {p.id for p in picks} | {-1}
        picks += db.scalars(stmt.where(StoreProduct.id.not_in(have)).order_by(StoreProduct.sold_count.desc(), StoreProduct.id)
                            .limit(limit - len(picks))).all()
    return [listing_out(sp) for sp in picks]


@router.get("/suggest")
def suggest(q: str = Query(..., min_length=1, max_length=60), db: Session = Depends(get_db)):
    """Search-as-you-type: matching product names, stores and categories."""
    like = f"%{q.strip()}%"
    names = db.execute(select(Product.name, func.max(StoreProduct.sold_count).label("s")).join(StoreProduct)
                       .join(StoreDirectory).where(Product.name.ilike(like), *LISTED, *public_store_cond())
                       .group_by(Product.name).order_by(func.max(StoreProduct.sold_count).desc(), Product.name).limit(6)).all()
    stores = db.scalars(select(StoreDirectory).where(StoreDirectory.name.ilike(like), *public_store_cond()).limit(4)).all()
    cats = db.scalars(select(Category).where(Category.name.ilike(like)).limit(3)).all()
    return {"products": [n for n, _ in names],
            "stores": [{"store_id": s.store_id, "name": s.name, "city": s.city, "logo_url": s.logo_url,
                "photo_url": s.photo_url} for s in stores],
            "categories": [{"id": c.id, "name": c.name} for c in cats]}


# ------------------------------------------------------------------ customer: wishlist & followed stores
@router.get("/wishlist", response_model=list[ListingOut])
def wishlist(principal: Principal = Depends(customer), db: Session = Depends(get_db)):
    rows = db.scalars(select(WishlistItem).where(WishlistItem.user_id == principal.user_id)
                      .order_by(WishlistItem.id.desc())).all()
    return [listing_out(w.listing) for w in rows
            if w.listing.status in ("active", "unavailable") and w.listing.review_status == "approved"
            and is_public_store(w.listing.store)]


@router.get("/wishlist/ids")
def wishlist_ids(principal: Principal = Depends(customer), db: Session = Depends(get_db)):
    return list(db.scalars(select(WishlistItem.store_product_id).where(WishlistItem.user_id == principal.user_id)).all())


@router.put("/wishlist/{listing_id}", status_code=204)
def wishlist_add(listing_id: int, principal: Principal = Depends(customer), db: Session = Depends(get_db)):
    if not db.scalar(_public_listings().where(StoreProduct.id == listing_id)):
        raise HTTPException(404, "Product not found")
    db.execute(insert(WishlistItem).values(user_id=principal.user_id, store_product_id=listing_id)
               .on_conflict_do_nothing(constraint="uq_wishlist_user_listing"))
    db.commit()


@router.delete("/wishlist/{listing_id}", status_code=204)
def wishlist_remove(listing_id: int, principal: Principal = Depends(customer), db: Session = Depends(get_db)):
    db.execute(delete(WishlistItem).where(WishlistItem.user_id == principal.user_id,
                                          WishlistItem.store_product_id == listing_id))
    db.commit()


@router.get("/follows")
def followed_stores(principal: Principal = Depends(customer), db: Session = Depends(get_db)):
    rows = db.scalars(select(StoreFollow).where(StoreFollow.user_id == principal.user_id).order_by(StoreFollow.id.desc())).all()
    ids = [f.store_id for f in rows]
    counts = dict(db.execute(select(StoreProduct.store_id, func.count()).where(*LISTED,
                                                                               StoreProduct.store_id.in_(ids or [-1]))
                             .group_by(StoreProduct.store_id)).all())
    sold = dict(db.execute(select(StoreProduct.store_id, func.sum(StoreProduct.sold_count))
                           .where(StoreProduct.store_id.in_(ids or [-1])).group_by(StoreProduct.store_id)).all())
    followers = dict(db.execute(select(StoreFollow.store_id, func.count()).where(StoreFollow.store_id.in_(ids or [-1]))
                                .group_by(StoreFollow.store_id)).all())
    return [_store_card(f.store, counts, sold, followers) for f in rows if is_public_store(f.store)]


@router.get("/follows/feed", response_model=list[ListingOut])
def follow_feed(limit: int = Query(24, ge=1, le=60), principal: Principal = Depends(customer), db: Session = Depends(get_db)):
    """Newest products from the stores this customer follows."""
    ids = select(StoreFollow.store_id).where(StoreFollow.user_id == principal.user_id)
    rows = db.scalars(_public_listings().where(StoreProduct.store_id.in_(ids))
                      .order_by(StoreProduct.created_at.desc(), StoreProduct.id.desc()).limit(limit)).all()
    return [listing_out(sp) for sp in rows]


@router.get("/stores/{store_id}/social")
def store_social(store_id: int, db: Session = Depends(get_db), principal: Principal | None = Depends(get_optional_principal)):
    followers = db.scalar(select(func.count()).select_from(StoreFollow).where(StoreFollow.store_id == store_id))
    sold = db.scalar(select(func.coalesce(func.sum(StoreProduct.sold_count), 0)).where(StoreProduct.store_id == store_id))
    following = bool(principal and principal.role == "customer" and db.scalar(
        select(StoreFollow.id).where(StoreFollow.store_id == store_id, StoreFollow.user_id == principal.user_id)))
    store = db.get(StoreDirectory, store_id)
    return {"followers": followers, "sold_count": int(sold or 0), "following": following,
            "cover_url": store.cover_url if store else None, "photo_url": store.photo_url if store else None}


@router.put("/stores/{store_id}/follow", status_code=204)
def follow_store(store_id: int, principal: Principal = Depends(customer), db: Session = Depends(get_db)):
    s = db.get(StoreDirectory, store_id)
    if not is_public_store(s):
        raise HTTPException(404, "Store not found")
    db.execute(insert(StoreFollow).values(user_id=principal.user_id, store_id=store_id)
               .on_conflict_do_nothing(constraint="uq_follow_user_store"))
    db.commit()


@router.delete("/stores/{store_id}/follow", status_code=204)
def unfollow_store(store_id: int, principal: Principal = Depends(customer), db: Session = Depends(get_db)):
    db.execute(delete(StoreFollow).where(StoreFollow.user_id == principal.user_id, StoreFollow.store_id == store_id))
    db.commit()


# ------------------------------------------------------------------ seller: gallery & video
@router.post("/manage/listings/{listing_id}/images", response_model=ListingOut)
async def add_gallery_image(listing_id: int, file: UploadFile = File(...), principal: Principal = Depends(owner_or_admin),
                            db: Session = Depends(get_db)):
    sp = owned_listing(db, principal, listing_id)
    if len(sp.images) >= MAX_GALLERY:
        raise HTTPException(422, f"A product can have up to {MAX_GALLERY} extra photos")
    url = await save_image(file, "products")
    if photo_source(sp.image_url) != "seller":
        sp.image_url = url  # the seller's own first photo replaces a missing or library reference photo
    else:
        sp.images.append(ProductImage(url=url, position=len(sp.images)))
    resubmit(db, sp, principal, "new product photo")
    db.commit()
    db.refresh(sp)
    return listing_out(sp)


@router.delete("/manage/listings/{listing_id}/images/{image_id}", response_model=ListingOut)
def remove_gallery_image(listing_id: int, image_id: int, principal: Principal = Depends(owner_or_admin),
                         db: Session = Depends(get_db)):
    sp = owned_listing(db, principal, listing_id)
    img = next((i for i in sp.images if i.id == image_id), None)
    if not img:
        raise HTTPException(404, "Photo not found")
    sp.images.remove(img)
    db.commit()
    db.refresh(sp)
    return listing_out(sp)


@router.post("/manage/listings/{listing_id}/video", response_model=ListingOut)
async def upload_listing_video(listing_id: int, file: UploadFile = File(...), principal: Principal = Depends(owner_or_admin),
                               db: Session = Depends(get_db)):
    sp = owned_listing(db, principal, listing_id)
    sp.video_url = await save_video(file, "videos")
    db.commit()
    db.refresh(sp)
    return listing_out(sp)


# ------------------------------------------------------------------ admin: categories & banners
@router.patch("/categories/{category_id}", response_model=CategoryOut)
def update_category(category_id: int, body: CategoryUpdate, request: Request, principal: Principal = Depends(admin),
                    db: Session = Depends(get_db)):
    cat = db.get(Category, category_id)
    if not cat:
        raise HTTPException(404, "Category not found")
    if body.name:
        cat.name, cat.slug = body.name.strip(), slugify(body.name)
    if body.icon is not None:
        cat.icon = body.icon or None
    if body.description is not None:
        cat.description = body.description or None
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Another category already has this name")
    audit(db, SERVICE, "category.updated", principal, "category", cat.id, body.model_dump(exclude_none=True), client_ip(request))
    db.commit()
    return cat


@router.delete("/categories/{category_id}", status_code=204)
def delete_category(category_id: int, request: Request, principal: Principal = Depends(admin), db: Session = Depends(get_db)):
    cat = db.get(Category, category_id)
    if not cat:
        raise HTTPException(404, "Category not found")
    used = db.scalar(select(func.count()).select_from(Product).where(Product.category_id == category_id))
    if used:
        # Never orphan products: they would disappear from browsing.
        raise HTTPException(409, f"{used} product(s) still use this category. Move them to another category first.")
    db.delete(cat)
    audit(db, SERVICE, "category.deleted", principal, "category", category_id, {"name": cat.name}, client_ip(request))
    db.commit()


def _banner_out(b: PromoBanner) -> dict:
    return {"id": b.id, "title": b.title, "subtitle": b.subtitle, "image_url": b.image_url, "link_url": b.link_url,
            "cta_label": b.cta_label, "tone": b.tone, "position": b.position, "is_active": b.is_active,
            "starts_at": b.starts_at, "ends_at": b.ends_at}


@router.get("/banners")
def banners(db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc)
    rows = db.scalars(select(PromoBanner).where(
        PromoBanner.is_active.is_(True), (PromoBanner.starts_at.is_(None)) | (PromoBanner.starts_at <= now),
        (PromoBanner.ends_at.is_(None)) | (PromoBanner.ends_at > now)).order_by(PromoBanner.position, PromoBanner.id)).all()
    return [_banner_out(b) for b in rows]


@router.get("/manage/banners")
def manage_banners(_: Principal = Depends(admin), db: Session = Depends(get_db)):
    return [_banner_out(b) for b in db.scalars(select(PromoBanner).order_by(PromoBanner.position, PromoBanner.id)).all()]


@router.post("/manage/banners", status_code=201)
def create_banner(body: BannerIn, request: Request, principal: Principal = Depends(admin), db: Session = Depends(get_db)):
    b = PromoBanner(**body.model_dump())
    db.add(b)
    db.flush()
    audit(db, SERVICE, "banner.created", principal, "banner", b.id, {"title": b.title}, client_ip(request))
    db.commit()
    return _banner_out(b)


@router.patch("/manage/banners/{banner_id}")
def update_banner(banner_id: int, body: BannerUpdate, request: Request, principal: Principal = Depends(admin),
                  db: Session = Depends(get_db)):
    b = db.get(PromoBanner, banner_id)
    if not b:
        raise HTTPException(404, "Banner not found")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(b, k, v if v != "" else None)
    audit(db, SERVICE, "banner.updated", principal, "banner", b.id, body.model_dump(exclude_unset=True, mode="json"),
          client_ip(request))
    db.commit()
    return _banner_out(b)


@router.delete("/manage/banners/{banner_id}", status_code=204)
def delete_banner(banner_id: int, request: Request, principal: Principal = Depends(admin), db: Session = Depends(get_db)):
    b = db.get(PromoBanner, banner_id)
    if not b:
        raise HTTPException(404, "Banner not found")
    db.delete(b)
    audit(db, SERVICE, "banner.deleted", principal, "banner", banner_id, {"title": b.title}, client_ip(request))
    db.commit()


@router.post("/manage/banners/{banner_id}/image")
async def banner_image(banner_id: int, file: UploadFile = File(...), principal: Principal = Depends(admin),
                       db: Session = Depends(get_db)):
    b = db.get(PromoBanner, banner_id)
    if not b:
        raise HTTPException(404, "Banner not found")
    b.image_url = await save_image(file, "banners")
    db.commit()
    return _banner_out(b)


# ------------------------------------------------------------------ internal
@internal.post("/listings/lookup")
def lookup(body: LookupIn, db: Session = Depends(get_db)):
    rows = db.scalars(select(StoreProduct).where(StoreProduct.id.in_(body.listing_ids))).all()
    return {str(sp.id): {"listing_id": sp.id, "store_id": sp.store_id, "business_id": sp.business_id,
                         "store_name": sp.store.name, "name": sp.product.name, "sku": sp.sku, "price": str(sp.price),
                         "image_url": sp.image_url,
                         # Orders only accept a listing that is on sale and admin-approved, from a public store.
                         "status": sp.status if sp.review_status == "approved" else "under_review",
                         "available_quantity": sp.available_quantity, "store_active": is_public_store(sp.store),
                         "offers_delivery": sp.store.offers_delivery, "offers_pickup": sp.store.offers_pickup}
            for sp in rows}


# ------------------------------------------------------------------ admin: product & image verification
def _review_row(sp: StoreProduct) -> dict:
    return {**listing_out(sp).model_dump(mode="json"), "business_name": sp.store.business_name,
            "submitted_at": sp.submitted_at, "is_demo_store": sp.store.is_demo,
            "open_reports": 0}


def _real_listings():
    return (select(StoreProduct).join(StoreDirectory, StoreDirectory.store_id == StoreProduct.store_id)
            .join(Product, Product.id == StoreProduct.product_id).where(StoreDirectory.is_benchmark.is_(False)))


@router.get("/manage/review/summary")
def review_summary(_: Principal = Depends(admin), db: Session = Depends(get_db)):
    count = lambda stmt: db.scalar(select(func.count()).select_from(stmt.subquery()))  # noqa: E731
    live = _real_listings().where(*LISTED, *public_store_cond())
    return {
        "pending": count(_real_listings().where(StoreProduct.review_status == "pending")),
        "changes_requested": count(_real_listings().where(StoreProduct.review_status == "changes_requested")),
        "rejected": count(_real_listings().where(StoreProduct.review_status == "rejected")),
        "open_reports": db.scalar(select(func.count()).select_from(PhotoReport).where(PhotoReport.status == "open")),
        "live_no_photo": count(live.where(StoreProduct.image_url.is_(None))),
        "live_library_photo": count(live.where(StoreProduct.image_url.like("/product-images/%"))),
        "require_product_approval": approval_required(db),
    }


@router.get("/manage/review/listings")
def review_queue(status: str = Query("pending", pattern="^(pending|changes_requested|rejected|approved)$"),
                 photo: str | None = Query(None, pattern="^(none|library|seller)$"), q: str | None = None,
                 page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
                 _: Principal = Depends(admin), db: Session = Depends(get_db)):
    stmt = _real_listings().where(StoreProduct.review_status == status)
    if photo == "none":
        stmt = stmt.where(StoreProduct.image_url.is_(None))
    elif photo == "library":
        stmt = stmt.where(StoreProduct.image_url.like("/product-images/%"))
    elif photo == "seller":
        stmt = stmt.where(StoreProduct.image_url.like("/uploads/%"))
    if q:
        stmt = stmt.where(Product.name.ilike(f"%{q}%") | StoreDirectory.name.ilike(f"%{q}%") | Product.brand.ilike(f"%{q}%"))
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = db.scalars(stmt.order_by(StoreProduct.submitted_at.asc().nulls_last(), StoreProduct.id)
                      .offset((page - 1) * page_size).limit(page_size)).all()
    reports = dict(db.execute(select(PhotoReport.store_product_id, func.count()).where(
        PhotoReport.status == "open", PhotoReport.store_product_id.in_([r.id for r in rows] or [-1]))
        .group_by(PhotoReport.store_product_id)).all())
    return {"items": [{**_review_row(r), "open_reports": reports.get(r.id, 0)} for r in rows], "total": total,
            "page": page, "page_size": page_size}


def _apply_review(db: Session, sp: StoreProduct, action: str, note: str | None) -> None:
    note = (note or "").strip() or None
    if action != "approve" and not note:
        raise HTTPException(422, "Tell the seller what to fix, e.g. 'Photo shows the Chilimansi flavour, not Original'")
    sp.review_status = {"approve": "approved", "reject": "rejected", "request_photo": "changes_requested"}[action]
    sp.review_note = note
    sp.reviewed_at = datetime.now(timezone.utc)
    emit(db, "listing.reviewed", {"listing_id": sp.id, "store_id": sp.store_id, "business_id": sp.business_id,
                                  "name": sp.product.name, "status": sp.review_status, "note": note}, SERVICE)


@router.post("/manage/review/listings/{listing_id}")
def review_listing(listing_id: int, body: ListingReviewIn, request: Request, principal: Principal = Depends(admin),
                   db: Session = Depends(get_db)):
    sp = db.get(StoreProduct, listing_id)
    if not sp or sp.store.is_benchmark:
        raise HTTPException(404, "Listing not found")
    _apply_review(db, sp, body.action, body.note)
    audit(db, SERVICE, f"listing.{sp.review_status}", principal, "store_product", sp.id, {"note": sp.review_note},
          client_ip(request))
    db.commit()
    db.refresh(sp)
    return _review_row(sp)


# ------------------------------------------------------------------ incorrect-photo reports
@router.post("/listings/{listing_id}/report-photo", status_code=201)
def report_photo(listing_id: int, body: PhotoReportIn, principal: Principal = Depends(require_roles("customer", "owner", "employee")),
                 db: Session = Depends(get_db)):
    sp = db.scalar(_public_listings().where(StoreProduct.id == listing_id))
    if not sp:
        raise HTTPException(404, "Product not found")
    open_already = db.scalar(select(PhotoReport.id).where(PhotoReport.store_product_id == sp.id,
                                                          PhotoReport.reporter_user_id == principal.user_id,
                                                          PhotoReport.status == "open"))
    if open_already:
        raise HTTPException(409, "You already reported this photo. An admin will check it.")
    r = PhotoReport(store_product_id=sp.id, store_id=sp.store_id, reporter_user_id=principal.user_id,
                    reason=body.reason, details=(body.details or "").strip() or None)
    db.add(r)
    db.flush()
    emit(db, "photo.reported", {"report_id": r.id, "listing_id": sp.id, "name": sp.product.name,
                                "store_name": sp.store.name, "reason": body.reason}, SERVICE)
    db.commit()
    return {"id": r.id, "status": r.status}


@router.get("/manage/photo-reports")
def photo_reports(status: str = Query("open", pattern="^(open|resolved|dismissed)$"), _: Principal = Depends(admin),
                  db: Session = Depends(get_db)):
    rows = db.scalars(select(PhotoReport).where(PhotoReport.status == status).order_by(PhotoReport.id.desc()).limit(200)).all()
    return [{"id": r.id, "reason": r.reason, "details": r.details, "status": r.status, "admin_note": r.admin_note,
             "created_at": r.created_at, "resolved_at": r.resolved_at,
             "listing": _review_row(r.listing) if r.listing else None} for r in rows]


@router.post("/manage/photo-reports/{report_id}")
def act_on_report(report_id: int, body: PhotoReportAction, request: Request, principal: Principal = Depends(admin),
                  db: Session = Depends(get_db)):
    r = db.get(PhotoReport, report_id)
    if not r or r.status != "open":
        raise HTTPException(404, "Open report not found")
    if body.action == "request_photo":
        if not r.listing:
            raise HTTPException(409, "The product no longer exists")
        _apply_review(db, r.listing, "request_photo", body.note)
    r.status = "dismissed" if body.action == "dismiss" else "resolved"
    r.admin_note = (body.note or "").strip() or None
    r.resolved_at = datetime.now(timezone.utc)
    audit(db, SERVICE, f"photo_report.{r.status}", principal, "photo_report", r.id, {"action": body.action},
          client_ip(request))
    db.commit()
    return {"id": r.id, "status": r.status}

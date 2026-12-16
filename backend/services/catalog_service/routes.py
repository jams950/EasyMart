import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from shared.config import settings
from shared.db import get_db
from shared.events import audit, emit
from shared.http import call_service, ServiceUnavailable
from shared.platform_models import BenchmarkRun
from shared.schemas import client_ip
from shared.uploads import save_image
from shared.security import Principal, get_optional_principal, require_internal, require_roles

from . import search_engine as se
from .benchmark import run_search_benchmark
from .importer import parse_csv, validate_rows
from .models import Category, Product, StoreDirectory, StoreProduct
from .schemas import BenchmarkIn, CategoryIn, CategoryOut, ListingCreate, ListingOut, ListingUpdate, LookupIn

SERVICE = "catalog"
router = APIRouter(tags=["catalog"])
internal = APIRouter(prefix="/internal", tags=["internal"], dependencies=[Depends(require_internal)])
staff = require_roles("owner", "employee", "admin")
owner_or_admin = require_roles("owner", "admin")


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
        stock_status="out_of_stock" if qty <= 0 else ("low_stock" if qty <= sp.low_stock_threshold else "in_stock"),
        inventory_updated_at=sp.inventory_updated_at, updated_at=sp.updated_at, created_at=sp.created_at)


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
        select(Category.id, Category.name, Category.slug, Category.icon, func.count(StoreProduct.id))
        .select_from(Category).outerjoin(Product, Product.category_id == Category.id)
        .outerjoin(StoreProduct, (StoreProduct.product_id == Product.id) & (StoreProduct.status == "active"))
        .outerjoin(StoreDirectory, StoreDirectory.store_id == StoreProduct.store_id)
        .where((StoreDirectory.store_id.is_(None)) | ((StoreDirectory.is_benchmark.is_(False)) &
                                                       (StoreDirectory.business_status == "approved")))
        .group_by(Category.id).order_by(Category.name)).all()
    return [{"id": i, "name": n, "slug": s, "icon": ic, "listing_count": c} for i, n, s, ic, c in rows]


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
    sort: str = Query("relevance", pattern="^(relevance|price_asc|price_desc|newest|availability)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(24, ge=1, le=100),
    mode: str = Query("auto", pattern="^(auto|sequential|parallel)$"),
    workers: int | None = Query(None, ge=1, le=16),
    db: Session = Depends(get_db),
):
    """Multi-store product discovery. Each participating store is searched as an
    independent task; in parallel mode the tasks run in separate worker processes."""
    stmt = select(StoreDirectory.store_id).where(StoreDirectory.business_status == "approved",
                                                 StoreDirectory.store_status == "active",
                                                 StoreDirectory.is_benchmark.is_(False))
    if store_id:
        stmt = stmt.where(StoreDirectory.store_id == store_id)
    if city:
        stmt = stmt.where(StoreDirectory.city == city)
    store_ids = list(db.scalars(stmt.order_by(StoreDirectory.store_id)).all())
    criteria = se.SearchCriteria(q=q.strip(), category_id=category_id, min_price=min_price, max_price=max_price,
                                 in_stock_only=in_stock)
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
    visible = sp and sp.status == "active" and sp.store.business_status == "approved"
    if sp and not visible and principal and principal.can_access_store(sp.store_id, sp.business_id):
        visible = True
    if not visible:
        raise HTTPException(404, "Product not found")
    others = db.scalars(
        select(StoreProduct).join(StoreDirectory).where(
            StoreProduct.product_id == sp.product_id, StoreProduct.id != sp.id, StoreProduct.status == "active",
            StoreDirectory.business_status == "approved", StoreDirectory.store_status == "active",
            StoreDirectory.is_benchmark.is_(False)).order_by(StoreProduct.price)).all()
    return {"listing": listing_out(sp), "other_offers": [listing_out(o) for o in others],
            "availability_note": "Stock shown is a recent snapshot. Items are only guaranteed once your order "
                                 "reserves them at checkout."}


@router.get("/stores/product-counts")
def store_product_counts(db: Session = Depends(get_db)):
    """Active listings per store, and how many of them are in stock: for store search results."""
    rows = db.execute(select(StoreProduct.store_id, func.count(),
                             func.count().filter(StoreProduct.available_quantity > 0))
                      .where(StoreProduct.status == "active").group_by(StoreProduct.store_id)).all()
    return {str(sid): {"products": total, "in_stock": in_stock} for sid, total, in_stock in rows}


@router.get("/stores/{store_id}/listings", response_model=list[ListingOut])
def store_listings(store_id: int, category_id: int | None = None, db: Session = Depends(get_db)):
    store = db.get(StoreDirectory, store_id)
    if not store or store.business_status != "approved":
        raise HTTPException(404, "Store not found")
    stmt = select(StoreProduct).join(Product).where(StoreProduct.store_id == store_id, StoreProduct.status == "active")
    if category_id:
        stmt = stmt.where(Product.category_id == category_id)
    return [listing_out(sp) for sp in db.scalars(stmt.order_by(Product.name)).all()]


@router.get("/featured")
def featured(db: Session = Depends(get_db)):
    stores = db.scalars(select(StoreDirectory).where(StoreDirectory.business_status == "approved",
                                                     StoreDirectory.store_status == "active",
                                                     StoreDirectory.is_benchmark.is_(False))
                        .order_by(StoreDirectory.store_id).limit(6)).all()
    counts = dict(db.execute(select(StoreProduct.store_id, func.count()).where(StoreProduct.status == "active")
                             .group_by(StoreProduct.store_id)).all())
    return [{"store_id": s.store_id, "name": s.name, "business_name": s.business_name, "category": s.business_category,
             "city": s.city, "address": s.address, "logo_url": s.logo_url, "listing_count": counts.get(s.store_id, 0),
             "offers_delivery": s.offers_delivery, "offers_pickup": s.offers_pickup} for s in stores]


# ------------------------------------------------------------------ staff: listing management
@router.get("/manage/listings", response_model=list[ListingOut])
def manage_listings(store_id: int, status: str | None = Query(None, pattern="^(active|archived)$"),
                    q: str | None = None, principal: Principal = Depends(staff), db: Session = Depends(get_db)):
    store_for_staff(db, principal, store_id)
    stmt = select(StoreProduct).join(Product).where(StoreProduct.store_id == store_id)
    if status:
        stmt = stmt.where(StoreProduct.status == status)
    if q:
        stmt = stmt.where(Product.name.ilike(f"%{q}%") | StoreProduct.sku.ilike(f"%{q}%"))
    return [listing_out(sp) for sp in db.scalars(stmt.order_by(Product.name)).all()]


def get_or_create_product(db: Session, body) -> Product:
    key = normalized_key(body.name, body.brand, body.unit, body.barcode)
    product = db.scalar(select(Product).where(Product.normalized_key == key))
    if product:
        return product
    # Fall back to matching on brand + name + unit, so a listing without a barcode still
    # attaches to the same standardized product other stores sell (enables price comparison).
    same = db.scalar(select(Product).where(
        func.lower(Product.name) == body.name.strip().lower(),
        func.lower(func.coalesce(Product.brand, "")) == (body.brand or "").strip().lower(),
        func.lower(func.coalesce(Product.unit, "")) == (body.unit or "").strip().lower(),
    ).order_by(Product.id).limit(1))
    if same and (not body.barcode or not same.barcode or same.barcode == body.barcode):
        return same
    if not db.get(Category, body.category_id):
        raise HTTPException(422, "Unknown category")
    product = Product(name=body.name.strip(), brand=body.brand, unit=body.unit, barcode=body.barcode,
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
                      available_quantity=body.initial_stock, inventory_updated_at=datetime.now(timezone.utc))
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
    db.commit()
    db.refresh(sp)
    return listing_out(sp)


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
    if any(k in data for k in ("name", "brand", "unit", "category_id")):
        # Standardized product shared across stores: re-link this listing to the matching
        # (or a new) standardized record instead of editing other stores' data.
        from .schemas import ProductIn
        p = sp.product
        new = ProductIn(name=data.get("name", p.name), brand=data.get("brand", p.brand), unit=data.get("unit", p.unit),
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


@router.post("/manage/listings/{listing_id}/image", response_model=ListingOut)
async def upload_listing_image(listing_id: int, file: UploadFile = File(...), principal: Principal = Depends(owner_or_admin),
                               db: Session = Depends(get_db)):
    sp = owned_listing(db, principal, listing_id)
    sp.image_url = await save_image(file, "products")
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


# ------------------------------------------------------------------ internal
@internal.post("/listings/lookup")
def lookup(body: LookupIn, db: Session = Depends(get_db)):
    rows = db.scalars(select(StoreProduct).where(StoreProduct.id.in_(body.listing_ids))).all()
    return {str(sp.id): {"listing_id": sp.id, "store_id": sp.store_id, "business_id": sp.business_id,
                         "store_name": sp.store.name, "name": sp.product.name, "sku": sp.sku, "price": str(sp.price),
                         "image_url": sp.image_url, "status": sp.status, "available_quantity": sp.available_quantity,
                         "store_active": sp.store.store_status == "active" and sp.store.business_status == "approved",
                         "offers_delivery": sp.store.offers_delivery, "offers_pickup": sp.store.offers_pickup}
            for sp in rows}

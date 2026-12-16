"""Create a synthetic benchmark dataset (hidden from the marketplace: is_benchmark=true).

    python -m scripts.seed_benchmark --stores 64 --listings 500

Products are generated deterministically (seeded RNG) from a vocabulary, so every
benchmark run searches exactly the same data in sequential and parallel modes."""
import argparse
import random
from datetime import datetime, timezone

from sqlalchemy import delete, insert, select, text

from shared.all_models import *  # noqa: F401,F403
from shared.db import SessionLocal
from shared.security import hash_password
from services.catalog_service.models import Category, Product, StoreDirectory, StoreProduct
from services.catalog_service.routes import normalized_key
from services.identity_service.models import Business, Store, User
from services.inventory_service.models import StoreInventory

ADJ = ["Premium", "Classic", "Fresh", "Organic", "Family", "Mini", "Jumbo", "Lite", "Spicy", "Sweet", "Golden",
       "Original", "Extra", "Natural", "Crispy", "Creamy", "Value", "Super", "Daily", "Pure"]
NOUN = ["Rice", "Coffee", "Noodles", "Sardines", "Corned Beef", "Milk", "Bread", "Juice", "Chips", "Soap", "Shampoo",
        "Detergent", "Toothpaste", "Vinegar", "Soy Sauce", "Sugar", "Cooking Oil", "Biscuits", "Tuna", "Ketchup",
        "Hammer", "Screwdriver", "Paint", "Notebook", "Ballpen", "Batteries", "Light Bulb", "Tape", "Slippers", "Shirt"]
BRAND = ["Mabuhay", "Bayani", "Sampaguita", "Tala", "Bituin", "Luzon", "Visayas", "Mindanao", "Pinoy", "Kalye",
         "Araw", "Ulan", "Dagat", "Bundok", "Ilog", "Haraya"]
UNIT = ["100 g", "250 g", "500 g", "1 kg", "1 L", "350 ml", "6 pcs", "12 pcs", "pack", "box"]


def main(stores: int, listings: int, seed: int = 7) -> None:
    rng = random.Random(seed)
    now = datetime.now(timezone.utc)
    with SessionLocal() as db:
        # remove previous benchmark data
        old_biz = db.scalars(select(Business.id).where(Business.is_benchmark)).all()
        if old_biz:
            old_stores = db.scalars(select(Store.id).where(Store.business_id.in_(old_biz))).all()
            db.execute(delete(StoreInventory).where(StoreInventory.store_id.in_(old_stores)))
            db.execute(delete(StoreProduct).where(StoreProduct.store_id.in_(old_stores)))
            db.execute(delete(StoreDirectory).where(StoreDirectory.store_id.in_(old_stores)))
            owners = db.scalars(select(Business.owner_user_id).where(Business.id.in_(old_biz))).all()
            db.execute(delete(Store).where(Store.business_id.in_(old_biz)))
            db.execute(delete(Business).where(Business.id.in_(old_biz)))
            db.execute(delete(User).where(User.id.in_(owners)))
            db.execute(text("DELETE FROM catalog.products p WHERE p.normalized_key LIKE 'nk:bench%' "
                            "AND NOT EXISTS (SELECT 1 FROM catalog.store_products sp WHERE sp.product_id = p.id)"))
            db.commit()
        cat_ids = list(db.scalars(select(Category.id)).all())
        if not cat_ids:
            raise SystemExit("Run scripts.seed first (categories missing).")

        # product universe (standardized products shared across stores)
        universe = []
        for i in range(max(listings * 2, 1000)):
            name = f"{rng.choice(ADJ)} {rng.choice(NOUN)}"
            brand = f"bench {rng.choice(BRAND)}"
            unit = f"{rng.choice(UNIT)} v{i}"
            universe.append({"name": name, "brand": brand.title().replace("Bench ", "") , "unit": unit,
                             "category_id": rng.choice(cat_ids), "normalized_key": normalized_key(name, brand, unit, None)})
        existing = set(db.scalars(select(Product.normalized_key).where(Product.normalized_key.like("nk:bench%"))).all())
        new = [u for u in universe if u["normalized_key"] not in existing]
        if new:
            db.execute(insert(Product), new)
        key_to_id = dict(db.execute(select(Product.normalized_key, Product.id)
                                    .where(Product.normalized_key.like("nk:bench%"))).all())
        product_ids = [key_to_id[u["normalized_key"]] for u in universe]

        pw = hash_password("Bench@12345")
        for s in range(stores):
            u = User(email=f"bench-owner-{s}@bench.local", password_hash=pw, full_name=f"Benchmark Owner {s}", role="owner",
                     status="disabled")
            db.add(u)
            db.flush()
            b = Business(owner_user_id=u.id, name=f"Benchmark Store {s:03d}", category="Grocery", email=u.email,
                         contact_number="000", status="approved", is_benchmark=True)
            db.add(b)
            db.flush()
            st = Store(business_id=b.id, name=b.name, address=f"Bench Address {s}", city="Benchmark City")
            db.add(st)
            db.flush()
            db.add(StoreDirectory(store_id=st.id, business_id=b.id, business_name=b.name, business_category="Grocery",
                                  name=st.name, address=st.address, city=st.city, business_status="approved",
                                  store_status="active", is_benchmark=True, synced_at=now))
            db.flush()
            picks = rng.sample(product_ids, listings)
            sp_rows = [{"store_id": st.id, "business_id": b.id, "product_id": pid, "sku": f"B{s}-{k}",
                        "price": round(rng.uniform(10, 2000), 2), "description": "benchmark listing",
                        "status": "active", "available_quantity": rng.randint(0, 200), "low_stock_threshold": 5,
                        "inventory_updated_at": now} for k, pid in enumerate(picks)]
            ids = db.execute(insert(StoreProduct).returning(StoreProduct.id), sp_rows).scalars().all()
            db.execute(insert(StoreInventory), [
                {"store_product_id": i, "store_id": st.id, "business_id": b.id, "product_name": "bench", "sku": r["sku"],
                 "available_quantity": r["available_quantity"], "reserved_quantity": 0, "low_stock_threshold": 5}
                for i, r in zip(ids, sp_rows)])
        db.commit()
        db.execute(text("ANALYZE catalog.store_products"))
        db.commit()
        print(f"Benchmark dataset ready: {stores} stores x {listings} listings = {stores * listings} listings")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--stores", type=int, default=64)
    ap.add_argument("--listings", type=int, default=500)
    a = ap.parse_args()
    main(a.stores, a.listings)

"""Add the Naval, Biliran demo stores and their sample products.

    docker compose run --rm -v ./backend/scripts:/app/scripts migrate python -m scripts.seed_naval_stores

* Safe to run more than once: every row is looked up first (account by email, store by name,
  product by name/brand/unit, listing by store + product), so a second run adds nothing.
* Never deletes or overwrites anything. A listing that already exists is left exactly as it is,
  so price or stock changes made in the seller dashboard survive a re-run.
* Uses the same tables the app uses (identity.users/businesses/stores/subscriptions,
  catalog.store_directory/products/store_products, inventory.store_inventory).

Optional: scripts/collected_products.json adds branded products whose photos come from Open Food Facts
(CC BY-SA, credited on /photo-credits) to the supermarkets, with round sample prices. Each listing says
"Reference photo" and "Sample item and price".

These stores are real places in Naval, but they are NOT EasyMart partners: every product and price
below is a sample for a demo. Descriptions say so, and the site footer says so. No ratings, reviews,
sold counts or phone numbers are added. Opening hours are left blank because they are not known.
To hide them all later:  UPDATE identity.businesses SET is_demo = true WHERE email LIKE 'demo-store%@example.com';
                         UPDATE catalog.store_directory SET is_demo = true WHERE business_id IN
                           (SELECT id FROM identity.businesses WHERE email LIKE 'demo-store%@example.com');
"""
import json
from datetime import datetime, timezone
from pathlib import Path
from decimal import Decimal

from sqlalchemy import func, select

from shared.all_models import *  # noqa: F401,F403 (register metadata)
from shared.db import SessionLocal
from shared.security import hash_password
from services.identity_service.logic import start_subscription
from services.identity_service.models import Business, Store, Subscription, SubscriptionPlan, User
from services.catalog_service.models import Category, Product, StoreDirectory, StoreProduct
from services.catalog_service.routes import normalized_key
from services.inventory_service.models import InventoryMovement, StoreInventory

PASSWORD = "Demo@1234"
SAMPLE = "Sample item and price."
ABOUT = ("Demo listing for a presentation. This store is not yet an EasyMart partner: products and prices "
         "shown are samples. Delivery and pickup: ask the store.")
IMG = "/product-images/"
COLLECTED = Path(__file__).with_name("collected_products.json")  # optional; see docstring

# (owner email, store name, business category, street, full address)
STORES = [
    ("demo-store1@example.com", "Naval Public Market", "Grocery", "Abad St", "Abad St, Naval, Biliran"),
    ("demo-store2@example.com", "Prince Hypermart", "Grocery", "Caibiran Cross", "Caibiran Cross, Naval, Biliran"),
    ("demo-store3@example.com", "Naval Super Mart", "Grocery", "P. Inocentes St", "P. Inocentes St, Naval, Biliran"),
    ("demo-store4@example.com", "DAILYMEATSHOP", "Grocery", "Burgos St", "Burgos St, Naval, Biliran"),
    ("demo-store5@example.com", "The Pork Shop", "Grocery", "P. Inocentes cor. Ballesteros St",
     "P. Inocentes cor. Ballesteros St, Naval, Biliran"),
    ("demo-store6@example.com", "CitiHardware", "Hardware", None, "Naval, Biliran"),
    ("demo-store7@example.com", "J&F Department Store", "General Merchandise", "Abad St", "Abad St, Naval, Biliran"),
]

# key: (name, brand, unit, category, short description, photo or None)
# A photo is used only when it shows this exact kind of item; otherwise the app shows "Photo coming soon".
PRODUCTS = {
    "bangus": ("Bangus (Milkfish)", None, "1 kg", "Seafood", "Whole fresh milkfish, sold per kilo.", "fish-and-seafood/bangus.jpg"),
    "tilapia": ("Tilapia", None, "1 kg", "Seafood", "Whole fresh tilapia, sold per kilo.", "fish-and-seafood/tilapia.jpg"),
    "shrimp": ("Shrimp", None, "1 kg", "Seafood", "Fresh shrimp, sold per kilo.", "fish-and-seafood/shrimp.jpg"),
    "squid": ("Squid", None, "1 kg", "Seafood", "Fresh whole squid, sold per kilo.", "fish-and-seafood/squid.jpg"),
    "crab": ("Mud Crab", None, "1 kg", "Seafood", "Live mud crab, sold per kilo.", "fish-and-seafood/crab.jpg"),
    "porkchop": ("Pork Chop", None, "1 kg", "Meat & Poultry", "Fresh bone-in pork chop, sold per kilo.", "meat-and-poultry/pork-chop.jpg"),
    "porkbelly": ("Pork Belly", None, "1 kg", "Meat & Poultry", "Fresh pork belly (liempo), sold per kilo.", "meat-and-poultry/pork-belly.jpg"),
    "beef": ("Beef", None, "1 kg", "Meat & Poultry", "Fresh beef cut, sold per kilo.", "meat-and-poultry/beef.jpg"),
    "groundmeat": ("Ground Meat", None, "1 kg", "Meat & Poultry", "Freshly ground meat, sold per kilo.", "meat-and-poultry/ground-meat.jpg"),
    "groundpork": ("Ground Pork", None, "1 kg", "Meat & Poultry", "Freshly ground pork, sold per kilo.", "meat-and-poultry/ground-meat.jpg"),
    "tomato": ("Tomato", None, "1 kg", "Fresh Produce", "Fresh red tomatoes, sold per kilo.", "vegetables/tomato.jpg"),
    "potato": ("Potato", None, "1 kg", "Fresh Produce", "Fresh potatoes, sold per kilo.", "vegetables/potato.jpg"),
    "onion": ("Onion", None, "1 kg", "Fresh Produce", "Fresh onions, sold per kilo.", "vegetables/onion.jpg"),
    "garlic": ("Garlic Bulbs", None, "1 kg", "Fresh Produce", "Whole garlic bulbs, sold per kilo.", "vegetables/garlic.jpg"),
    "cabbage": ("Cabbage", None, "1 kg", "Fresh Produce", "Fresh cabbage, sold per kilo.", "vegetables/cabbage.jpg"),
    "carrots": ("Carrots", None, "1 kg", "Fresh Produce", "Fresh carrots, sold per kilo.", "vegetables/carrots.jpg"),
    "eggplant": ("Eggplant", None, "1 kg", "Fresh Produce", "Fresh eggplant, sold per kilo.", "vegetables/eggplant.jpg"),
    "mango": ("Mango", None, "1 kg", "Fresh Produce", "Ripe mangoes, sold per kilo.", "fruits/mango.jpg"),
    "banana": ("Banana", None, "1 kg", "Fresh Produce", "Ripe bananas, sold per kilo.", "fruits/banana-bunch.jpg"),
    "pineapple": ("Pineapple", None, "1 piece", "Fresh Produce", "One whole pineapple.", "fruits/pineapple.jpg"),
    "papaya": ("Papaya", None, "1 piece", "Fresh Produce", "One whole papaya.", "fruits/papaya-whole.jpg"),
    "watermelon": ("Watermelon", None, "1 piece", "Fresh Produce", "One whole watermelon.", "fruits/watermelon.jpg"),
    "rice": ("White Rice", None, "1 kg", "Rice & Grains", "Well-milled white rice, sold per kilo.", None),
    "oats": ("Oats", None, "1 pack", "Rice & Grains", "Rolled oats, one pack.", "rice-and-grains/oats.jpg"),
    "sardines": ("Canned Sardines", None, "1 piece", "Canned Goods", "Sardines in tomato sauce, one can.", "canned-goods/sardines-can.jpg"),
    "cornedbeef": ("Canned Corned Beef", None, "1 piece", "Canned Goods", "Corned beef, one can.", "canned-goods/corned-beef.jpg"),
    "milk": ("Fresh Milk", None, "1 bottle", "Dairy & Eggs", "Fresh milk, one bottle.", None),
    "eggs": ("Eggs", None, "1 pack", "Dairy & Eggs", "Fresh chicken eggs, one pack.", "dairy-products/eggs.jpg"),
    "butter": ("Butter", None, "1 pack", "Dairy & Eggs", "Butter, one pack.", "dairy-products/butter.jpg"),
    "bread": ("Loaf Bread", None, "1 pack", "Other Grocery Products", "Sliced loaf bread, one pack.", None),
    "coffee": ("Coffee Beans", None, "1 pack", "Beverages", "Roasted coffee beans, one pack.", "beverages/coffee.jpg"),
    "tea": ("Tea Bags", None, "1 pack", "Beverages", "Tea bags, one pack.", "beverages/tea.jpg"),
    # The catalog already has this exact product (Coca-Cola 1.5 L); the listing attaches to it.
    "coke": ("Coca-Cola", "Coca-Cola", "1.5 L", "Beverages", "Coca-Cola soft drink, one 1.5 L bottle.", "beverages/soft-drink.jpg"),
    "water": ("Bottled Water", None, "1 bottle", "Beverages", "Bottled drinking water, one bottle.", "beverages/bottled-water.jpg"),
    "oil": ("Cooking Oil", None, "1 bottle", "Condiments & Cooking", "Vegetable cooking oil, one bottle.", None),
    "salt": ("Salt", None, "1 pack", "Condiments & Cooking", "Iodized salt, one pack.", None),
    "flour": ("Flour", None, "1 kg", "Condiments & Cooking", "All-purpose flour, sold per kilo.", None),
    "soap": ("Bar Soap", None, "1 piece", "Personal Care", "Bath soap, one bar.", "grocery-and-household/soap.jpg"),
    "shampoo": ("Shampoo", "Dove", "1 bottle", "Personal Care", "Dove shampoo, one bottle.", "grocery-and-household/shampoo.jpg"),
    "paint": ("Latex Paint", None, "1 piece", "Paint & Supplies", "Interior/exterior latex paint, one can.", None),
    "brush": ("Paint Brush", None, "1 piece", "Paint & Supplies", "Paint brush for walls and wood.", None),
    "hammer": ("Hammer", None, "1 piece", "Hand Tools", "Claw hammer for general carpentry.", None),
    "bulb": ("Light Bulb", None, "1 piece", "Electrical", "LED light bulb, standard screw base.", None),
    "faucet": ("Faucet", None, "1 piece", "Plumbing", "Water faucet for sink or garden.", None),
    "pvc": ("PVC Pipe", None, "1 piece", "Plumbing", "PVC water pipe, one length.", None),
    "plates": ("Plates", None, "1 pack", "Kitchenware", "Dinner plates, one pack.", None),
    "glasses": ("Drinking Glasses", None, "1 pack", "Kitchenware", "Drinking glasses, one pack.", None),
    "pot": ("Cooking Pot", None, "1 piece", "Kitchenware", "Stainless cooking pot with lid.", None),
    "containers": ("Plastic Containers", None, "1 pack", "Kitchenware", "Plastic food containers with lids, one pack.", None),
}

GROCERY = [("rice", 55, 100), ("oats", 120, 30), ("sardines", 25, 60), ("cornedbeef", 45, 50), ("milk", 100, 25),
           ("eggs", 100, 30), ("butter", 150, 20), ("bread", 70, 25), ("coffee", 250, 20), ("tea", 80, 25),
           ("coke", 80, 40), ("water", 20, 80), ("oil", 120, 30), ("salt", 25, 40), ("flour", 60, 30),
           ("soap", 30, 50), ("shampoo", 180, 20)]

# store name -> [(product key, sample price PHP, sample stock)]
STOCK = {
    "Naval Public Market": [("bangus", 200, 30), ("tilapia", 140, 25), ("shrimp", 450, 15), ("squid", 300, 15),
                            ("crab", 400, 10), ("porkchop", 320, 20), ("tomato", 80, 40), ("potato", 90, 40),
                            ("onion", 140, 40), ("garlic", 160, 30), ("cabbage", 70, 30), ("carrots", 90, 30),
                            ("eggplant", 80, 30), ("mango", 150, 25), ("banana", 80, 30), ("pineapple", 80, 20),
                            ("papaya", 60, 20), ("watermelon", 150, 10)],
    "Prince Hypermart": GROCERY,
    "Naval Super Mart": [(k, p + 5 if k in ("rice", "coffee", "shampoo") else p, s) for k, p, s in GROCERY],
    "DAILYMEATSHOP": [("porkchop", 320, 25), ("porkbelly", 350, 25), ("beef", 450, 15), ("groundmeat", 300, 20),
                      ("eggs", 100, 30), ("coke", 80, 30), ("oil", 120, 20)],
    "The Pork Shop": [("porkchop", 310, 25), ("porkbelly", 340, 25), ("groundpork", 290, 20)],
    "CitiHardware": [("paint", 800, 15), ("brush", 60, 40), ("hammer", 350, 20), ("bulb", 100, 50),
                     ("faucet", 300, 15), ("pvc", 150, 30)],
    "J&F Department Store": [("plates", 200, 20), ("glasses", 150, 20), ("pot", 500, 10), ("containers", 150, 25)],
}

# scripts/set_product_photos.sql stops if one of its (name, brand) pairs matches more than one product,
# so this script must never create a second product with one of these exact pairs.
PHOTO_SQL_PAIRS = {("bananas (lakatan)", ""), ("garlic", ""), ("red onions", ""), ("tomatoes", ""), ("fresh bangus", ""),
                   ("fresh eggs", "bounty fresh"), ("butter", "anchor"), ("fresh milk", "magnolia"),
                   ("rolled oats", "quaker"), ("bottled water", "absolute"), ("coca-cola", "coca-cola"),
                   ("corned beef", "argentina"), ("bath soap", "safeguard")}


def initials(name: str) -> str:
    return "".join(w[0] for w in name.replace("&", " ").split() if w[0].isalnum()).upper()[:4] or "DEMO"


def find_or_create_product(db, cats, key, counts) -> Product:
    name, brand, unit, cat, _desc, _img = PRODUCTS[key]
    p = db.scalar(select(Product).where(
        func.lower(Product.name) == name.lower(),
        func.lower(func.coalesce(Product.brand, "")) == (brand or "").lower(),
        func.lower(func.coalesce(Product.unit, "")) == unit.lower(),
        Product.variant.is_(None)).order_by(Product.id).limit(1))
    nk = normalized_key(name, brand, unit, None)
    p = p or db.scalar(select(Product).where(Product.normalized_key == nk))
    if p:
        return p
    if (name.lower(), (brand or "").lower()) in PHOTO_SQL_PAIRS:
        raise SystemExit(f"Refusing to create a second '{name}' ({brand}): it would break set_product_photos.sql")
    p = Product(name=name, brand=brand, unit=unit, category_id=cats[cat].id, normalized_key=nk)
    db.add(p)
    db.flush()
    counts["products"] += 1
    return p


def add_listing(db, store, biz, product, prefix, price, stock, description, image_url, now, counts) -> None:
    """One store listing + its inventory row, unless the store already sells this product."""
    if db.scalar(select(StoreProduct.id).where(StoreProduct.store_id == store.id, StoreProduct.product_id == product.id)):
        counts["skipped"] += 1
        return
    sku = f"{prefix}-{product.id:05d}"
    sp = StoreProduct(store_id=store.id, business_id=biz.id, product_id=product.id, sku=sku, price=Decimal(price),
                      description=description, image_url=image_url, status="active", review_status="approved",
                      reviewed_at=now, available_quantity=stock, low_stock_threshold=5, inventory_updated_at=now)
    db.add(sp)
    db.flush()
    inv = StoreInventory(store_product_id=sp.id, store_id=store.id, business_id=biz.id, product_name=product.name,
                         sku=sku, available_quantity=stock, reserved_quantity=0, low_stock_threshold=5)
    db.add(inv)
    db.flush()
    db.add(InventoryMovement(inventory_id=inv.id, store_id=store.id, movement_type="stock_in", quantity=stock,
                             available_after=stock, reserved_after=0, reason="sample stock (demo)", created_at=now))
    counts["listings"] += 1


def find_or_create_collected(db, cats, it, counts):
    """Catalog product for one collected item: matched by barcode, then by brand/name/unit."""
    p = db.scalar(select(Product).where(Product.barcode == it["barcode"]).order_by(Product.id).limit(1))
    p = p or db.scalar(select(Product).where(
        func.lower(Product.name) == it["name"].lower(),
        func.lower(func.coalesce(Product.brand, "")) == it["brand"].lower(),
        func.lower(func.coalesce(Product.unit, "")) == it["unit"].lower()).order_by(Product.id).limit(1))
    if p:
        return p
    if (it["name"].lower(), it["brand"].lower()) in PHOTO_SQL_PAIRS:
        return None  # a second product with this pair would stop set_product_photos.sql
    p = Product(name=it["name"], brand=it["brand"], unit=it["unit"], barcode=it["barcode"],
                category_id=cats[it["category"]].id,
                normalized_key=normalized_key(it["name"], it["brand"], it["unit"], it["barcode"]))
    db.add(p)
    db.flush()
    counts["products"] += 1
    return p


def main() -> None:
    now = datetime.now(timezone.utc)
    db = SessionLocal()
    counts = dict(accounts=0, stores=0, products=0, listings=0, skipped=0, skipped_photo_sql=0)
    placed = {}
    try:
        cats = {}
        for *_x, cat, _d, _i in PRODUCTS.values():
            c = db.scalar(select(Category).where(Category.name == cat))
            if c is None:
                raise SystemExit(f"Category '{cat}' not found; create it in Admin > Categories first.")
            cats[cat] = c
        plan = db.scalar(select(SubscriptionPlan).where(SubscriptionPlan.code == "basic"))
        pw = hash_password(PASSWORD)

        for email, sname, bcat, street, address in STORES:
            user = db.scalar(select(User).where(User.email == email))
            if user is None:
                user = User(email=email, password_hash=pw, full_name="Demo Account", role="owner", status="active")
                db.add(user)
                db.flush()
                counts["accounts"] += 1
            biz = db.scalar(select(Business).where(Business.owner_user_id == user.id))
            if biz is None:
                biz = Business(owner_user_id=user.id, name=sname, category=bcat, description=ABOUT, email=email,
                               contact_number="Not provided (demo)", status="approved", reviewed_at=now,
                               supporting_info="Demo data for a presentation; not a verified partner.")
                db.add(biz)
                db.flush()
            if plan and db.scalar(select(Subscription.id).where(Subscription.business_id == biz.id)) is None:
                start_subscription(db, biz, plan, status="trial")  # same free trial a new registration gets
            store = db.scalar(select(Store).where(Store.business_id == biz.id, Store.name == sname))
            if store is None:
                store = Store(business_id=biz.id, name=sname, address=address, city="Naval", street=street,
                              barangay=None, phone=None, opening_hours=None, offers_delivery=True,
                              offers_pickup=True, status="active", review_status="approved")
                db.add(store)
                db.flush()
                counts["stores"] += 1
            if db.get(StoreDirectory, store.id) is None:
                db.add(StoreDirectory(store_id=store.id, business_id=biz.id, business_name=biz.name,
                                      business_category=biz.category, name=store.name, address=store.address,
                                      city=store.city, barangay=None, business_status=biz.status,
                                      store_status=store.status, offers_delivery=store.offers_delivery,
                                      offers_pickup=store.offers_pickup, is_demo=False, review_status="approved",
                                      synced_at=now))
                db.flush()

            placed[sname] = (store, biz)
            prefix = initials(sname)
            for key, price, stock in STOCK[sname]:
                product = find_or_create_product(db, cats, key, counts)
                _n, _b, _u, _c, desc, img = PRODUCTS[key]
                add_listing(db, store, biz, product, prefix, price, stock, f"{desc} {SAMPLE}",
                            IMG + img if img else None, now, counts)

        # ---- products from the collected photo set (scripts/collected_products.json), if present
        if COLLECTED.exists():
            all_cats = {c.name: c for c in db.scalars(select(Category))}
            for it in json.loads(COLLECTED.read_text(encoding="utf-8")):
                product = find_or_create_collected(db, all_cats, it, counts)
                if product is None:
                    counts["skipped_photo_sql"] += 1
                    continue
                stock = 15 + (product.id % 4) * 5  # 15, 20, 25 or 30
                desc = (f"{it['brand']} {it['name']}" + (f", {it['unit']}" if it["unit"] != "1 pack" else "") +
                        f". Reference photo from Open Food Facts. {SAMPLE}")
                for sname in it["stores"]:
                    store, biz = placed[sname]
                    add_listing(db, store, biz, product, initials(sname), it["price"], stock, desc, it["image"], now, counts)
        db.commit()
    finally:
        db.close()
    print(f"Added {counts['accounts']} demo accounts, {counts['stores']} stores, {counts['products']} new catalog "
          f"products and {counts['listings']} store listings. Already present (left unchanged): {counts['skipped']}.")
    if counts["skipped_photo_sql"]:
        print(f"Collected items skipped (name/brand already used by set_product_photos.sql): {counts['skipped_photo_sql']}")
    no_photo = sorted({PRODUCTS[k][0] for rows in STOCK.values() for k, _p, _s in rows if not PRODUCTS[k][5]})
    print(f"Products showing 'Photo coming soon' ({len(no_photo)}): {', '.join(no_photo)}")


if __name__ == "__main__":
    main()

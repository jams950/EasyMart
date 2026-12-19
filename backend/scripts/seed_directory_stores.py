"""Turn the approved Biliran directory listings into demo EasyMart stores with sample products.

    docker compose run --rm -v ./backend/scripts:/app/scripts migrate python -m scripts.seed_directory_stores

Same approach as scripts/seed_naval_stores.py, for every approved directory listing (identity.directory_listings)
that is not yet linked to an EasyMart store:
* one demo owner account, business, store (in the listing's municipality and barangay) and free trial;
* the listing is linked to the new store, so the Store Directory shows it once, with the listing's map pin;
* sample products chosen by the kind of shop (from the listing's category and its OpenStreetMap shop tag),
  at sample prices and stock. Grocery-type items reuse catalog products that already have a photo; other
  items are generic products that show "Photo coming soon".

These are real places, but NOT EasyMart partners: descriptions and every listing say the products and prices
are samples. No ratings, reviews, sold counts, phone numbers or opening hours are added.

Safe to run more than once: listings already linked are skipped, and rows are looked up before they are created.
Never deletes or overwrites anything. To hide them all later:
    UPDATE identity.businesses SET is_demo = true WHERE email LIKE 'demo-dir-%@example.com';
    UPDATE catalog.store_directory SET is_demo = true WHERE business_id IN
      (SELECT id FROM identity.businesses WHERE email LIKE 'demo-dir-%@example.com');
"""
import random
import re
import statistics
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import func, select

from shared.all_models import *  # noqa: F401,F403 (register metadata)
from shared.db import SessionLocal
from shared.security import hash_password
from services.identity_service.logic import start_subscription
from services.identity_service.models import Business, DirectoryListing, Store, Subscription, SubscriptionPlan, User
from services.catalog_service.models import Category, Product, StoreDirectory, StoreProduct
from services.catalog_service.routes import normalized_key
from scripts.seed_naval_stores import PHOTO_SQL_PAIRS, PRODUCTS as NAVAL_PRODUCTS, add_listing, initials

PASSWORD = "Demo@1234"
SAMPLE = "Sample item and price."
ABOUT = ("Demo listing for a presentation. This store is not yet an EasyMart partner: products and prices "
         "shown are samples. Delivery and pickup: ask the store.")
IMG = "/product-images/"

# New categories, only for kinds of shop the catalog had no category for. (name, slug, icon, description)
NEW_CATEGORIES = [
    ("Bread & Bakery", "bread-bakery", "croissant", "Bread, pastries and baked goods."),
    ("Motorcycle & Parts", "motorcycle-parts", "bike", "Motorcycle parts, accessories and oils."),
    ("Mobile & Accessories", "mobile-accessories", "smartphone", "Phone accessories and load."),
    ("Eyewear", "eyewear", "glasses", "Eyeglasses and eye care."),
    ("Religious Items", "religious-items", "church", "Rosaries, candles and devotional items."),
    ("Gifts & Local Products", "gifts-local-products", "gift", "Local delicacies and souvenirs."),
]

# Generic items for shop kinds without photographed catalog products: key -> (name, unit, category, description, price)
GENERIC = {
    # bakery
    "pandesal": ("Pandesal", "10 pieces", "Bread & Bakery", "Soft bread rolls, ten pieces.", 30),
    "ensaymada": ("Ensaymada", "1 piece", "Bread & Bakery", "Sweet buttered bread with sugar and cheese.", 25),
    "monay": ("Monay", "1 piece", "Bread & Bakery", "Dense, slightly sweet bread roll.", 10),
    "spanish_bread": ("Spanish Bread", "1 piece", "Bread & Bakery", "Rolled bread with a sweet buttery filling.", 8),
    "cheese_bread": ("Cheese Bread", "1 piece", "Bread & Bakery", "Soft bread with cheese.", 10),
    "pianono": ("Pianono", "1 roll", "Bread & Bakery", "Chiffon roll cake with filling.", 45),
    "cake_slice": ("Chocolate Cake Slice", "1 slice", "Bread & Bakery", "One slice of chocolate cake.", 40),
    # water refilling
    "water_refill": ("Purified Water Refill", "1 gallon", "Beverages", "Purified drinking water, refill of your own 5-gallon container.", 30),
    "water_slim": ("Purified Water with Container", "1 gallon", "Beverages", "Purified drinking water in a new 5-gallon slim container.", 250),
    "water_round": ("Purified Water Round Container", "1 gallon", "Beverages", "Purified drinking water in a new round container with faucet.", 300),
    # clothing and footwear
    "tshirt": ("Plain T-Shirt", "1 piece", "Men's Clothing", "Cotton round-neck t-shirt.", 180),
    "polo": ("Polo Shirt", "1 piece", "Men's Clothing", "Collared cotton polo shirt.", 350),
    "shorts": ("Board Shorts", "1 piece", "Men's Clothing", "Quick-dry board shorts.", 250),
    "blouse": ("Blouse", "1 piece", "Women's Clothing", "Casual short-sleeved blouse.", 280),
    "leggings": ("Leggings", "1 piece", "Women's Clothing", "Stretch cotton leggings.", 200),
    "dress": ("Casual Dress", "1 piece", "Women's Clothing", "Knee-length casual dress.", 450),
    "slippers": ("Rubber Slippers", "1 pair", "Footwear", "Everyday rubber slippers.", 120),
    "sandals": ("Sandals", "1 pair", "Footwear", "Strap sandals.", 350),
    "school_shoes": ("School Shoes", "1 pair", "Footwear", "Black leather-look school shoes.", 650),
    "rubber_shoes": ("Rubber Shoes", "1 pair", "Footwear", "Lace-up rubber shoes for sports.", 900),
    # mobile phones
    "charger": ("Phone Charger", "1 piece", "Mobile & Accessories", "USB wall charger with cable.", 250),
    "usb_cable": ("USB Charging Cable", "1 piece", "Mobile & Accessories", "USB charging cable, 1 metre.", 120),
    "earphones": ("Earphones", "1 piece", "Mobile & Accessories", "Wired earphones with microphone.", 150),
    "phone_case": ("Phone Case", "1 piece", "Mobile & Accessories", "Soft protective phone case.", 150),
    "screen_protector": ("Tempered Glass Screen Protector", "1 piece", "Mobile & Accessories", "Tempered glass screen protector.", 100),
    "power_bank": ("Power Bank", "1 piece", "Mobile & Accessories", "10,000 mAh power bank.", 650),
    # motorcycles
    "engine_oil": ("Motorcycle Engine Oil", "1 L", "Motorcycle & Parts", "4T motorcycle engine oil, one litre.", 280),
    "helmet": ("Motorcycle Helmet", "1 piece", "Motorcycle & Parts", "Full-face motorcycle helmet.", 1500),
    "spark_plug": ("Spark Plug", "1 piece", "Motorcycle & Parts", "Motorcycle spark plug.", 120),
    "brake_shoe": ("Brake Shoe Set", "1 set", "Motorcycle & Parts", "Rear brake shoe set.", 250),
    "drive_chain": ("Drive Chain", "1 piece", "Motorcycle & Parts", "Motorcycle drive chain.", 550),
    "moto_tire": ("Motorcycle Tire", "1 piece", "Motorcycle & Parts", "Motorcycle tire, 17-inch.", 1200),
    # optical
    "reading_glasses": ("Reading Glasses", "1 piece", "Eyewear", "Ready-made reading glasses.", 350),
    "sunglasses": ("Sunglasses", "1 piece", "Eyewear", "UV-protection sunglasses.", 450),
    "eyeglass_case": ("Eyeglass Case", "1 piece", "Eyewear", "Hard eyeglass case.", 150),
    "lens_cleaner": ("Lens Cleaning Solution", "1 bottle", "Eyewear", "Lens cleaning spray with cloth.", 120),
    # religious
    "rosary": ("Rosary", "1 piece", "Religious Items", "Wooden bead rosary.", 80),
    "candle": ("Prayer Candles", "1 pack", "Religious Items", "White prayer candles, one pack.", 60),
    "prayer_book": ("Prayer Book", "1 piece", "Religious Items", "Pocket prayer book.", 120),
    "holy_card": ("Holy Cards", "1 pack", "Religious Items", "Assorted holy cards, one pack.", 50),
    "statue": ("Small Religious Statue", "1 piece", "Religious Items", "Small resin religious statue.", 450),
    # school and office
    "notebook": ("Notebook", "1 piece", "School Supplies", "Spiral notebook, 80 leaves.", 35),
    "ballpen": ("Ballpen", "1 piece", "School Supplies", "Black ballpen.", 12),
    "pencil": ("Pencil", "1 piece", "School Supplies", "No. 2 pencil.", 10),
    "crayons": ("Crayons", "1 box", "School Supplies", "Crayons, 16 colours.", 55),
    "bond_paper": ("Bond Paper", "1 ream", "Office Supplies", "Short bond paper, one ream.", 250),
    "folder": ("Folder", "1 piece", "Office Supplies", "Long folder.", 10),
    "stapler": ("Stapler", "1 piece", "Office Supplies", "Desk stapler.", 150),
    # gifts and local products
    "banana_chips": ("Banana Chips", "1 pack", "Gifts & Local Products", "Sweet banana chips, one pack.", 60),
    "coco_jam": ("Coconut Jam", "1 jar", "Gifts & Local Products", "Coconut jam, one jar.", 120),
    "dried_fish": ("Dried Fish", "1 pack", "Gifts & Local Products", "Sun-dried fish, one pack.", 150),
    "woven_bag": ("Native Woven Bag", "1 piece", "Gifts & Local Products", "Hand-woven native bag.", 350),
    "keychain": ("Souvenir Keychain", "1 piece", "Gifts & Local Products", "Souvenir keychain.", 50),
}

# Shop kind -> (business category label, basket). A basket is a list of item specs:
#   ("naval", key, price) - item from seed_naval_stores.PRODUCTS; ("gen", key) - GENERIC item;
#   ("photo", [catalog categories], how many) - random catalog products that already have a photo.
GROCERY_CATS = ["Snacks", "Beverages", "Canned Goods", "Condiments & Cooking", "Personal Care", "Household Cleaning",
                "Dairy & Eggs", "Rice & Grains", "Frozen Foods"]
MARKET = [("naval", k, p) for k, p in [("bangus", 200), ("tilapia", 140), ("shrimp", 450), ("squid", 300), ("crab", 400),
          ("porkchop", 320), ("tomato", 80), ("potato", 90), ("onion", 140), ("garlic", 160), ("cabbage", 70),
          ("carrots", 90), ("eggplant", 80), ("mango", 150), ("banana", 80), ("pineapple", 80), ("papaya", 60)]]
MEAT = [("naval", k, p) for k, p in [("porkchop", 320), ("porkbelly", 350), ("beef", 450), ("groundmeat", 300), ("groundpork", 290)]]
KINDS = {
    "supermarket": ("Supermarket", [("naval", "rice", 55), ("naval", "eggs", 100), ("photo", GROCERY_CATS, 70)]),
    "mall": ("Department Store", [("naval", "plates", 200), ("naval", "glasses", 150), ("naval", "pot", 500),
                                  ("naval", "containers", 150), ("photo", GROCERY_CATS, 50)]),
    "grocery": ("Grocery", [("naval", "rice", 56), ("naval", "eggs", 105), ("photo", GROCERY_CATS, 26)]),
    "general_merchandise": ("General Merchandise", [("naval", "rice", 56), ("naval", "plates", 210), ("naval", "containers", 155),
                                                    ("photo", GROCERY_CATS, 22)]),
    "public_market": ("Public Market", MARKET),
    "fish_market": ("Public Market", [x for x in MARKET if x[1] in ("bangus", "tilapia", "shrimp", "squid", "crab")]),
    "pharmacy": ("Pharmacy", [("naval", "water", 20), ("photo", ["Personal Care"], 22)]),
    "hardware": ("Hardware", [("naval", k, p) for k, p in [("paint", 800), ("brush", 60), ("hammer", 350), ("bulb", 100),
                                                         ("faucet", 300), ("pvc", 150)]]),
    "bakery": ("Bakery", [("gen", k) for k in ["pandesal", "ensaymada", "monay", "spanish_bread", "cheese_bread", "pianono",
                                               "cake_slice"]] + [("naval", "bread", 70), ("naval", "coffee", 250)]),
    "butcher": ("Meat Shop", MEAT + [("naval", "eggs", 100)]),
    "water": ("Water Refilling Station", [("gen", "water_refill"), ("gen", "water_slim"), ("gen", "water_round"), ("naval", "water", 20)]),
    "clothes": ("Clothing", [("gen", k) for k in ["tshirt", "polo", "shorts", "blouse", "leggings", "dress", "slippers"]]),
    "shoes": ("Footwear & Apparel", [("gen", k) for k in ["slippers", "sandals", "school_shoes", "rubber_shoes", "tshirt", "polo"]]),
    "mobile_phone": ("Mobile Phones & Accessories", [("gen", k) for k in ["charger", "usb_cable", "earphones", "phone_case",
                                                                          "screen_protector", "power_bank"]]),
    "motorcycle": ("Motorcycles & Parts", [("gen", k) for k in ["engine_oil", "helmet", "spark_plug", "brake_shoe", "drive_chain", "moto_tire"]]),
    "optician": ("Optical Shop", [("gen", k) for k in ["reading_glasses", "sunglasses", "eyeglass_case", "lens_cleaner"]]),
    "religion": ("Religious Supplies", [("gen", k) for k in ["rosary", "candle", "prayer_book", "holy_card", "statue"]]),
    "stationery": ("School & Office Supplies", [("gen", k) for k in ["notebook", "ballpen", "pencil", "crayons", "bond_paper",
                                                                     "folder", "stapler"]]),
    "gift": ("Gifts & Local Products", [("gen", k) for k in ["banana_chips", "coco_jam", "dried_fish", "woven_bag", "keychain"]]),
}
# Listings whose OSM tag is not specific ("shop=yes") but whose name says what they sell.
NAME_KIND = {"Ave Maria Religious Supply": "religion"}


def shop_kind(x: DirectoryListing) -> str:
    if x.name in NAME_KIND:
        return NAME_KIND[x.name]
    if x.name == "Fish Market":
        return "fish_market"
    if x.category != "other":
        return x.category
    tag = re.search(r"shop=([a-z_]+)", x.remarks or "")
    kind = tag.group(1) if tag else None
    if kind not in KINDS:
        raise SystemExit(f"Don't know what '{x.name}' (listing {x.id}, shop={kind}) sells; add it to NAME_KIND or KINDS.")
    return kind


def photo_pool(db) -> dict:
    """Catalog products that a real (non-benchmark) store already sells with a photo: category -> [(product, image, median price)]."""
    rows = db.execute(select(StoreProduct.product_id, StoreProduct.image_url, StoreProduct.price, Category.name)
                      .join(Product, Product.id == StoreProduct.product_id).join(Category, Category.id == Product.category_id)
                      .join(Business, Business.id == StoreProduct.business_id)
                      .where(StoreProduct.image_url.is_not(None), Business.is_benchmark.is_(False))).all()
    by_product: dict[int, list] = {}
    for pid, img, price, cat in rows:
        by_product.setdefault(pid, [img, cat, []])[2].append(float(price))
    pool: dict[str, list] = {}
    for pid, (img, cat, prices) in sorted(by_product.items()):
        pool.setdefault(cat, []).append((pid, img, statistics.median(prices)))
    return pool


def find_or_create(db, cats, name, brand, unit, cat, counts) -> Product:
    p = db.scalar(select(Product).where(func.lower(Product.name) == name.lower(),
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


def main() -> None:
    now = datetime.now(timezone.utc)
    db = SessionLocal()
    counts = dict(accounts=0, stores=0, products=0, listings=0, skipped=0, categories=0)
    try:
        for name, slug, icon, desc in NEW_CATEGORIES:
            if db.scalar(select(Category.id).where(Category.name == name)) is None:
                db.add(Category(name=name, slug=slug, icon=icon, description=desc))
                counts["categories"] += 1
        db.flush()
        cats = {c.name: c for c in db.scalars(select(Category))}
        pool = photo_pool(db)
        plan = db.scalar(select(SubscriptionPlan).where(SubscriptionPlan.code == "basic"))
        pw = hash_password(PASSWORD)
        listings = db.scalars(select(DirectoryListing).where(DirectoryListing.review_status == "approved",
                                                             DirectoryListing.linked_store_id.is_(None),
                                                             DirectoryListing.operating_status != "permanently_closed")
                              .order_by(DirectoryListing.id)).all()
        for x in listings:
            kind = shop_kind(x)
            label, basket = KINDS[kind]
            email = f"demo-dir-{x.id}@example.com"
            user = db.scalar(select(User).where(User.email == email))
            if user is None:
                user = User(email=email, password_hash=pw, full_name="Demo Account", role="owner", status="active")
                db.add(user)
                db.flush()
                counts["accounts"] += 1
            biz = db.scalar(select(Business).where(Business.owner_user_id == user.id))
            if biz is None:
                biz = Business(owner_user_id=user.id, name=x.name, category=label, description=ABOUT, email=email,
                               contact_number="Not provided (demo)", status="approved", reviewed_at=now,
                               supporting_info=f"Demo data for a presentation; not a verified partner. From directory listing {x.id}.")
                db.add(biz)
                db.flush()
            if plan and db.scalar(select(Subscription.id).where(Subscription.business_id == biz.id)) is None:
                start_subscription(db, biz, plan, status="trial")
            store = db.scalar(select(Store).where(Store.business_id == biz.id, Store.name == x.name))
            if store is None:
                store = Store(business_id=biz.id, name=x.name, address=x.address, city=x.municipality, street=None,
                              barangay=x.barangay, phone=None, opening_hours=None, offers_delivery=True, offers_pickup=True,
                              status="active", review_status="approved")
                db.add(store)
                db.flush()
                counts["stores"] += 1
            if db.get(StoreDirectory, store.id) is None:
                db.add(StoreDirectory(store_id=store.id, business_id=biz.id, business_name=biz.name, business_category=label,
                                      name=store.name, address=store.address, city=store.city, barangay=store.barangay,
                                      business_status=biz.status, store_status=store.status, offers_delivery=True,
                                      offers_pickup=True, is_demo=False, review_status="approved", synced_at=now))
                db.flush()
            x.linked_store_id = store.id

            rng = random.Random(x.id)  # same products and prices on every run
            # small shops a little dearer than supermarkets; every store a little different
            markup = {"supermarket": 1.0, "mall": 1.02}.get(kind, 1.06) + rng.choice([-0.02, 0, 0.02])
            prefix = initials(x.name)
            for spec in basket:
                if spec[0] == "naval":
                    _, key, base = spec
                    name, brand, unit, cat, desc, img = NAVAL_PRODUCTS[key]
                    product = find_or_create(db, cats, name, brand, unit, cat, counts)
                    price = round(base * (1 + rng.choice([-0.04, 0, 0.04])))
                    add_listing(db, store, biz, product, prefix, price, rng.randint(10, 60), f"{desc} {SAMPLE}",
                                IMG + img if img else None, now, counts)
                elif spec[0] == "gen":
                    name, unit, cat, desc, base = GENERIC[spec[1]]
                    product = find_or_create(db, cats, name, None, unit, cat, counts)
                    price = round(base * (1 + rng.choice([-0.05, 0, 0.05])))
                    add_listing(db, store, biz, product, prefix, price, rng.randint(5, 40), f"{desc} {SAMPLE}", None, now, counts)
                else:
                    _, wanted, n = spec
                    choices = [it for c in wanted for it in pool.get(c, [])]
                    for pid, img, median in rng.sample(choices, min(n, len(choices))):
                        product = db.get(Product, pid)
                        price = max(1, round(median * markup))
                        ref = " Reference photo from Open Food Facts." if "/collected/" in img else ""
                        desc = f"{' '.join(filter(None, [product.brand, product.name]))}, {product.unit}.{ref} {SAMPLE}"
                        add_listing(db, store, biz, product, prefix, price, rng.randint(8, 50), desc, img, now, counts)
        db.commit()
    finally:
        db.close()
    print(f"Added {counts['categories']} categories, {counts['accounts']} demo accounts, {counts['stores']} stores, "
          f"{counts['products']} new catalog products and {counts['listings']} store listings "
          f"(already present, left unchanged: {counts['skipped']}).")


if __name__ == "__main__":
    main()

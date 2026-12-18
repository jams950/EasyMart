"""Seed realistic, clearly simulated demo data.

    python -m scripts.seed            # truncate service tables, then seed

All people, businesses, phone numbers and emails are fictional. All demo accounts use
the password  Demo@1234
"""
import random
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal

from sqlalchemy import text

from shared.all_models import *  # noqa: F401,F403 (register metadata)
from shared.db import SessionLocal, engine
from shared.platform_models import AuditLog, PlatformSetting
from shared.security import hash_password
from services.identity_service.models import (Business, Customer, Employee, Store, Subscription, SubscriptionInvoice,
                                              SubscriptionPlan, User)
from services.catalog_service.models import Category, Product, StoreDirectory, StoreProduct
from services.catalog_service.routes import normalized_key
from services.inventory_service.models import InventoryMovement, Reservation, StoreInventory
from services.order_service.models import Order, OrderItem, OrderStatusHistory, Payment
from services.order_service.logic import new_order_number
from services.analytics_service.models import Notification, SalesFact

random.seed(42)
NOW = datetime.now(timezone.utc)
PASSWORD = "Demo@1234"

PLANS = [
    dict(code="basic", name="Basic", monthly_price=Decimal("199"), sort_order=1, max_stores=1, max_employees=0,
         description="Get your store online.",
         features=["Product listings", "Basic inventory management", "Order management", "Business profile"]),
    dict(code="growth", name="Growth", monthly_price=Decimal("499"), sort_order=2, max_stores=1, max_employees=5,
         description="Grow with data and a team.",
         features=["All Basic features", "Sales analytics", "Employee accounts (up to 5)", "Inventory reports",
                   "Notifications"]),
    dict(code="pro", name="Business Pro", monthly_price=Decimal("999"), sort_order=3, max_stores=10, max_employees=50,
         description="Run multiple branches from one place.",
         features=["All Growth features", "Multi-store management (up to 10)", "Advanced analytics",
                   "Expanded business management"]),
]

CATEGORIES = [
    ("Rice & Grains", "wheat"), ("Canned Goods", "package"), ("Beverages", "cup-soda"), ("Snacks", "cookie"),
    ("Dairy & Eggs", "egg"), ("Condiments & Cooking", "chef-hat"), ("Fresh Produce", "carrot"),
    ("Frozen Foods", "snowflake"), ("Personal Care", "sparkles"), ("Household Cleaning", "spray-can"),
    ("Hand Tools", "hammer"), ("Electrical", "plug"), ("Plumbing", "wrench"), ("Paint & Supplies", "paintbrush"),
    ("School Supplies", "pencil"), ("Office Supplies", "paperclip"), ("Men's Clothing", "shirt"),
    ("Women's Clothing", "shirt"), ("Footwear", "footprints"), ("Kitchenware", "utensils"),
]

# (name, brand, unit, category, base price PHP, barcode)
P = [
    ("Jasmine Rice", "Dinorado", "5 kg", "Rice & Grains", 365), ("Well-Milled Rice", "Sinandomeng", "5 kg", "Rice & Grains", 290),
    ("Brown Rice", "Healthy Harvest", "2 kg", "Rice & Grains", 210), ("Rolled Oats", "Quaker", "800 g", "Rice & Grains", 185),
    ("Corned Beef", "Argentina", "260 g", "Canned Goods", 62), ("Sardines in Tomato Sauce", "Ligo", "155 g", "Canned Goods", 26),
    ("Tuna Flakes in Oil", "Century", "180 g", "Canned Goods", 42), ("Pork and Beans", "Hunt's", "230 g", "Canned Goods", 35),
    ("Luncheon Meat", "Purefoods", "340 g", "Canned Goods", 118), ("Evaporated Milk", "Alaska", "370 ml", "Dairy & Eggs", 44),
    ("Coca-Cola", "Coca-Cola", "1.5 L", "Beverages", 78), ("Sprite", "Coca-Cola", "1.5 L", "Beverages", 76),
    ("Royal Tru-Orange", "Royal", "1.5 L", "Beverages", 74), ("Bottled Water", "Absolute", "500 ml", "Beverages", 18),
    ("3-in-1 Coffee Mix", "Nescafe", "10 x 28 g", "Beverages", 92), ("Iced Tea Powder", "Nestea", "450 g", "Beverages", 125),
    ("Chocolate Malt Drink", "Milo", "1 kg", "Beverages", 395),
    ("Potato Chips", "Piattos", "85 g", "Snacks", 38), ("Corn Chips", "Chippy", "110 g", "Snacks", 34),
    ("Crackers", "SkyFlakes", "10 x 25 g", "Snacks", 62), ("Chocolate Wafer", "Cream-O", "10 pcs", "Snacks", 55),
    ("Fresh Eggs", "Bounty Fresh", "12 pcs", "Dairy & Eggs", 98), ("Fresh Milk", "Magnolia", "1 L", "Dairy & Eggs", 105),
    ("Cheese", "Eden", "165 g", "Dairy & Eggs", 58), ("Butter", "Anchor", "227 g", "Dairy & Eggs", 165),
    ("Soy Sauce", "Silver Swan", "1 L", "Condiments & Cooking", 52), ("Cane Vinegar", "Datu Puti", "1 L", "Condiments & Cooking", 45),
    ("Cooking Oil", "Baguio", "1 L", "Condiments & Cooking", 118), ("Fish Sauce", "Rufina", "750 ml", "Condiments & Cooking", 58),
    ("Iodized Salt", "Marca Piña", "1 kg", "Condiments & Cooking", 30), ("White Sugar", "Hermano", "1 kg", "Condiments & Cooking", 88),
    ("Banana Ketchup", "UFC", "550 g", "Condiments & Cooking", 54), ("Instant Pancit Canton", "Lucky Me!", "6 pcs", "Condiments & Cooking", 96),
    ("Red Onions", None, "1 kg", "Fresh Produce", 160), ("Garlic", None, "500 g", "Fresh Produce", 90),
    ("Tomatoes", None, "1 kg", "Fresh Produce", 80), ("Bananas (Lakatan)", None, "1 kg", "Fresh Produce", 95),
    ("Calamansi", None, "500 g", "Fresh Produce", 55),
    ("Chicken Hotdog", "Tender Juicy", "1 kg", "Frozen Foods", 225), ("Pork Longganisa", "Pampanga's Best", "500 g", "Frozen Foods", 185),
    ("Frozen Mixed Vegetables", "Magnolia", "500 g", "Frozen Foods", 120),
    ("Shampoo", "Sunsilk", "350 ml", "Personal Care", 195), ("Bath Soap", "Safeguard", "3 x 135 g", "Personal Care", 145),
    ("Toothpaste", "Colgate", "150 g", "Personal Care", 125), ("Deodorant", "Rexona", "50 ml", "Personal Care", 155),
    ("Laundry Detergent Powder", "Tide", "1 kg", "Household Cleaning", 185), ("Dishwashing Liquid", "Joy", "495 ml", "Household Cleaning", 98),
    ("Fabric Conditioner", "Downy", "1 L", "Household Cleaning", 165), ("Bleach", "Zonrox", "1 L", "Household Cleaning", 55),
    ("Claw Hammer", "Stanley", "16 oz", "Hand Tools", 545), ("Screwdriver Set", "Tactix", "6 pcs", "Hand Tools", 320),
    ("Measuring Tape", "Stanley", "5 m", "Hand Tools", 285), ("Adjustable Wrench", "Lotus", "10 in", "Hand Tools", 390),
    ("Pliers", "Tactix", "8 in", "Hand Tools", 260), ("Hacksaw", "Lotus", "12 in", "Hand Tools", 310),
    ("LED Bulb", "Firefly", "9 W", "Electrical", 95), ("Extension Cord", "Omni", "4 gang 3 m", "Electrical", 420),
    ("Electrical Tape", "Armak", "19 mm", "Electrical", 35), ("THHN Wire", "Phelps Dodge", "2.0 mm / 10 m", "Electrical", 560),
    ("PVC Pipe", "Neltex", "1/2 in x 3 m", "Plumbing", 145), ("Teflon Tape", "Generic", "12 mm", "Plumbing", 18),
    ("Faucet", "Hardin", "1/2 in", "Plumbing", 280), ("Pipe Wrench", "Lotus", "14 in", "Plumbing", 495),
    ("Latex Paint White", "Boysen", "4 L", "Paint & Supplies", 895), ("Paint Brush", "Tibo", "2 in", "Paint & Supplies", 65),
    ("Paint Roller", "Tibo", "7 in", "Paint & Supplies", 145), ("Paint Thinner", "Boysen", "1 L", "Paint & Supplies", 175),
    ("Spiral Notebook", "Corona", "80 leaves", "School Supplies", 45), ("Ballpen Black", "Panda", "12 pcs", "School Supplies", 96),
    ("Pencil No. 2", "Mongol", "12 pcs", "School Supplies", 120), ("Crayons", "Crayola", "16 colors", "School Supplies", 85),
    ("Yellow Pad Paper", "Veco", "80 leaves", "School Supplies", 55), ("Scientific Calculator", "Casio", "fx-991ES", "School Supplies", 1250),
    ("School Backpack", "Jansport", "Standard", "School Supplies", 1890),
    ("Bond Paper A4", "Hard Copy", "500 sheets", "Office Supplies", 285), ("Stapler", "Max", "HD-10", "Office Supplies", 165),
    ("Folders Long", "Veco", "10 pcs", "Office Supplies", 75), ("Correction Tape", "Plus", "5 mm", "Office Supplies", 45),
    ("Sticky Notes", "Post-it", "3x3 in", "Office Supplies", 95),
    ("Plain Cotton T-Shirt", "Bench", "M", "Men's Clothing", 399), ("Polo Shirt", "Penshoppe", "L", "Men's Clothing", 699),
    ("Denim Jeans", "Levi's", "32", "Men's Clothing", 2499), ("Barong Tagalog", "Kultura", "M", "Men's Clothing", 2850),
    ("Floral Blouse", "Kultura", "S", "Women's Clothing", 549), ("Maxi Dress", "Penshoppe", "M", "Women's Clothing", 1199),
    ("Filipiniana Top", "Kultura", "M", "Women's Clothing", 1650), ("Leggings", "Bench", "Free size", "Women's Clothing", 299),
    ("Rubber Slippers", "Havaianas", "Size 9", "Footwear", 950), ("School Shoes", "Gibi", "Size 7", "Footwear", 1299),
    ("Running Shoes", "World Balance", "Size 9", "Footwear", 1899),
    ("Binagol", "Homemade", "1 pc", "Snacks", 65), ("Moron Rice Cake", "Homemade", "6 pcs", "Snacks", 60),
    ("Fresh Bangus", None, "1 kg", "Frozen Foods", 220), ("Dried Danggit", None, "250 g", "Condiments & Cooking", 180),
    ("Rice Cooker", "Hanabishi", "1 L", "Kitchenware", 1150), ("Non-stick Frying Pan", "Tefal", "24 cm", "Kitchenware", 895),
    ("Plastic Food Container Set", "Lock&Lock", "3 pcs", "Kitchenware", 450), ("Kitchen Knife", "Tramontina", "8 in", "Kitchenware", 299),
]

CATS_BY_BIZ = {
    "Grocery": ["Rice & Grains", "Canned Goods", "Beverages", "Snacks", "Dairy & Eggs", "Condiments & Cooking",
                "Fresh Produce", "Frozen Foods", "Personal Care", "Household Cleaning"],
    "Convenience": ["Canned Goods", "Beverages", "Snacks", "Dairy & Eggs", "Personal Care", "Condiments & Cooking",
                    "Frozen Foods"],
    "Hardware": ["Hand Tools", "Electrical", "Plumbing", "Paint & Supplies"],
    "Clothing": ["Men's Clothing", "Women's Clothing", "Footwear"],
    "School & Office Supplies": ["School Supplies", "Office Supplies"],
    "General Merchandise": ["Household Cleaning", "Kitchenware", "Personal Care", "Snacks", "Beverages", "Electrical",
                            "School Supplies", "Footwear"],
}

# name, category, owner, email-domain, city, address, status, plan, stores(extra), description
# All businesses and people are fictional; locations are real barangays of Naval and Almeria, Biliran.
BUSINESSES = [
    ("Lola Inday's Grocery", "Grocery", "Remedios Villanueva", "lolainday", "Naval",
     "Purok 2, Brgy. Larrazabal, Naval, Biliran", "approved", "growth", [],
     "Family-run neighborhood grocery since 1998, known for fresh produce, local delicacies and fair prices."),
    ("Biliran Bay Mart", "Convenience", "Ramon Dela Cruz", "biliranbaymart", "Naval",
     "Brgy. Padre Inocentes Garcia (Poblacion), Naval, Biliran", "approved", "pro",
     [("Biliran Bay Mart - Caraycaray", "Naval", "Brgy. Caraycaray, Naval, Biliran")],
     "24-hour convenience stores serving BiPSU students, commuters and night-shift workers."),
    ("Naval Bayanihan Hardware", "Hardware", "Eduardo Santos", "navalhardware", "Naval",
     "Brgy. Calumpang, Naval, Biliran", "approved", "growth", [],
     "Construction, electrical and plumbing supplies with friendly expert advice."),
    ("Tindahan ni Manong Lito", "General Merchandise", "Lito Ramos", "tindahanlito", "Naval",
     "Purok 3, Brgy. Atipolo, Naval, Biliran", "approved", "basic", [],
     "Your friendly sari-sari store for daily essentials and household items."),
    ("Eskwela School & Office Supplies", "School & Office Supplies", "Grace Mendoza", "eskwela", "Naval",
     "Near BiPSU main campus, Brgy. Padre Inocentes Garcia (Poblacion), Naval, Biliran", "approved", "growth", [],
     "School and office supplies at student-friendly prices, a short walk from BiPSU."),
    ("Biliran Threads", "Clothing", "Bea Aquino", "biliranthreads", "Naval",
     "Naval public market area, Brgy. Padre Inocentes Garcia (Poblacion), Naval, Biliran", "approved", "basic", [],
     "Everyday wear, school shoes and locally made Filipiniana."),
    ("FreshCatch Grocery", "Grocery", "Antonio Lim", "freshcatch", "Naval", "Brgy. Capi\u00f1ahan, Naval, Biliran",
     "approved", "pro", [("FreshCatch Grocery - Almeria", "Almeria", "Poblacion, Almeria, Biliran")],
     "Community grocery with farm-direct produce and fresh fish from Biliran waters."),
    ("Sunrise Bakery & Mini Mart", "Convenience", "Carmela Reyes", "sunrisemart", "Naval",
     "Brgy. Talustusan, Naval, Biliran", "pending", "basic", [], "Bakery and mini mart opening soon in Talustusan."),
    ("QuickFix Tools", "Hardware", "Mark Tan", "quickfix", "Biliran", "San Roque (Poblacion), Biliran, Biliran",
     "rejected", "basic", [], "Power tools reseller."),
    ("Naval Gadget Corner", "General Merchandise", "Paolo Garcia", "navalgadget", "Naval",
     "Brgy. Larrazabal, Naval, Biliran", "suspended", "growth", [], "Accessories and household gadgets."),
]

CUSTOMERS = [("Juan Dela Cruz", "juan", "Naval"), ("Maria Santos", "maria", "Naval"), ("Jose Rizal Bautista", "jose", "Almeria"),
             ("Ana Reyes", "ana", "Naval"), ("Miguel Torres", "miguel", "Kawayan"), ("Sofia Navarro", "sofia", "Naval"),
             ("Carlo Mercado", "carlo", "Naval"), ("Isabel Cruz", "isabel", "Biliran"), ("Rafael Gomez", "rafael", "Naval"),
             ("Patricia Lopez", "patricia", "Caibiran"), ("Daniel Fernandez", "daniel", "Naval"), ("Kristine Ocampo", "kristine", "Almeria")]

BARANGAYS = {"Naval": ["Calumpang", "Larrazabal", "Caraycaray", "Atipolo", "Capi\u00f1ahan", "Talustusan",
                       "Padre Inocentes Garcia (Poblacion)"],
             "Almeria": ["Poblacion", "Pili", "Caucab"], "Kawayan": ["Ungale"], "Biliran": ["San Roque (Poblacion)"],
             "Caibiran": ["Poblacion"]}

TABLES = [
    "analytics.notifications", "analytics.sales_facts", "orders.payments", "orders.order_status_history",
    "orders.order_items", "orders.orders", "orders.cart_items", "orders.carts", "inventory.reservations",
    "inventory.inventory_movements", "inventory.store_inventory", "catalog.store_products", "catalog.products",
    "catalog.store_directory", "catalog.categories", "identity.subscription_invoices", "identity.subscriptions",
    "identity.employees", "identity.customers", "identity.stores", "identity.businesses", "identity.subscription_plans",
    "identity.contact_messages", "identity.users", "platform.event_outbox", "platform.processed_events",
    "platform.audit_logs", "platform.settings",
]


def slug(s: str) -> str:
    return "".join(c for c in s.lower() if c.isalnum())


def main() -> None:
    with engine.begin() as conn:
        conn.execute(text(f"TRUNCATE {', '.join(TABLES)} RESTART IDENTITY CASCADE"))
    pw = hash_password(PASSWORD)
    db = SessionLocal()

    plans = {}
    for p in PLANS:
        plans[p["code"]] = SubscriptionPlan(**p)
        db.add(plans[p["code"]])
    cats = {}
    for name, icon in CATEGORIES:
        cats[name] = Category(name=name, slug=slug(name), icon=icon)
        db.add(cats[name])
    db.add(User(email="admin@stocksync.ph", password_hash=pw, full_name="Platform Administrator", role="admin",
                phone="+63 917 000 0001"))
    db.flush()

    products = {}
    for i, (name, brand, unit, cat, price) in enumerate(P):
        barcode = f"48{i:011d}"
        pr = Product(name=name, brand=brand, unit=unit, barcode=barcode, category_id=cats[cat].id,
                     normalized_key=normalized_key(name, brand, unit, barcode))
        products[name] = (pr, price, cat)
        db.add(pr)

    customers = []
    for full, handle, city in CUSTOMERS:
        u = User(email=f"{handle}@example.com", password_hash=pw, full_name=full, role="customer",
                 phone=f"+63 9{random.randint(10, 99)} {random.randint(100, 999)} {random.randint(1000, 9999)}",
                 created_at=NOW - timedelta(days=random.randint(30, 120)))
        db.add(u)
        db.flush()
        db.add(Customer(user_id=u.id, city=city, default_address=f"Purok {random.randint(1, 7)}, Brgy. {random.choice(BARANGAYS[city])}, {city}, Biliran"))
        customers.append(u)

    all_stores: list[tuple[Store, Business]] = []
    for idx, (bname, bcat, owner, dom, city, addr, status, plan_code, extra, desc) in enumerate(BUSINESSES):
        created = NOW - timedelta(days=150 - idx * 9)
        ou = User(email=f"owner@{dom}.ph", password_hash=pw, full_name=owner, role="owner",
                  phone=f"+63 917 {100 + idx:03d} {2000 + idx:04d}", created_at=created,
                  status="active")
        db.add(ou)
        db.flush()
        # These businesses are invented for demos: is_demo keeps them off the public marketplace.
        biz = Business(owner_user_id=ou.id, name=bname, category=bcat, description=desc, email=f"hello@{dom}.ph", is_demo=True,
                       contact_number=ou.phone, status=status, created_at=created,
                       reviewed_at=created + timedelta(days=1) if status != "pending" else None,
                       status_reason={"rejected": "Could not verify business permit. Please resubmit with a valid DTI registration.",
                                      "suspended": "Multiple customer complaints about unfulfilled orders under review."}.get(status))
        db.add(biz)
        db.flush()
        stores = [Store(business_id=biz.id, name=bname, address=addr, city=city, phone=ou.phone,
                        opening_hours="7:00 AM - 9:00 PM" if bcat != "Convenience" else "Open 24 hours",
                        offers_delivery=bcat != "Hardware" or True, created_at=created)]
        for sname, scity, saddr in extra:
            stores.append(Store(business_id=biz.id, name=sname, address=saddr, city=scity, phone=ou.phone,
                                opening_hours="Open 24 hours" if bcat == "Convenience" else "8:00 AM - 8:00 PM",
                                created_at=created + timedelta(days=20)))
        db.add_all(stores)
        db.flush()
        sub_status = "active" if status in ("approved", "suspended") else ("trial" if status == "pending" else "cancelled")
        today = date.today()
        sub = Subscription(business_id=biz.id, plan_id=plans[plan_code].id, status=sub_status,
                           current_period_start=today.replace(day=1), current_period_end=today.replace(day=1) + timedelta(days=30))
        db.add(sub)
        db.flush()
        if sub_status == "active":
            for m in range(5, -1, -1):
                issued = NOW - timedelta(days=30 * m)
                if issued < created:
                    continue
                db.add(SubscriptionInvoice(subscription_id=sub.id, business_id=biz.id, plan_code=plan_code,
                                           amount=plans[plan_code].monthly_price, status="simulated_paid",
                                           period_start=issued.date(), period_end=issued.date() + timedelta(days=30),
                                           issued_at=issued))
        for s in stores:
            db.add(StoreDirectory(store_id=s.id, business_id=biz.id, business_name=bname, business_category=bcat,
                                  name=s.name, address=s.address, city=s.city, business_status=status,
                                  store_status="active", offers_delivery=s.offers_delivery,
                                  offers_pickup=s.offers_pickup, is_demo=True, synced_at=NOW))
            all_stores.append((s, biz))
        if plan_code in ("growth", "pro") and status == "approved":
            for k, s in enumerate(stores):
                eu = User(email=f"staff{k + 1}@{dom}.ph", password_hash=pw, full_name=random.choice(
                    ["Liza Manalo", "Ben Castillo", "Joy Pascual", "Nico Herrera", "Rica Domingo", "Paolo Uy"]),
                    role="employee", phone=f"+63 918 {300 + idx:03d} {4000 + k:04d}")
                db.add(eu)
                db.flush()
                db.add(Employee(user_id=eu.id, business_id=biz.id, store_id=s.id, position="Store Staff",
                                permissions={"inventory": True, "orders": True}))
        db.add(AuditLog(service="identity", actor_user_id=ou.id, actor_role="owner", action="business.registered",
                        entity_type="business", entity_id=str(biz.id), details={"name": bname}, created_at=created))
        if status != "pending":
            db.add(AuditLog(service="identity", actor_user_id=1, actor_role="admin", action=f"business.{status}",
                            entity_type="business", entity_id=str(biz.id), details={"from": "pending"},
                            created_at=created + timedelta(days=1)))
    db.flush()

    # ---- listings + inventory
    listings_by_store: dict[int, list[tuple[StoreProduct, StoreInventory]]] = {}
    for s, biz in all_stores:
        allowed = set(CATS_BY_BIZ[biz.category])
        pool = [v for v in products.values() if v[2] in allowed]
        chosen = random.sample(pool, k=min(len(pool), random.randint(int(len(pool) * 0.6), len(pool))))
        rows = []
        for pr, base, _cat in chosen:
            price = (Decimal(base) * Decimal(random.choice([0.92, 0.95, 0.97, 1.0, 1.0, 1.03, 1.05, 1.08]))).quantize(Decimal("1"))
            stock = random.choice([0, 3, 4, 8, 12, 15, 20, 25, 30, 40, 50, 60, 80, 120])
            threshold = 5 if base < 500 else 2
            ts = NOW - timedelta(hours=random.randint(1, 72))
            sku = f"{slug(biz.name)[:4].upper()}-{pr.id:04d}"
            sp = StoreProduct(store_id=s.id, business_id=biz.id, product_id=pr.id, sku=sku, price=price,
                              description=f"{pr.brand + ' ' if pr.brand else ''}{pr.name}, {pr.unit}. Available at {s.name}.",
                              available_quantity=stock, low_stock_threshold=threshold, inventory_updated_at=ts)
            db.add(sp)
            db.flush()
            inv = StoreInventory(store_product_id=sp.id, store_id=s.id, business_id=biz.id, product_name=pr.name, sku=sku,
                                 available_quantity=stock, reserved_quantity=0, low_stock_threshold=threshold)
            db.add(inv)
            db.flush()
            db.add(InventoryMovement(inventory_id=inv.id, store_id=s.id, movement_type="stock_in", quantity=stock + 40,
                                     available_after=stock + 40, reserved_after=0, reason="initial stock",
                                     created_at=NOW - timedelta(days=45)))
            if stock < 40:
                db.add(InventoryMovement(inventory_id=inv.id, store_id=s.id, movement_type="adjustment", quantity=-40,
                                         available_after=stock, reserved_after=0, reason="cycle count",
                                         created_at=ts))
            rows.append((sp, inv))
        listings_by_store[s.id] = rows
    db.flush()

    # ---- historical orders (simulated) + read model
    approved = [(s, b) for s, b in all_stores if b.status == "approved"]
    for _ in range(420):
        s, biz = random.choice(approved)
        rows = [r for r in listings_by_store[s.id]]
        if not rows:
            continue
        cust = random.choice(customers)
        created = NOW - timedelta(days=random.choices(range(60), weights=[60 - d for d in range(60)])[0],
                                  hours=random.randint(0, 12), minutes=random.randint(0, 59))
        status = random.choices(["completed", "cancelled", "rejected"], weights=[86, 9, 5])[0]
        _make_order(db, s, biz, cust, random.sample(rows, k=random.randint(1, min(4, len(rows)))), created, status)
    # a few live orders in various states (with active reservations for pending/confirmed/preparing)
    live = [("pending", 0.3), ("pending", 1.5), ("confirmed", 2), ("preparing", 3), ("ready_for_pickup", 4),
            ("out_for_delivery", 5), ("pending", 0.1), ("confirmed", 1)]
    for i, (status, hrs) in enumerate(live):
        s, biz = approved[i % 3] if i < 6 else approved[0]
        rows = [r for r in listings_by_store[s.id] if r[1].available_quantity >= 3]
        cust = customers[i % 3]
        _make_order(db, s, biz, cust, random.sample(rows, k=2), NOW - timedelta(hours=hrs), status)

    # ---- notifications
    for cust in customers[:3]:
        db.add(Notification(user_id=cust.id, kind="welcome", title="Welcome to EasyMart!",
                            body="Discover products from local stores near you.", link="/app/marketplace",
                            created_at=NOW - timedelta(days=5)))
    for s, biz in approved:
        low = [inv for _, inv in listings_by_store[s.id] if inv.available_quantity <= inv.low_stock_threshold][:2]
        for inv in low:
            db.add(Notification(business_id=biz.id, store_id=s.id, kind="low_stock", title=f"Low stock: {inv.product_name}",
                                body=f"Only {inv.available_quantity} left (alert threshold {inv.low_stock_threshold}).",
                                link="/business/inventory", created_at=NOW - timedelta(hours=random.randint(1, 30))))
    db.commit()
    print_summary(db)


def _make_order(db, s, biz, cust, rows, created, status):
    fulfillment = random.choice(["pickup", "delivery"]) if status not in ("ready_for_pickup", "out_for_delivery") else (
        "pickup" if status == "ready_for_pickup" else "delivery")
    o = Order(order_number=new_order_number(), customer_user_id=cust.id, customer_name=cust.full_name,
              customer_phone=cust.phone, store_id=s.id, store_name=s.name, business_id=biz.id, status=status,
              fulfillment_type=fulfillment, delivery_address=f"Purok {random.randint(1, 7)}, Brgy. {random.choice(BARANGAYS[s.city])}, {s.city}, Biliran" if fulfillment == "delivery" else None,
              subtotal=0, total=0, delivery_fee=Decimal("49") if fulfillment == "delivery" else 0,
              created_at=created, updated_at=created,
              reservation_status={"completed": "committed", "cancelled": "released", "rejected": "failed"}.get(status, "reserved"),
              completed_at=created + timedelta(hours=random.randint(1, 5)) if status == "completed" else None,
              status_reason={"cancelled": "Cancelled by customer", "rejected": "Item out of stock"}.get(status))
    subtotal = Decimal(0)
    items_json = []
    for sp, inv in rows:
        q = random.randint(1, 3)
        line = sp.price * q
        subtotal += line
        o.items.append(OrderItem(store_product_id=sp.id, product_name=inv.product_name, sku=sp.sku, unit_price=sp.price,
                                 quantity=q, line_total=line))
        items_json.append({"store_product_id": sp.id, "name": inv.product_name, "quantity": q, "line_total": str(line)})
    o.subtotal = subtotal
    o.total = subtotal + o.delivery_fee
    method = random.choice(["cash", "cash", "simulated_gcash", "bank_transfer"])
    # Sample history: completed orders carry the "simulated_paid" placeholder (shown as "Paid (sample data)",
    # never counted as verified). Open orders start where a real one would: cash unpaid, others awaiting payment.
    o.payment = Payment(method=method, amount=o.total,
                        status="simulated_paid" if status == "completed" else ("unpaid" if method == "cash" else "awaiting_payment"))
    db.add(o)
    db.flush()
    flow = {"completed": ["pending", "confirmed", "preparing", "ready_for_pickup" if fulfillment == "pickup" else "out_for_delivery", "completed"],
            "cancelled": ["pending", "cancelled"], "rejected": ["pending", "rejected"],
            "pending": ["pending"], "confirmed": ["pending", "confirmed"], "preparing": ["pending", "confirmed", "preparing"],
            "ready_for_pickup": ["pending", "confirmed", "preparing", "ready_for_pickup"],
            "out_for_delivery": ["pending", "confirmed", "preparing", "out_for_delivery"]}[status]
    for k, st in enumerate(flow):
        db.add(OrderStatusHistory(order_id=o.id, status=st, created_at=created + timedelta(minutes=25 * k),
                                  note="Order placed" if st == "pending" else o.status_reason if st in ("cancelled", "rejected") else None))
    if status in ("pending", "confirmed", "preparing", "ready_for_pickup", "out_for_delivery", "completed"):
        for it in o.items:
            inv = next(inv for sp, inv in rows if sp.id == it.store_product_id)
            live = status != "completed"
            if live:
                inv.available_quantity -= it.quantity
                inv.reserved_quantity += it.quantity
                next(sp for sp, _ in rows if sp.id == it.store_product_id).available_quantity = inv.available_quantity
            db.add(Reservation(order_id=o.id, inventory_id=inv.id, store_product_id=it.store_product_id, store_id=s.id,
                               quantity=it.quantity, status="active" if live else "committed",
                               expires_at=(NOW + timedelta(hours=6)) if live else created + timedelta(minutes=30),
                               created_at=created))
    db.add(SalesFact(order_id=o.id, order_number=o.order_number, business_id=biz.id, store_id=s.id, store_name=s.name,
                     customer_user_id=cust.id, status=status, fulfillment_type=fulfillment, total=o.total,
                     item_count=sum(i.quantity for i in o.items), items=items_json, created_at=created,
                     completed_at=o.completed_at))


def print_summary(db) -> None:
    counts = {t: db.execute(text(f"SELECT count(*) FROM {t}")).scalar() for t in
              ["identity.users", "identity.businesses", "identity.stores", "catalog.products", "catalog.store_products",
               "inventory.store_inventory", "orders.orders", "analytics.sales_facts"]}
    print("Seed complete:", counts)
    print(f"Demo password for every account: {PASSWORD}")
    print("  admin@stocksync.ph | owner@lolainday.ph | owner@biliranbaymart.ph | staff1@lolainday.ph | juan@example.com")


if __name__ == "__main__":
    main()

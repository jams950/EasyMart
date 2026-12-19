"""Container start-up helper: seed demo data and the benchmark dataset only if the
database is empty, so restarting the stack never wipes data. Then link the bundled
product photos to the demo listings."""
from pathlib import Path

from sqlalchemy import text

from shared.db import engine

PHOTO_SQL = Path(__file__).with_name("set_product_photos.sql")


def link_product_photos() -> None:
    """Run set_product_photos.sql (photos live in frontend/public/product-images/).

    Safe on every start: the script only fills listings that have no image yet, so a
    photo an owner uploaded is never overwritten and a second run changes nothing.
    It never blocks start-up: if it fails, the stack starts without the photos."""
    if not PHOTO_SQL.exists():
        print(f"Product photos: {PHOTO_SQL.name} not found; skipping.")
        return
    raw = engine.raw_connection()
    try:
        conn = raw.driver_connection
        conn.autocommit = True  # the script manages its own BEGIN/COMMIT
        with conn.cursor() as cur:
            cur.execute(PHOTO_SQL.read_text(encoding="utf-8"))
        conn.autocommit = False
        with engine.connect() as c:
            n = c.execute(text("SELECT count(*) FROM catalog.store_products WHERE image_url LIKE '/product-images/%'")).scalar()
        print(f"Product photos: {n} listings show a bundled product photo.")
    except Exception as e:  # noqa: BLE001 - photos are cosmetic; never stop the stack for them
        print(f"WARNING: could not link product photos, continuing without them: {e}")
    finally:
        raw.close()


def main() -> None:
    with engine.connect() as c:
        users = c.execute(text("SELECT count(*) FROM identity.users")).scalar()
        bench = c.execute(text("SELECT count(*) FROM catalog.store_directory WHERE is_benchmark")).scalar()
    if not users:
        from scripts import seed
        seed.main()
    else:
        print(f"Database already has {users} users; skipping demo seed.")
    if not bench:
        from scripts import seed_benchmark
        seed_benchmark.main(stores=64, listings=500)
    link_product_photos()
    # Biliran business directory: idempotent, never overwrites admin edits.
    from scripts import seed_directory
    seed_directory.main()


if __name__ == "__main__":
    main()

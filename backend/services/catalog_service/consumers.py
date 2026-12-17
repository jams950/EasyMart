"""Catalog event consumers (run in the `catalog` Celery worker, queue catalog.events)."""
import logging
from datetime import datetime, timezone

from sqlalchemy import update
from sqlalchemy.dialects.postgresql import insert

from shared.db import SessionLocal
from shared.events import claim_event

from .models import StoreDirectory, StoreProduct

log = logging.getLogger("stocksync.catalog.consumer")
CONSUMER = "catalog"


def handle(event: dict) -> str:
    with SessionLocal() as db:
        if not claim_event(db, CONSUMER, event["event_id"], event["event_type"]):
            db.rollback()
            return "duplicate"
        p = event["payload"]
        et = event["event_type"]
        if et == "store.upserted":
            values = {k: p[k] for k in ("store_id", "business_id", "business_name", "business_category", "name",
                                        "address", "city", "logo_url", "business_status", "store_status",
                                        "offers_delivery", "offers_pickup", "is_benchmark")}
            values["cover_url"] = p.get("cover_url")
            values["is_demo"] = bool(p.get("is_demo", False))
            values["barangay"] = p.get("barangay")
            values["photo_url"] = p.get("photo_url")
            values["review_status"] = p.get("review_status", "approved")
            values["synced_at"] = datetime.now(timezone.utc)
            stmt = insert(StoreDirectory).values(**values)
            db.execute(stmt.on_conflict_do_update(index_elements=["store_id"],
                                                  set_={k: stmt.excluded[k] for k in values if k != "store_id"}))
        elif et == "business.status_changed":
            db.execute(update(StoreDirectory).where(StoreDirectory.business_id == p["business_id"])
                       .values(business_status=p["status"], synced_at=datetime.now(timezone.utc)))
        elif et == "order.status_changed" and p["status"] == "completed":
            # Real sales counter for "sold" badges and best-seller lists.
            for i in p["items"]:
                db.execute(update(StoreProduct).where(StoreProduct.id == i["store_product_id"])
                           .values(sold_count=StoreProduct.sold_count + i["quantity"]))
        elif et == "review.changed":
            db.execute(update(StoreProduct).where(StoreProduct.id == p["store_product_id"])
                       .values(rating_avg=p["rating_avg"], rating_count=p["rating_count"]))
        elif et == "inventory.updated":
            # Only apply if newer than what we have (events may arrive out of order).
            ts = datetime.fromisoformat(p["updated_at"])
            db.execute(update(StoreProduct).where(
                StoreProduct.id == p["store_product_id"],
                (StoreProduct.inventory_updated_at.is_(None)) | (StoreProduct.inventory_updated_at <= ts),
            ).values(available_quantity=p["available_quantity"], inventory_updated_at=ts))
        db.commit()
        return "ok"

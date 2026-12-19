"""Load the Biliran business directory seed (scripts/data/biliran_directory_seed.json).

    docker compose run --rm -v ./backend/scripts:/app/scripts migrate python -m scripts.seed_directory

Idempotent: a record is skipped when a listing with the same OpenStreetMap reference, or the same name in
the same municipality, already exists, so admin edits are never overwritten. Listings whose name matches a
registered EasyMart store in the same municipality are linked to it (linked_store_id).

Sources: names and coordinates with source=osm come from OpenStreetMap (ODbL); the rest are names from the
project's research list with no coordinates, left pending and unverified until an admin checks them."""
import json
import os
import re

from sqlalchemy import func, select

from shared.db import SessionLocal
from services.identity_service.models import Business, DirectoryListing, Store

SEED = os.path.join(os.path.dirname(__file__), "data", "biliran_directory_seed.json")


def norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower())


def main() -> None:
    data = json.load(open(SEED, encoding="utf-8"))
    added = skipped = linked = 0
    with SessionLocal() as db:
        stores = db.execute(select(Store.id, Store.name, Store.city).join(Business)
                            .where(Business.is_benchmark.is_(False), Business.status == "approved")).all()
        store_by = {(norm(n), c): i for i, n, c in stores}
        for r in data["records"]:
            dup = db.scalar(select(DirectoryListing.id).where(
                (DirectoryListing.source_ref == r["source_ref"]) if r["source_ref"] else
                (func.lower(DirectoryListing.name) == r["name"].lower()) & (DirectoryListing.municipality == r["municipality"])))
            if dup is None:
                dup = db.scalar(select(DirectoryListing.id).where(
                    func.lower(DirectoryListing.name) == r["name"].lower(), DirectoryListing.municipality == r["municipality"]))
            if dup:
                skipped += 1
                continue
            sid = None
            for cand in filter(None, (r["name"], r.get("also_known_as"), re.sub(r"\s+Naval$", "", r["name"]))):
                sid = store_by.get((norm(cand), r["municipality"]))
                if sid:
                    break
            linked += bool(sid)
            db.add(DirectoryListing(
                name=r["name"], also_known_as=r.get("also_known_as"), category=r["category"],
                municipality=r["municipality"], barangay=r["barangay"], address=r["address"],
                latitude=r["latitude"], longitude=r["longitude"], verification_status=r["verification_status"],
                image_verification_status=r["image_verification_status"], operating_status=r["operating_status"],
                review_status=r["review_status"], source=r["source"], source_ref=r["source_ref"],
                linked_store_id=sid, remarks=r["remarks"]))
            added += 1
        db.commit()
    print(f"directory: {added} added, {skipped} already present, {linked} linked to EasyMart stores")


if __name__ == "__main__":
    main()

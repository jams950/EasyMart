"""Bulk product import: CSV rows are validated in parallel worker processes.

Validation is pure-Python and independent per row, so rows are split into chunks
and validated concurrently; the main process then writes the valid rows."""
from __future__ import annotations

import csv
import io
import re
import time
from concurrent.futures import ProcessPoolExecutor
import multiprocessing as mp

REQUIRED = ["name", "category", "sku", "price", "stock"]
SKU_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_\-]{1,63}$")
BARCODE_RE = re.compile(r"^\d{8,14}$")


def validate_row(index: int, row: dict, categories: dict[str, int]) -> dict:
    errors: list[str] = []
    clean: dict = {}
    for col in REQUIRED:
        if not (row.get(col) or "").strip():
            errors.append(f"'{col}' is required")
    name = (row.get("name") or "").strip()
    if name and not (2 <= len(name) <= 200):
        errors.append("name must be 2-200 characters")
    cat = (row.get("category") or "").strip().lower()
    if cat and cat not in categories:
        errors.append(f"unknown category '{row.get('category')}'")
    sku = (row.get("sku") or "").strip()
    if sku and not SKU_RE.match(sku):
        errors.append("sku must be 2-64 letters, digits, '-' or '_'")
    try:
        price = round(float(row.get("price") or "x"), 2)
        if price < 0 or price > 1_000_000:
            errors.append("price must be between 0 and 1,000,000")
    except ValueError:
        price = None
        if row.get("price"):
            errors.append("price must be a number")
    try:
        stock = int(row.get("stock") or "x")
        if stock < 0:
            errors.append("stock cannot be negative")
    except ValueError:
        stock = None
        if row.get("stock"):
            errors.append("stock must be a whole number")
    barcode = (row.get("barcode") or "").strip() or None
    if barcode and not BARCODE_RE.match(barcode):
        errors.append("barcode must be 8-14 digits")
    if not errors:
        clean = {"name": name, "brand": (row.get("brand") or "").strip() or None, "unit": (row.get("unit") or "").strip() or None,
                 "barcode": barcode, "category_id": categories[cat], "sku": sku, "price": price, "stock": stock,
                 "description": (row.get("description") or "").strip() or None}
    return {"row": index, "ok": not errors, "errors": errors, "data": clean}


def _validate_chunk(args) -> list[dict]:
    start, rows, categories = args
    return [validate_row(start + i, r, categories) for i, r in enumerate(rows)]


def parse_csv(content: bytes) -> list[dict]:
    text_ = content.decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text_))
    if not reader.fieldnames:
        return []
    reader.fieldnames = [f.strip().lower() for f in reader.fieldnames]
    return list(reader)


def validate_rows(rows: list[dict], categories: dict[str, int], workers: int = 4) -> tuple[list[dict], dict]:
    t0 = time.perf_counter()
    if len(rows) < 200 or workers <= 1:
        results = _validate_chunk((2, rows, categories))
        mode, used = "sequential", 1
    else:
        size = -(-len(rows) // workers)
        chunks = [(2 + i, rows[i:i + size], categories) for i in range(0, len(rows), size)]
        with ProcessPoolExecutor(max_workers=workers, mp_context=mp.get_context("spawn")) as ex:
            results = [r for part in ex.map(_validate_chunk, chunks) for r in part]
        mode, used = "parallel", workers
    # duplicate SKU check needs the whole file -> done after the parallel phase
    seen: dict[str, int] = {}
    for r in results:
        if r["ok"]:
            sku = r["data"]["sku"].lower()
            if sku in seen:
                r["ok"] = False
                r["errors"].append(f"duplicate sku (also on row {seen[sku]})")
            else:
                seen[sku] = r["row"]
    return results, {"mode": mode, "workers": used, "elapsed_ms": round((time.perf_counter() - t0) * 1000, 2)}

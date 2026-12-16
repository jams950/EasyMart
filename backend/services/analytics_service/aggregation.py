"""Sales analytics aggregation with an optional parallel (map-reduce) path.

map:    each worker aggregates one chunk of sales facts into partial results
reduce: partial dictionaries are merged in the main process
Small datasets use the sequential path because process overhead would dominate;
the response reports which path was used and how long it took."""
from __future__ import annotations

import multiprocessing as mp
import time
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor

PARALLEL_MIN_ROWS = 20_000
_POOL: ProcessPoolExecutor | None = None


def _pool(workers: int) -> ProcessPoolExecutor:
    global _POOL
    if _POOL is None:
        _POOL = ProcessPoolExecutor(max_workers=workers, mp_context=mp.get_context("spawn"))
    return _POOL


def aggregate_chunk(rows: list[tuple]) -> dict:
    """rows: (day_iso, status, total_float, item_count, items_list, store_name, fulfillment)"""
    revenue_by_day: dict[str, float] = defaultdict(float)
    orders_by_day: Counter = Counter()
    status_counts: Counter = Counter()
    product_units: Counter = Counter()
    product_revenue: dict[str, float] = defaultdict(float)
    store_revenue: dict[str, float] = defaultdict(float)
    fulfillment: Counter = Counter()
    revenue = 0.0
    completed = 0
    units = 0
    for day, status, total, item_count, items, store, ful in rows:
        status_counts[status] += 1
        orders_by_day[day] += 1
        if status == "completed":
            revenue += total
            completed += 1
            units += item_count
            revenue_by_day[day] += total
            store_revenue[store] += total
            fulfillment[ful] += 1
            for it in items:
                product_units[it["name"]] += it["quantity"]
                product_revenue[it["name"]] += float(it["line_total"])
    return {"revenue": revenue, "completed": completed, "units": units, "revenue_by_day": dict(revenue_by_day),
            "orders_by_day": dict(orders_by_day), "status_counts": dict(status_counts),
            "product_units": dict(product_units), "product_revenue": dict(product_revenue),
            "store_revenue": dict(store_revenue), "fulfillment": dict(fulfillment), "orders": len(rows)}


def merge(parts: list[dict]) -> dict:
    out = aggregate_chunk([])
    for p in parts:
        out["revenue"] += p["revenue"]
        out["completed"] += p["completed"]
        out["units"] += p["units"]
        out["orders"] += p["orders"]
        for key in ("revenue_by_day", "orders_by_day", "status_counts", "product_units", "product_revenue",
                    "store_revenue", "fulfillment"):
            for k, v in p[key].items():
                out[key][k] = out[key].get(k, 0) + v
    return out


def aggregate(rows: list[tuple], workers: int = 4, force: str | None = None) -> tuple[dict, dict]:
    t0 = time.perf_counter()
    parallel = force == "parallel" or (force is None and len(rows) >= PARALLEL_MIN_ROWS)
    if parallel and rows:
        size = -(-len(rows) // workers)
        parts = list(_pool(workers).map(aggregate_chunk, [rows[i:i + size] for i in range(0, len(rows), size)]))
        result = merge(parts)
    else:
        result = merge([aggregate_chunk(rows)])
        workers = 1
    return result, {"mode": "parallel" if parallel and rows else "sequential", "workers": workers, "rows": len(rows),
                    "elapsed_ms": round((time.perf_counter() - t0) * 1000, 2)}

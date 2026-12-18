"""Multi-store product search: sequential vs. parallel (Python multiprocessing).

The unit of work is "search one store": fetch that store's active listings that
match the structured filters (SQL), then score each listing against the free-text
query with a typo-tolerant relevance function (CPU-bound Python). Stores are
independent, so this is an embarrassingly parallel problem:

    sequential:  for store in stores: results += search_store(store)
    parallel:    ProcessPoolExecutor(workers).map(search_store, stores)  -> merge

Both paths call the *same* `search_store` function with the *same* criteria, so the
benchmark compares like with like. Worker processes are started once and reused
(warm pools); each process opens its own small DB connection pool.
"""
from __future__ import annotations

import multiprocessing as mp
import os
import re
import threading
import time
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict, dataclass, field
from difflib import SequenceMatcher
from typing import Any

from sqlalchemy import text

TOKEN_RE = re.compile(r"[a-z0-9]+")
MATCH_THRESHOLD = 0.72

# --------------------------------------------------------------------------- criteria


@dataclass(frozen=True)
class SearchCriteria:
    q: str = ""
    category_id: int | None = None
    min_price: float | None = None
    max_price: float | None = None
    in_stock_only: bool = False
    on_sale: bool = False
    has_video: bool = False


@dataclass
class StoreResult:
    store_id: int
    hits: list[dict] = field(default_factory=list)
    scanned: int = 0
    db_ms: float = 0.0
    cpu_ms: float = 0.0
    pid: int = 0


# --------------------------------------------------------------------------- relevance


def tokenize(s: str) -> list[str]:
    return TOKEN_RE.findall(s.lower())


def relevance(q_norm: str, q_tokens: list[str], name: str, brand: str, category: str, description: str) -> float:
    """Typo-tolerant relevance in [0, ~1.2]. Exact phrase > prefix > fuzzy token match."""
    if not q_tokens:
        return 1.0
    name_l = name.lower()
    if q_norm and q_norm in name_l:
        return 1.2 if name_l.startswith(q_norm) else 1.1
    words = tokenize(f"{name} {brand} {category}")
    joined = "".join(words)
    total = 0.0
    for t in q_tokens:
        best = 0.0
        for w in words:
            if w == t or (len(t) >= 2 and w.startswith(t)):
                best = 1.0
                break
            sm = SequenceMatcher(None, t, w)
            if sm.real_quick_ratio() < MATCH_THRESHOLD:
                continue
            r = sm.ratio()
            # A typo keeps most of the typed letters; a shorter, different word does not
            # ("bags" shares 4 of the 6 letters of "bangus": ratio 0.8, but it is not a match).
            if sum(b.size for b in sm.get_matching_blocks()) < 0.8 * len(t):
                continue
            if r > best:
                best = r
        if best < 1.0 and len(t) >= 4 and t in joined:  # "cocacola" vs "coca cola"
            best = max(best, 0.95)
        total += best
    score = total / len(q_tokens)
    if score < MATCH_THRESHOLD and description and q_norm in description.lower():
        score = 0.75
    return score


# --------------------------------------------------------------------------- per-store work

_ENGINE = None

STORE_SQL = """
SELECT sp.id, sp.store_id, sp.price, sp.sku, sp.description, sp.image_url, sp.available_quantity,
       sp.low_stock_threshold, sp.inventory_updated_at, sp.updated_at, sp.created_at,
       sp.compare_at_price, sp.sold_count, sp.rating_avg, sp.rating_count, sp.video_url,
       p.id AS product_id, p.name, COALESCE(p.brand, '') AS brand, p.unit,
       c.id AS category_id, c.name AS category,
       sd.name AS store_name, sd.city, sd.address, sd.business_id
FROM catalog.store_products sp
JOIN catalog.products p ON p.id = sp.product_id
JOIN catalog.categories c ON c.id = p.category_id
JOIN catalog.store_directory sd ON sd.store_id = sp.store_id
WHERE sp.store_id = :store_id AND sp.status = 'active' AND sp.review_status = 'approved'
  AND (CAST(:category_id AS BIGINT) IS NULL OR p.category_id = :category_id)
  AND (CAST(:min_price AS NUMERIC) IS NULL OR sp.price >= :min_price)
  AND (CAST(:max_price AS NUMERIC) IS NULL OR sp.price <= :max_price)
  AND (NOT :in_stock_only OR sp.available_quantity > 0)
  AND (NOT :on_sale OR sp.compare_at_price > sp.price)
  AND (NOT :has_video OR sp.video_url IS NOT NULL)
"""


def _get_engine():
    global _ENGINE
    if _ENGINE is None:
        from shared.db import make_engine

        _ENGINE = make_engine(pool_size=2, max_overflow=2)
    return _ENGINE


def _worker_init() -> None:
    """Runs once in each worker process: open a process-local DB pool."""
    _get_engine()


def search_store(store_id: int, criteria: SearchCriteria) -> StoreResult:
    """Search ONE store. Identical code is used by sequential and parallel modes."""
    t0 = time.perf_counter()
    with _get_engine().connect() as conn:
        rows = conn.execute(text(STORE_SQL), {
            "store_id": store_id, "category_id": criteria.category_id, "min_price": criteria.min_price,
            "max_price": criteria.max_price, "in_stock_only": criteria.in_stock_only,
            "on_sale": criteria.on_sale, "has_video": criteria.has_video,
        }).mappings().all()
    t1 = time.perf_counter()
    q_norm = " ".join(tokenize(criteria.q))
    q_tokens = q_norm.split() if q_norm else []
    hits = []
    for r in rows:
        score = relevance(q_norm, q_tokens, r["name"], r["brand"], r["category"], r["description"] or "")
        if score >= MATCH_THRESHOLD:
            qty = r["available_quantity"]
            hits.append({
                "listing_id": r["id"], "product_id": r["product_id"], "store_id": r["store_id"],
                "business_id": r["business_id"], "name": r["name"], "brand": r["brand"] or None, "unit": r["unit"],
                "category_id": r["category_id"], "category": r["category"], "description": r["description"],
                "price": float(r["price"]), "sku": r["sku"], "image_url": r["image_url"],
                "store_name": r["store_name"], "city": r["city"], "address": r["address"],
                "available_quantity": qty,
                "stock_status": "out_of_stock" if qty <= 0 else ("low_stock" if qty <= r["low_stock_threshold"] else "in_stock"),
                "inventory_updated_at": r["inventory_updated_at"].isoformat() if r["inventory_updated_at"] else None,
                "updated_at": r["updated_at"].isoformat(), "created_at": r["created_at"].isoformat(),
                "score": round(score, 4), **commerce_fields(r),
            })
    t2 = time.perf_counter()
    return StoreResult(store_id=store_id, hits=hits, scanned=len(rows), db_ms=(t1 - t0) * 1000,
                       cpu_ms=(t2 - t1) * 1000, pid=os.getpid())


def _search_store_task(args: tuple[int, SearchCriteria]) -> StoreResult:
    return search_store(*args)


# --------------------------------------------------------------------------- pools

_POOLS: dict[int, ProcessPoolExecutor] = {}
_POOL_LOCK = threading.Lock()


def get_pool(workers: int) -> ProcessPoolExecutor:
    with _POOL_LOCK:
        pool = _POOLS.get(workers)
        if pool is None:
            # 'spawn' is safe inside a multi-threaded web server (no forked locks/sockets).
            pool = ProcessPoolExecutor(max_workers=workers, mp_context=mp.get_context("spawn"), initializer=_worker_init)
            _POOLS[workers] = pool
            list(pool.map(_noop, range(workers * 2)))  # warm up: start all processes now
        return pool


def _noop(_: Any) -> int:
    _get_engine()
    return os.getpid()


def shutdown_pools() -> None:
    with _POOL_LOCK:
        for p in _POOLS.values():
            p.shutdown(cancel_futures=True)
        _POOLS.clear()


# --------------------------------------------------------------------------- orchestration


@dataclass
class SearchRun:
    mode: str
    workers: int
    stores_searched: int
    listings_scanned: int
    elapsed_ms: float
    db_ms_total: float
    cpu_ms_total: float
    worker_pids: list[int]
    hits: list[dict]

    def meta(self) -> dict:
        d = asdict(self)
        d.pop("hits")
        d["worker_pids"] = sorted(set(self.worker_pids))
        return d


def run_sequential(store_ids: list[int], criteria: SearchCriteria) -> SearchRun:
    t0 = time.perf_counter()
    results = [search_store(sid, criteria) for sid in store_ids]
    return _aggregate("sequential", 1, results, t0)


def run_parallel(store_ids: list[int], criteria: SearchCriteria, workers: int) -> SearchRun:
    t0 = time.perf_counter()
    pool = get_pool(workers)
    # One task per store; a small chunksize amortizes inter-process messaging.
    chunksize = max(1, len(store_ids) // (workers * 4))
    results = list(pool.map(_search_store_task, [(sid, criteria) for sid in store_ids], chunksize=chunksize))
    return _aggregate("parallel", workers, results, t0)


def _aggregate(mode: str, workers: int, results: list[StoreResult], t0: float) -> SearchRun:
    hits = [h for r in results for h in r.hits]
    elapsed = (time.perf_counter() - t0) * 1000
    return SearchRun(mode=mode, workers=workers, stores_searched=len(results),
                     listings_scanned=sum(r.scanned for r in results), elapsed_ms=round(elapsed, 3),
                     db_ms_total=round(sum(r.db_ms for r in results), 3),
                     cpu_ms_total=round(sum(r.cpu_ms for r in results), 3),
                     worker_pids=[r.pid for r in results], hits=hits)


def commerce_fields(r) -> dict:
    """Discount, real sales and rating fields shared by search hits and listing cards."""
    price, was = float(r["price"]), r["compare_at_price"]
    was = float(was) if was is not None and float(was) > price else None
    return {"compare_at_price": was, "discount_pct": round((was - price) / was * 100) if was else None,
            "sold_count": r["sold_count"], "rating_avg": float(r["rating_avg"]) if r["rating_avg"] is not None else None,
            "rating_count": r["rating_count"], "video_url": r["video_url"]}


def sort_hits(hits: list[dict], sort: str) -> list[dict]:
    if sort == "best_selling":
        return sorted(hits, key=lambda h: (-h["sold_count"], -h["score"]))
    if sort == "top_rated":
        return sorted(hits, key=lambda h: (-(h["rating_avg"] or 0), -h["rating_count"], -h["sold_count"]))
    if sort == "discount":
        return sorted(hits, key=lambda h: (-(h["discount_pct"] or 0), h["price"]))
    if sort == "price_asc":
        return sorted(hits, key=lambda h: (h["price"], -h["score"]))
    if sort == "price_desc":
        return sorted(hits, key=lambda h: (-h["price"], -h["score"]))
    if sort == "newest":
        return sorted(hits, key=lambda h: h["created_at"], reverse=True)
    if sort == "availability":
        return sorted(hits, key=lambda h: (-h["available_quantity"], h["price"]))
    return sorted(hits, key=lambda h: (-h["score"], h["price"], h["listing_id"]))  # relevance

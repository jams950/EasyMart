"""Sequential-vs-parallel search benchmark. All numbers come from real executions;
nothing is estimated. Results are stored in platform.benchmark_runs."""
from __future__ import annotations

import os
import statistics
import time

import psutil
from sqlalchemy import select
from sqlalchemy.orm import Session

from shared.platform_models import BenchmarkRun

from .models import StoreDirectory
from .search_engine import SearchCriteria, get_pool, run_parallel, run_sequential


def benchmark_store_ids(db: Session, store_count: int | None, benchmark_dataset: bool = True) -> list[int]:
    stmt = select(StoreDirectory.store_id).where(StoreDirectory.is_benchmark.is_(benchmark_dataset),
                                                 StoreDirectory.business_status == "approved",
                                                 StoreDirectory.store_status == "active").order_by(StoreDirectory.store_id)
    ids = list(db.scalars(stmt).all())
    return ids[:store_count] if store_count else ids


def _measure(fn, repeats: int):
    times, run = [], None
    proc = psutil.Process()
    cpu0 = psutil.cpu_times()
    for _ in range(repeats):
        t0 = time.perf_counter()
        run = fn()
        times.append((time.perf_counter() - t0) * 1000)
    cpu1 = psutil.cpu_times()
    busy = (cpu1.user - cpu0.user) + (cpu1.system - cpu0.system)
    wall = sum(times) / 1000
    return {
        "times_ms": [round(t, 3) for t in times],
        "median_ms": round(statistics.median(times), 3),
        "mean_ms": round(statistics.mean(times), 3),
        "stdev_ms": round(statistics.pstdev(times), 3),
        "min_ms": round(min(times), 3),
        "db_ms_total": run.db_ms_total,
        "cpu_ms_total": run.cpu_ms_total,
        "system_cpu_utilization_pct": round(100 * busy / (wall * psutil.cpu_count()), 1) if wall else None,
        "rss_mb_api_process": round(proc.memory_info().rss / 1e6, 1),
        "hits": len(run.hits),
        "listings_scanned": run.listings_scanned,
        "distinct_worker_pids": len(set(run.worker_pids)),
        "_hit_ids": sorted(h["listing_id"] for h in run.hits),
    }


def run_search_benchmark(db: Session, query: str, store_count: int | None, workers_list: list[int], repeats: int = 5,
                         benchmark_dataset: bool = True, save: bool = True) -> dict:
    store_ids = benchmark_store_ids(db, store_count, benchmark_dataset)
    if not store_ids:
        raise ValueError("No stores available for benchmarking. Run scripts/seed_benchmark.py first.")
    criteria = SearchCriteria(q=query)
    for w in workers_list:  # warm pools so process start-up is not counted
        get_pool(w)
    run_sequential(store_ids[:2], criteria)  # warm DB caches / connection

    seq = _measure(lambda: run_sequential(store_ids, criteria), repeats)
    baseline_ids = seq.pop("_hit_ids")
    rows = [{"mode": "sequential", "workers": 1, **seq, "speedup": 1.0, "efficiency": 1.0,
             "throughput_stores_per_s": round(len(store_ids) / (seq["median_ms"] / 1000), 1),
             "throughput_queries_per_s": round(1000 / seq["median_ms"], 2), "results_match_sequential": True}]
    for w in workers_list:
        par = _measure(lambda: run_parallel(store_ids, criteria, w), repeats)
        ids = par.pop("_hit_ids")
        speedup = seq["median_ms"] / par["median_ms"]
        rows.append({"mode": "parallel", "workers": w, **par, "speedup": round(speedup, 3),
                     "efficiency": round(speedup / w, 3),
                     "throughput_stores_per_s": round(len(store_ids) / (par["median_ms"] / 1000), 1),
                     "throughput_queries_per_s": round(1000 / par["median_ms"], 2),
                     "results_match_sequential": ids == baseline_ids})
    result = {
        "query": query, "stores": len(store_ids), "repeats": repeats,
        "listings_per_run": rows[0]["listings_scanned"],
        "machine": {"logical_cpus": psutil.cpu_count(), "usable_cpus": len(os.sched_getaffinity(0))
                    if hasattr(os, "sched_getaffinity") else psutil.cpu_count(),
                    "total_memory_gb": round(psutil.virtual_memory().total / 1e9, 1)},
        "formulas": {"speedup": "T_sequential / T_parallel (medians)", "efficiency": "speedup / workers"},
        "rows": rows,
    }
    if save:
        run = BenchmarkRun(kind="search", params={"query": query, "stores": len(store_ids), "workers": workers_list,
                                                  "repeats": repeats}, results=result)
        db.add(run)
        db.commit()
        result["id"] = run.id
    return result

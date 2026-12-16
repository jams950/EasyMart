"""Runs Test 1 (sequential vs parallel search) and Test 5 (scalability by store count)
against the real database and writes the measured results to benchmarks/results/.

    python -m scripts.seed_benchmark --stores 64 --listings 500
    python -m scripts.run_benchmarks --query "premium coffee" --repeats 7

Nothing here is estimated: every number is a wall-clock measurement of real runs."""
import argparse
import csv
import json
import os
from datetime import datetime

import psutil

from shared.db import SessionLocal
from services.catalog_service.benchmark import run_search_benchmark
from services.catalog_service.search_engine import shutdown_pools

OUT = os.path.join(os.path.dirname(__file__), "..", "benchmarks", "results")


def main(query: str, repeats: int, workers: list[int], store_counts: list[int]) -> None:
    os.makedirs(OUT, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    report = {"generated_at": datetime.now().isoformat(timespec="seconds"), "query": query, "repeats": repeats}
    with SessionLocal() as db:
        print(f"Test 1: sequential vs parallel, workers={workers}")
        t1 = run_search_benchmark(db, query, max(store_counts), workers, repeats)
        report["test1"] = t1
        print(f"Test 5: scalability, stores={store_counts}")
        t5 = []
        for n in store_counts:
            r = run_search_benchmark(db, query, n, [max(workers)] if n >= 2 else [], repeats)
            t5.append(r)
        report["test5"] = t5
    shutdown_pools()

    with open(os.path.join(OUT, f"benchmark-{stamp}.json"), "w") as f:
        json.dump(report, f, indent=2, default=str)
    with open(os.path.join(OUT, f"test1-search-{stamp}.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["mode", "workers", "median_ms", "mean_ms", "stdev_ms", "speedup", "efficiency",
                    "throughput_queries_per_s", "throughput_stores_per_s", "db_ms_total", "cpu_ms_total",
                    "system_cpu_pct", "hits", "results_match_sequential"])
        for r in t1["rows"]:
            w.writerow([r["mode"], r["workers"], r["median_ms"], r["mean_ms"], r["stdev_ms"], r["speedup"],
                        r["efficiency"], r["throughput_queries_per_s"], r["throughput_stores_per_s"], r["db_ms_total"],
                        r["cpu_ms_total"], r["system_cpu_utilization_pct"], r["hits"], r["results_match_sequential"]])
    with open(os.path.join(OUT, f"test5-scalability-{stamp}.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["stores", "listings", "mode", "workers", "median_ms", "speedup", "throughput_queries_per_s",
                    "db_query_ms_total", "system_cpu_pct", "api_rss_mb"])
        for r in t5:
            for row in r["rows"]:
                w.writerow([r["stores"], r["listings_per_run"], row["mode"], row["workers"], row["median_ms"],
                            row["speedup"], row["throughput_queries_per_s"], row["db_ms_total"],
                            row["system_cpu_utilization_pct"], row["rss_mb_api_process"]])

    m = t1["machine"]
    lines = [f"# Search benchmark ({report['generated_at']})", "",
             f"Machine: {m['usable_cpus']} usable CPU core(s), {m['total_memory_gb']} GB RAM. "
             f"Query: `{query}`. {t1['stores']} stores, {t1['listings_per_run']} listings scanned per search, "
             f"median of {repeats} runs.", "",
             "## Test 1: Sequential vs parallel", "",
             "| Mode | Workers | Median (ms) | Speedup | Efficiency | Queries/s | Same results |",
             "|---|---|---|---|---|---|---|"]
    for r in t1["rows"]:
        lines.append(f"| {r['mode']} | {r['workers']} | {r['median_ms']:.1f} | {r['speedup']:.2f}x | "
                     f"{r['efficiency']:.0%} | {r['throughput_queries_per_s']:.2f} | {'yes' if r['results_match_sequential'] else 'NO'} |")
    lines += ["", "## Test 5: Scalability (number of stores)", "",
              "| Stores | Listings | Sequential (ms) | Parallel (ms) | Workers | Speedup | DB time seq (ms) | CPU % (parallel) |",
              "|---|---|---|---|---|---|---|---|"]
    for r in t5:
        seq = r["rows"][0]
        par = r["rows"][-1]
        lines.append(f"| {r['stores']} | {r['listings_per_run']} | {seq['median_ms']:.1f} | {par['median_ms']:.1f} | "
                     f"{par['workers']} | {par['speedup']:.2f}x | {seq['db_ms_total']:.1f} | {par['system_cpu_utilization_pct']} |")
    lines += ["", "Speedup = T_sequential / T_parallel; Efficiency = Speedup / Workers.",
              f"With {m['usable_cpus']} core(s), speedup cannot exceed ~{m['usable_cpus']}x; adding more workers than "
              "cores adds scheduling and inter-process overhead, so efficiency falls."]
    md = "\n".join(lines)
    with open(os.path.join(OUT, f"REPORT-{stamp}.md"), "w") as f:
        f.write(md + "\n")
    with open(os.path.join(OUT, "LATEST.md"), "w") as f:
        f.write(md + "\n")
    print(md)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--query", default="premium coffee")
    ap.add_argument("--repeats", type=int, default=7)
    ap.add_argument("--workers", default="2,4,8")
    ap.add_argument("--stores", default="8,16,32,64")
    a = ap.parse_args()
    main(a.query, a.repeats, [int(x) for x in a.workers.split(",")], [int(x) for x in a.stores.split(",")])

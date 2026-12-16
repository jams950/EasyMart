"""Builds a markdown table from Locust *_stats.csv files (measured values only)."""
import csv
import os
import sys

out = sys.argv[1]
lines = ["# Test 2: Concurrent customer requests", "",
         "| Users | Requests | Failures | Avg (ms) | p95 (ms) | Req/s | Search avg / p95 (ms) | Login avg (ms) |",
         "|---|---|---|---|---|---|---|---|"]
for u in (10, 25, 50, 100):
    p = os.path.join(out, f"users_{u}_stats.csv")
    if not os.path.exists(p):
        continue
    rows = {r["Name"]: r for r in csv.DictReader(open(p))}
    a, s, lg = rows.get("Aggregated"), rows.get("GET /catalog/search"), rows.get("POST /auth/login")
    lines.append(f"| {u} | {a['Request Count']} | {a['Failure Count']} | {float(a['Average Response Time']):.0f} | {a['95%']} | "
                 f"{float(a['Requests/s']):.1f} | {float(s['Average Response Time']):.0f} / {s['95%']} | "
                 f"{float(lg['Average Response Time']):.0f} |")
lines += ["", "Login uses bcrypt (cost 12) by design, so a burst of simultaneous logins is CPU-bound and dominates "
          "tail latency on small machines. Run identity with more uvicorn workers or replicas to scale it."]
md = "\n".join(lines)
open(os.path.join(out, "LOAD_REPORT.md"), "w").write(md + "\n")
print(md)

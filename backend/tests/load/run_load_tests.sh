#!/usr/bin/env bash
# Runs Test 2 at 10/25/50/100 concurrent users and saves Locust CSV output.
# Usage: ./run_load_tests.sh [host] [duration]   e.g. ./run_load_tests.sh http://localhost:8080 60s
set -euo pipefail
HOST=${1:-http://localhost:8080}
DUR=${2:-60s}
OUT=$(dirname "$0")/../../benchmarks/results/load
mkdir -p "$OUT"
for U in ${USERS:-10 25 50 100}; do
  echo "== $U users for $DUR =="
  locust -f "$(dirname "$0")/locustfile.py" --host "$HOST" --headless -u "$U" -r "$U" -t "$DUR" \
         --csv "$OUT/users_$U" --only-summary || echo "(locust reported failures at $U users; see CSV)"
done
python3 "$(dirname "$0")/summarize_load.py" "$OUT"

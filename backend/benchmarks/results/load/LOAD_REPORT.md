# Test 2: Concurrent customer requests

| Users | Requests | Failures | Avg (ms) | p95 (ms) | Req/s | Search avg / p95 (ms) | Login avg (ms) |
|---|---|---|---|---|---|---|---|
| 10 | 544 | 0 | 50 | 52 | 9.1 | 27 / 38 | 1568 |
| 25 | 1289 | 0 | 99 | 69 | 21.5 | 33 / 57 | 3788 |
| 50 | 2393 | 0 | 181 | 190 | 39.9 | 66 / 260 | 6442 |
| 100 | 3655 | 1 | 580 | 830 | 60.9 | 292 / 640 | 14277 |

Login uses bcrypt (cost 12) by design, so a burst of simultaneous logins is CPU-bound and dominates tail latency on small machines. Run identity with more uvicorn workers or replicas to scale it.

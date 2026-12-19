# Test 2: Concurrent customer requests

| Users | Requests | Failures | Avg (ms) | p95 (ms) | Req/s | Search avg / p95 (ms) | Login avg (ms) |
|---|---|---|---|---|---|---|---|
| 10 | 331 | 0 | 803 | 2700 | 5.6 | 1449 / 3900 | 2138 |
| 25 | 329 | 4 | 3147 | 9300 | 5.6 | 7033 / 10000 | 4423 |
| 50 | 414 | 28 | 5118 | 14000 | 7.0 | 11769 / 16000 | 2980 |
| 100 | 336 | 73 | 13121 | 29000 | 5.7 | 24775 / 29000 | 2742 |

Login uses bcrypt (cost 12) by design, so a burst of simultaneous logins is CPU-bound and dominates tail latency on small machines. Run identity with more uvicorn workers or replicas to scale it.

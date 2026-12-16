# Search benchmark (2026-12-13T13:41:10)

Machine: 2 usable CPU core(s), 8.4 GB RAM. Query: `premium coffee`. 64 stores, 32000 listings scanned per search, median of 7 runs.

## Test 1: Sequential vs parallel

| Mode | Workers | Median (ms) | Speedup | Efficiency | Queries/s | Same results |
|---|---|---|---|---|---|---|
| sequential | 1 | 2799.6 | 1.00x | 100% | 0.36 | yes |
| parallel | 2 | 1365.2 | 2.05x | 102% | 0.73 | yes |
| parallel | 4 | 1381.1 | 2.03x | 51% | 0.72 | yes |
| parallel | 8 | 1415.7 | 1.98x | 25% | 0.71 | yes |

## Test 5: Scalability (number of stores)

| Stores | Listings | Sequential (ms) | Parallel (ms) | Workers | Speedup | DB time seq (ms) | CPU % (parallel) |
|---|---|---|---|---|---|---|---|
| 8 | 4000 | 372.5 | 184.9 | 8 | 2.01x | 38.3 | 97.5 |
| 16 | 8000 | 700.7 | 379.6 | 8 | 1.85x | 81.1 | 97.1 |
| 32 | 16000 | 1426.8 | 710.5 | 8 | 2.01x | 153.7 | 98.8 |
| 64 | 32000 | 2869.3 | 1393.2 | 8 | 2.06x | 328.2 | 98.8 |

Speedup = T_sequential / T_parallel; Efficiency = Speedup / Workers.
With 2 core(s), speedup cannot exceed ~2x; adding more workers than cores adds scheduling and inter-process overhead, so efficiency falls.

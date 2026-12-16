"""Fixed-window per-client rate limiter. Uses Redis so limits are shared across
service replicas; falls back to an in-process counter if Redis is unavailable."""
import time
from collections import defaultdict

import redis

from .config import settings


class RateLimiter:
    def __init__(self, per_minute: int):
        self.per_minute = per_minute
        self._local: dict[str, tuple[int, int]] = defaultdict(lambda: (0, 0))
        try:
            self._redis = redis.Redis.from_url(settings.redis_url, socket_timeout=0.2, socket_connect_timeout=0.2)
            self._redis.ping()
        except Exception:
            self._redis = None

    def allow(self, key: str) -> bool:
        if self.per_minute <= 0:
            return True
        window = int(time.time() // 60)
        if self._redis is not None:
            try:
                rk = f"rl:{key}:{window}"
                pipe = self._redis.pipeline()
                pipe.incr(rk)
                pipe.expire(rk, 70)
                count = pipe.execute()[0]
                return count <= self.per_minute
            except Exception:
                pass
        w, c = self._local[key]
        if w != window:
            w, c = window, 0
        c += 1
        self._local[key] = (w, c)
        return c <= self.per_minute

"""Synchronous service-to-service REST client with timeouts and retries."""
import logging
import time

import httpx
from fastapi import HTTPException

from .config import settings

log = logging.getLogger("stocksync.http")


class ServiceUnavailable(Exception):
    pass


def call_service(method: str, base_url: str, path: str, *, json=None, params=None, retries: int = 2, timeout: float = 5.0):
    """Returns (status_code, json_body). Retries only on connection errors / 5xx.
    Raises ServiceUnavailable if the target service cannot be reached."""
    url = f"{base_url.rstrip('/')}{path}"
    headers = {"X-Internal-Key": settings.internal_api_key, "X-Caller": settings.service_name}
    last_exc: Exception | None = None
    for attempt in range(retries + 1):
        try:
            resp = httpx.request(method, url, json=json, params=params, headers=headers, timeout=timeout)
            if resp.status_code >= 500 and attempt < retries:
                raise httpx.HTTPError(f"{resp.status_code} from {url}")
            body = resp.json() if resp.content else None
            return resp.status_code, body
        except (httpx.HTTPError, ValueError) as exc:
            last_exc = exc
            log.warning("call %s %s failed (attempt %d): %s", method, url, attempt + 1, exc)
            time.sleep(0.15 * (attempt + 1))
    raise ServiceUnavailable(str(last_exc))


def call_or_503(method: str, base_url: str, path: str, **kw):
    try:
        return call_service(method, base_url, path, **kw)
    except ServiceUnavailable as exc:
        raise HTTPException(503, f"A dependent service is unavailable: {path}") from exc

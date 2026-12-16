"""Builds a FastAPI app with the cross-cutting concerns every service needs:
structured logging, request IDs, CORS, rate limiting, error handling, health checks."""
import logging
import time
import uuid

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from starlette.exceptions import HTTPException as StarletteHTTPException

from .config import settings
from .db import engine
from .ratelimit import RateLimiter


def setup_logging(service: str) -> logging.Logger:
    logging.basicConfig(
        level=logging.INFO,
        format=f"%(asctime)s level=%(levelname)s service={service} logger=%(name)s msg=%(message)s",
    )
    return logging.getLogger(f"stocksync.{service}")


def create_app(service: str, title: str, prefix: str) -> FastAPI:
    settings.service_name = service
    log = setup_logging(service)
    app = FastAPI(title=title, version="1.0.0", docs_url=f"{prefix}/docs", openapi_url=f"{prefix}/openapi.json")
    limiter = RateLimiter(settings.rate_limit_per_minute)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
        client = request.client.host if request.client else "unknown"
        is_internal = request.url.path.startswith(f"{prefix}/internal")
        if not is_internal and not limiter.allow(f"{service}:{client}"):
            return JSONResponse({"detail": "Too many requests. Please slow down."}, status_code=429)
        start = time.perf_counter()
        try:
            response = await call_next(request)
        except Exception:  # pragma: no cover - logged and converted to 500
            log.exception("unhandled error rid=%s path=%s", rid, request.url.path)
            return JSONResponse({"detail": "Internal server error", "request_id": rid}, status_code=500)
        ms = (time.perf_counter() - start) * 1000
        response.headers["x-request-id"] = rid
        response.headers["x-service"] = service
        log.info("rid=%s %s %s -> %s %.1fms", rid, request.method, request.url.path, response.status_code, ms)
        return response

    @app.exception_handler(RequestValidationError)
    async def validation_handler(_: Request, exc: RequestValidationError):
        errors = [{"field": ".".join(str(p) for p in e["loc"][1:]), "message": e["msg"]} for e in exc.errors()]
        return JSONResponse({"detail": "Validation failed", "errors": errors}, status_code=422)

    @app.exception_handler(StarletteHTTPException)
    async def http_handler(_: Request, exc: StarletteHTTPException):
        return JSONResponse({"detail": exc.detail}, status_code=exc.status_code)

    @app.get(f"{prefix}/health", tags=["health"])
    def health():
        db_ok = True
        try:
            with engine.connect() as c:
                c.execute(text("SELECT 1"))
        except Exception:
            db_ok = False
        return {"service": service, "status": "ok" if db_ok else "degraded", "database": db_ok}

    return app

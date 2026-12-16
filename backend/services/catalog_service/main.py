"""Product Catalog Service: categories, standardized products, store listings,
multi-store (parallel) search, bulk import, search benchmarks."""
import os

from fastapi.staticfiles import StaticFiles

from shared.app_factory import create_app
from shared.config import settings

from . import routes, search_engine

PREFIX = "/api/catalog"
app = create_app("catalog", "StockSync Product Catalog Service", PREFIX)
app.include_router(routes.router, prefix=PREFIX)
app.include_router(routes.internal, prefix=PREFIX)
os.makedirs(settings.upload_dir, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=settings.upload_dir), name="uploads")


@app.on_event("startup")
def warm_search_pool() -> None:
    # Start the default worker pool up-front so the first customer search is not slowed
    # by process start-up.
    search_engine.get_pool(min(settings.search_default_workers, settings.search_max_workers))


@app.on_event("shutdown")
def stop_pools() -> None:
    search_engine.shutdown_pools()

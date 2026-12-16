"""Inventory & Reservation Service: per-store stock, movements, atomic reservations,
reservation expiry (Celery beat task `inventory.expire_reservations`)."""
from shared.app_factory import create_app

from . import routes

PREFIX = "/api/inventory"
app = create_app("inventory", "StockSync Inventory & Reservation Service", PREFIX)
app.include_router(routes.router, prefix=PREFIX)
app.include_router(routes.internal, prefix=PREFIX)

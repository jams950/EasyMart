"""Analytics & Notification Service: sales read model, reports, notifications, WebSockets."""
from shared.app_factory import create_app

from . import routes

PREFIX = "/api/analytics"
app = create_app("analytics", "StockSync Analytics & Notification Service", PREFIX)
app.include_router(routes.router, prefix=PREFIX)

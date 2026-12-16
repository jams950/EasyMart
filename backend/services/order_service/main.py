"""Order Management Service: carts, single-store checkout, order lifecycle."""
from shared.app_factory import create_app

from . import routes

PREFIX = "/api/orders"
app = create_app("orders", "StockSync Order Management Service", PREFIX)
app.include_router(routes.router, prefix=PREFIX)
app.include_router(routes.internal, prefix=PREFIX)

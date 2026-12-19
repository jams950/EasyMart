"""Identity & Business Service: authentication, roles, businesses, stores, employees,
subscriptions, platform administration. Run: uvicorn services.identity_service.main:app"""
import os

from fastapi.staticfiles import StaticFiles

from shared.app_factory import create_app
from shared.config import settings

from . import routes_admin, routes_auth, routes_business, routes_directory

PREFIX = "/api/identity"
app = create_app("identity", "EasyMart Identity & Business Service", PREFIX)
app.include_router(routes_auth.router, prefix=PREFIX)
app.include_router(routes_business.router, prefix=PREFIX)
app.include_router(routes_admin.router, prefix=PREFIX)
app.include_router(routes_admin.internal, prefix=PREFIX)
app.include_router(routes_directory.router, prefix=PREFIX)

os.makedirs(settings.upload_dir, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=settings.upload_dir), name="uploads")

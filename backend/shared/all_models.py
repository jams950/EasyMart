"""Imports every model so Alembic sees the full metadata. Services themselves only
import their own models."""
from shared import platform_models  # noqa: F401
from services.identity_service import models as identity_models  # noqa: F401
from services.catalog_service import models as catalog_models  # noqa: F401
from services.inventory_service import models as inventory_models  # noqa: F401
from services.order_service import models as order_models  # noqa: F401
from services.analytics_service import models as analytics_models  # noqa: F401
from shared.db import Base  # noqa: F401

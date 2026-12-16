"""Central configuration for every StockSync service (read from environment / .env)."""
from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    environment: str = "development"
    service_name: str = "stocksync"

    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/stocksync"
    # Alembic only. Hosted Postgres (Supabase): point migrations at the direct or
    # session-mode URL (port 5432) while the services use the pooler.
    migration_database_url: str | None = None
    # "pool": each process keeps its own small connection pool (local Postgres, or
    #         Supabase session mode on port 5432).
    # "transaction": no client-side pool and no prepared statements, for an external
    #         transaction-mode pooler such as Supabase Supavisor on port 6543.
    db_pool_mode: str = "pool"
    db_pool_size: int = 10
    db_max_overflow: int = 20

    redis_url: str = "redis://localhost:6379/0"
    celery_broker_url: str = "amqp://guest:guest@localhost:5672//"
    celery_result_backend: str = "redis://localhost:6379/1"

    jwt_secret: str = "dev-only-change-me-please-32-bytes-min"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 480
    cookie_name: str = "ss_token"
    cookie_secure: bool = False

    internal_api_key: str = "dev-internal-key"

    identity_url: str = "http://localhost:8001"
    catalog_url: str = "http://localhost:8002"
    inventory_url: str = "http://localhost:8003"
    order_url: str = "http://localhost:8004"
    analytics_url: str = "http://localhost:8005"

    reservation_ttl_minutes: int = 30
    outbox_relay_interval_seconds: float = 1.0

    search_default_workers: int = 4
    search_parallel_threshold: int = 8  # use parallel search when >= this many stores
    search_max_workers: int = 8

    upload_dir: str = "./uploads"
    rate_limit_per_minute: int = 600  # 0 disables
    cors_origins: str = "http://localhost:5173,http://localhost:8080"


    @field_validator("database_url", "migration_database_url")
    @classmethod
    def _driver(cls, v: str | None) -> str | None:
        """Accept the plain URLs Supabase/Heroku-style dashboards hand out."""
        if v and (v.startswith("postgres://") or v.startswith("postgresql://")):
            return "postgresql+psycopg://" + v.split("://", 1)[1]
        return v

    @field_validator("db_pool_mode")
    @classmethod
    def _mode(cls, v: str) -> str:
        if v not in ("pool", "transaction"):
            raise ValueError("DB_POOL_MODE must be 'pool' or 'transaction'")
        return v


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()

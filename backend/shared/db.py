"""Database engine/session helpers.

All services share one PostgreSQL *instance* for the academic prototype, but each
service owns its own *schema* (identity, catalog, inventory, orders, analytics) and
never writes to another service's schema. Cross-service data flows through REST or
events. The `platform` schema holds infrastructure tables (outbox, processed events,
audit log, benchmark runs).
"""
from datetime import datetime, timezone

from sqlalchemy import DateTime, create_engine, func
from sqlalchemy.pool import NullPool
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

from .config import settings

SCHEMAS = ["platform", "identity", "catalog", "inventory", "orders", "analytics"]


def make_engine(pool_size: int | None = None, max_overflow: int | None = None):
    if settings.db_pool_mode == "transaction":
        # An external transaction-mode pooler hands each transaction to any server
        # connection, so the client keeps no pool and must not use prepared statements.
        return create_engine(settings.database_url, poolclass=NullPool, future=True,
                             connect_args={"prepare_threshold": None})
    return create_engine(
        settings.database_url,
        pool_size=pool_size or settings.db_pool_size,
        max_overflow=settings.db_max_overflow if max_overflow is None else max_overflow,
        pool_pre_ping=True,
        future=True,
    )


engine = make_engine()
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False, autoflush=False)


class Base(DeclarativeBase):
    pass


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

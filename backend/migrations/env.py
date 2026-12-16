from alembic import context
from sqlalchemy import engine_from_config, pool, text

from shared.all_models import Base
from shared.config import settings
from shared.db import SCHEMAS

config = context.config
config.set_main_option("sqlalchemy.url", (settings.migration_database_url or settings.database_url).replace("%", "%%"))
target_metadata = Base.metadata


def include_name(name, type_, parent_names):
    if type_ == "schema":
        return name in SCHEMAS
    return True


def run_migrations_online():
    connectable = engine_from_config(config.get_section(config.config_ini_section), prefix="sqlalchemy.", poolclass=pool.NullPool)
    with connectable.connect() as connection:
        connection.execute(text("CREATE SCHEMA IF NOT EXISTS platform"))
        connection.commit()
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            include_schemas=True,
            include_name=include_name,
            version_table_schema="platform",
            compare_type=True,
        )
        with context.begin_transaction():
            context.run_migrations()


run_migrations_online()

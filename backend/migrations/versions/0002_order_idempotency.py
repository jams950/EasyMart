"""order idempotency key

Revision ID: 0002
Revises: 0001
"""
import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("orders", sa.Column("idempotency_key", sa.String(length=64), nullable=True), schema="orders")
    op.create_unique_constraint("uq_orders_idempotency", "orders", ["customer_user_id", "idempotency_key"],
                                schema="orders")


def downgrade() -> None:
    op.drop_constraint("uq_orders_idempotency", "orders", schema="orders", type_="unique")
    op.drop_column("orders", "idempotency_key", schema="orders")

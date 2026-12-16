"""simulated GCash and Maya payment methods

Revision ID: 0003
Revises: 0002
"""
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("ck_pay_method", "payments", schema="orders", type_="check")
    op.create_check_constraint("ck_pay_method", "payments",
                               "method in ('cash','simulated_gcash','simulated_maya','simulated_card','simulated_ewallet')",
                               schema="orders")


def downgrade() -> None:
    op.drop_constraint("ck_pay_method", "payments", schema="orders", type_="check")
    op.create_check_constraint("ck_pay_method", "payments", "method in ('cash','simulated_card','simulated_ewallet')",
                               schema="orders")

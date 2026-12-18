"""Payment integrity: payment history, allowed status values, one receipt per payment.

Additive only. No existing row is changed:
  * new table orders.payment_events: append-only history of every payment status change
  * CHECK ck_pay_status: payments.status must be one of the known values (every existing row already is)
  * CHECK ck_pay_amount: amount >= 0
  * unique index uq_payment_reference: the same GCash / Maya / bank reference (ignoring spaces and case)
    cannot be attached to two live payments of the same method. Void and expired payments are excluded,
    so a reference from a cancelled order does not block a new one.

Revision ID: 0006
Revises: 0005
"""
import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

STATUSES = ("unpaid", "awaiting_payment", "pending_verification", "paid", "payment_rejected", "void", "expired",
            "refund_pending", "simulated_paid", "refunded_simulated")


def upgrade() -> None:
    op.create_table(
        "payment_events",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("payment_id", sa.BigInteger, sa.ForeignKey("orders.payments.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("order_id", sa.BigInteger, nullable=False, index=True),
        sa.Column("from_status", sa.String(30)),
        sa.Column("to_status", sa.String(30), nullable=False),
        sa.Column("reference", sa.String(64)),
        sa.Column("amount", sa.Numeric(12, 2), nullable=False),
        sa.Column("note", sa.Text),
        sa.Column("actor_user_id", sa.BigInteger),
        sa.Column("actor_role", sa.String(20), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        schema="orders",
    )
    op.create_check_constraint("ck_pay_status", "payments", "status IN (" + ",".join(f"'{s}'" for s in STATUSES) + ")",
                               schema="orders")
    op.create_check_constraint("ck_pay_amount", "payments", "amount >= 0", schema="orders")
    op.execute("""
        CREATE UNIQUE INDEX uq_payment_reference ON orders.payments
            (method, upper(regexp_replace(reference, '\\s', '', 'g')))
        WHERE reference IS NOT NULL AND status NOT IN ('void', 'expired')
    """)


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS orders.uq_payment_reference")
    op.drop_constraint("ck_pay_amount", "payments", schema="orders")
    op.drop_constraint("ck_pay_status", "payments", schema="orders")
    op.drop_table("payment_events", schema="orders")

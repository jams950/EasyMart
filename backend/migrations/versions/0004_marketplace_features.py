"""marketplace features: wishlist, store follows, reviews, product gallery and video, discounts,
store cover, customer addresses, promo banners, bank transfer.

Additive only: new tables and nullable (or defaulted) columns. No existing row is changed except
that the new sold_count counter is filled in from already-completed orders.

Revision ID: 0004
Revises: 0003
"""
import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

TS = lambda: [  # noqa: E731
    sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
]


def upgrade() -> None:
    # ---------------------------------------------------------------- identity
    op.add_column("users", sa.Column("avatar_url", sa.String(500)), schema="identity")
    op.add_column("stores", sa.Column("cover_url", sa.String(500)), schema="identity")
    op.create_table(
        "customer_addresses",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("user_id", sa.BigInteger, sa.ForeignKey("identity.users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("label", sa.String(40), nullable=False, server_default="Home"),
        sa.Column("recipient_name", sa.String(150), nullable=False),
        sa.Column("phone", sa.String(40), nullable=False),
        sa.Column("municipality", sa.String(80), nullable=False),
        sa.Column("barangay", sa.String(100), nullable=False),
        sa.Column("street", sa.String(200), nullable=False),
        sa.Column("landmark", sa.String(200)),
        sa.Column("is_default", sa.Boolean, nullable=False, server_default=sa.false()),
        *TS(),
        schema="identity",
    )

    # ---------------------------------------------------------------- catalog
    op.add_column("store_directory", sa.Column("cover_url", sa.String(500)), schema="catalog")
    op.add_column("store_products", sa.Column("compare_at_price", sa.Numeric(12, 2)), schema="catalog")
    op.add_column("store_products", sa.Column("video_url", sa.String(500)), schema="catalog")
    op.add_column("store_products", sa.Column("sold_count", sa.Integer, nullable=False, server_default="0"), schema="catalog")
    op.add_column("store_products", sa.Column("rating_avg", sa.Numeric(3, 2)), schema="catalog")
    op.add_column("store_products", sa.Column("rating_count", sa.Integer, nullable=False, server_default="0"), schema="catalog")
    op.create_check_constraint("ck_compare_at_price", "store_products",
                               "compare_at_price is null or compare_at_price >= 0", schema="catalog")
    op.create_index("ix_store_products_sold", "store_products", ["sold_count"], schema="catalog")

    op.create_table(
        "product_images",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("store_product_id", sa.BigInteger, sa.ForeignKey("catalog.store_products.id", ondelete="CASCADE"),
                  nullable=False, index=True),
        sa.Column("url", sa.String(500), nullable=False),
        sa.Column("position", sa.Integer, nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        schema="catalog",
    )
    op.create_table(
        "wishlist_items",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("user_id", sa.BigInteger, nullable=False, index=True),
        sa.Column("store_product_id", sa.BigInteger, sa.ForeignKey("catalog.store_products.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("user_id", "store_product_id", name="uq_wishlist_user_listing"),
        schema="catalog",
    )
    op.create_table(
        "store_follows",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("user_id", sa.BigInteger, nullable=False, index=True),
        sa.Column("store_id", sa.BigInteger, sa.ForeignKey("catalog.store_directory.store_id", ondelete="CASCADE"),
                  nullable=False, index=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("user_id", "store_id", name="uq_follow_user_store"),
        schema="catalog",
    )
    op.create_table(
        "promo_banners",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("subtitle", sa.String(255)),
        sa.Column("image_url", sa.String(500)),
        sa.Column("link_url", sa.String(300)),
        sa.Column("cta_label", sa.String(40)),
        sa.Column("tone", sa.String(20), nullable=False, server_default="navy"),
        sa.Column("position", sa.Integer, nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean, nullable=False, server_default=sa.true()),
        sa.Column("starts_at", sa.DateTime(timezone=True)),
        sa.Column("ends_at", sa.DateTime(timezone=True)),
        *TS(),
        schema="catalog",
    )

    # ---------------------------------------------------------------- orders
    op.create_table(
        "product_reviews",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("order_id", sa.BigInteger, sa.ForeignKey("orders.orders.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("order_item_id", sa.BigInteger, sa.ForeignKey("orders.order_items.id", ondelete="CASCADE"), nullable=False),
        sa.Column("store_product_id", sa.BigInteger, nullable=False, index=True),
        sa.Column("store_id", sa.BigInteger, nullable=False, index=True),
        sa.Column("customer_user_id", sa.BigInteger, nullable=False, index=True),
        sa.Column("customer_name", sa.String(150), nullable=False),
        sa.Column("rating", sa.SmallInteger, nullable=False),
        sa.Column("comment", sa.Text),
        sa.Column("seller_reply", sa.Text),
        *TS(),
        sa.UniqueConstraint("order_item_id", name="uq_review_order_item"),
        sa.CheckConstraint("rating between 1 and 5", name="ck_review_rating"),
        schema="orders",
    )
    op.drop_constraint("ck_pay_method", "payments", schema="orders", type_="check")
    op.create_check_constraint(
        "ck_pay_method", "payments",
        "method in ('cash','simulated_gcash','simulated_maya','simulated_card','simulated_ewallet','bank_transfer')",
        schema="orders")

    # Fill the new sold counter from orders that were already completed.
    op.execute("""
        UPDATE catalog.store_products sp SET sold_count = s.qty
        FROM (SELECT oi.store_product_id, SUM(oi.quantity) AS qty
              FROM orders.order_items oi JOIN orders.orders o ON o.id = oi.order_id
              WHERE o.status = 'completed' GROUP BY oi.store_product_id) s
        WHERE sp.id = s.store_product_id
    """)


def downgrade() -> None:
    op.drop_constraint("ck_pay_method", "payments", schema="orders", type_="check")
    op.create_check_constraint(
        "ck_pay_method", "payments",
        "method in ('cash','simulated_gcash','simulated_maya','simulated_card','simulated_ewallet')", schema="orders")
    op.drop_table("product_reviews", schema="orders")
    for t in ("promo_banners", "store_follows", "wishlist_items", "product_images"):
        op.drop_table(t, schema="catalog")
    op.drop_index("ix_store_products_sold", "store_products", schema="catalog")
    op.drop_constraint("ck_compare_at_price", "store_products", schema="catalog", type_="check")
    for c in ("rating_count", "rating_avg", "sold_count", "video_url", "compare_at_price"):
        op.drop_column("store_products", c, schema="catalog")
    op.drop_column("store_directory", "cover_url", schema="catalog")
    op.drop_table("customer_addresses", schema="identity")
    op.drop_column("stores", "cover_url", schema="identity")
    op.drop_column("users", "avatar_url", schema="identity")

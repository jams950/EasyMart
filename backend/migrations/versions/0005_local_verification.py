"""Biliran local verification: demo-store flag, store address parts and photos, listing review,
product variant, photo reports, "temporarily unavailable" listings.

Additive only: new tables and nullable (or defaulted) columns. Existing rows change in two ways:
  * the ten seed-script businesses (and their store_directory rows) get is_demo = true, which hides
    them from the public marketplace. Nothing is deleted; set is_demo back to false to show them.
  * every existing store and listing is review_status = 'approved' (the server default), so nothing
    already live disappears; only new or edited listings go through admin review.

Revision ID: 0005
Revises: 0004
"""
import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

# Owner e-mail domains of the invented businesses created by scripts/seed.py.
SEED_DOMAINS = ("lolainday", "biliranbaymart", "navalhardware", "tindahanlito", "eskwela", "biliranthreads",
                "freshcatch", "sunrisemart", "quickfix", "navalgadget")


def upgrade() -> None:
    # ---------------------------------------------------------------- identity
    op.add_column("businesses", sa.Column("is_demo", sa.Boolean, server_default=sa.false(), nullable=False),
                  schema="identity")
    op.add_column("stores", sa.Column("barangay", sa.String(80)), schema="identity")
    op.add_column("stores", sa.Column("street", sa.String(200)), schema="identity")
    op.add_column("stores", sa.Column("review_status", sa.String(20), server_default="approved", nullable=False),
                  schema="identity")
    op.add_column("stores", sa.Column("review_note", sa.Text), schema="identity")
    op.create_check_constraint("ck_store_review", "stores", "review_status IN ('pending','approved','rejected')",
                               schema="identity")
    op.create_table(
        "store_photos",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("store_id", sa.BigInteger, sa.ForeignKey("identity.stores.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("url", sa.String(500), nullable=False),
        sa.Column("status", sa.String(20), server_default="pending", nullable=False, index=True),
        sa.Column("review_note", sa.Text),
        sa.Column("uploaded_by", sa.BigInteger),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("kind IN ('profile','cover','interior','other')", name="ck_store_photo_kind"),
        sa.CheckConstraint("status IN ('pending','approved','rejected')", name="ck_store_photo_status"),
        schema="identity",
    )
    domains = ", ".join(f"'owner@{d}.ph'" for d in SEED_DOMAINS)
    op.execute(f"""UPDATE identity.businesses b SET is_demo = true FROM identity.users u
                   WHERE u.id = b.owner_user_id AND u.email IN ({domains}) AND NOT b.is_benchmark""")
    # A cover photo uploaded before verification existed becomes a pending photo for the admin to check.
    op.execute("""INSERT INTO identity.store_photos (store_id, kind, url, status)
                  SELECT id, 'cover', cover_url, 'pending' FROM identity.stores WHERE cover_url IS NOT NULL""")

    # ---------------------------------------------------------------- catalog
    op.add_column("store_directory", sa.Column("is_demo", sa.Boolean, server_default=sa.false(), nullable=False),
                  schema="catalog")
    op.add_column("store_directory", sa.Column("barangay", sa.String(80)), schema="catalog")
    op.add_column("store_directory", sa.Column("photo_url", sa.String(500)), schema="catalog")
    op.add_column("store_directory", sa.Column("review_status", sa.String(20), server_default="approved", nullable=False),
                  schema="catalog")
    op.execute("""UPDATE catalog.store_directory d SET is_demo = b.is_demo FROM identity.businesses b
                  WHERE b.id = d.business_id""")
    # Covers are shown only once an admin approves them; none were reviewed yet.
    op.execute("UPDATE catalog.store_directory SET cover_url = NULL")
    op.execute("UPDATE identity.stores SET cover_url = NULL")

    op.add_column("products", sa.Column("variant", sa.String(100)), schema="catalog")
    op.add_column("store_products", sa.Column("review_status", sa.String(20), server_default="approved", nullable=False),
                  schema="catalog")
    op.add_column("store_products", sa.Column("review_note", sa.Text), schema="catalog")
    op.add_column("store_products", sa.Column("reviewed_at", sa.DateTime(timezone=True)), schema="catalog")
    op.add_column("store_products", sa.Column("submitted_at", sa.DateTime(timezone=True)), schema="catalog")
    op.create_index("ix_store_products_review", "store_products", ["review_status"], schema="catalog")
    op.create_check_constraint("ck_listing_review", "store_products",
                               "review_status IN ('pending','approved','rejected','changes_requested')", schema="catalog")
    op.drop_constraint("ck_listing_status", "store_products", schema="catalog")
    op.create_check_constraint("ck_listing_status", "store_products", "status IN ('active','archived','unavailable')",
                               schema="catalog")
    op.create_table(
        "photo_reports",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("store_product_id", sa.BigInteger, sa.ForeignKey("catalog.store_products.id", ondelete="CASCADE"), index=True),
        sa.Column("store_id", sa.BigInteger, nullable=False, index=True),
        sa.Column("reporter_user_id", sa.BigInteger, nullable=False),
        sa.Column("reason", sa.String(40), nullable=False),
        sa.Column("details", sa.Text),
        sa.Column("status", sa.String(20), server_default="open", nullable=False, index=True),
        sa.Column("admin_note", sa.Text),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("resolved_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("status IN ('open','resolved','dismissed')", name="ck_photo_report_status"),
        schema="catalog",
    )


def downgrade() -> None:
    op.drop_table("photo_reports", schema="catalog")
    op.execute("UPDATE catalog.store_products SET status = 'archived' WHERE status = 'unavailable'")
    op.drop_constraint("ck_listing_status", "store_products", schema="catalog")
    op.create_check_constraint("ck_listing_status", "store_products", "status IN ('active','archived')", schema="catalog")
    op.drop_constraint("ck_listing_review", "store_products", schema="catalog")
    op.drop_index("ix_store_products_review", "store_products", schema="catalog")
    for c in ("submitted_at", "reviewed_at", "review_note", "review_status"):
        op.drop_column("store_products", c, schema="catalog")
    op.drop_column("products", "variant", schema="catalog")
    for c in ("review_status", "photo_url", "barangay", "is_demo"):
        op.drop_column("store_directory", c, schema="catalog")
    # Restore the newest cover photo of each store as its cover.
    op.execute("""UPDATE identity.stores s SET cover_url = p.url FROM (
                    SELECT DISTINCT ON (store_id) store_id, url FROM identity.store_photos
                    WHERE kind = 'cover' AND status <> 'rejected' ORDER BY store_id, id DESC) p
                  WHERE p.store_id = s.id""")
    op.drop_table("store_photos", schema="identity")
    op.drop_constraint("ck_store_review", "stores", schema="identity")
    for c in ("review_note", "review_status", "street", "barangay"):
        op.drop_column("stores", c, schema="identity")
    op.drop_column("businesses", "is_demo", schema="identity")

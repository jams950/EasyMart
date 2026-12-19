"""Biliran business directory and store map.

Additive only: one new table, identity.directory_listings. No existing table or row changes.
A listing is information about a local business (name, category, municipality, barangay, address,
coordinates, images, verification and operating status) that an admin approves before it shows on the
public map. It may point to a registered EasyMart store (linked_store_id).

Revision ID: 0007
Revises: 0006
"""
import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None

CATEGORIES = ("mall", "supermarket", "grocery", "public_market", "pharmacy", "hardware", "construction",
              "general_merchandise", "other")
VERIFICATION = ("verified", "partially_verified", "unverified", "not_found")
OPERATING = ("operating", "temporarily_closed", "permanently_closed", "unknown")
REVIEW = ("pending", "approved", "rejected")


def _in(col, values):
    return f"{col} in (" + ",".join(f"'{v}'" for v in values) + ")"


def upgrade() -> None:
    op.create_table(
        "directory_listings",
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("name", sa.String(150), nullable=False),
        sa.Column("also_known_as", sa.String(150)),
        sa.Column("category", sa.String(30), nullable=False, index=True),
        sa.Column("municipality", sa.String(80), nullable=False, index=True),
        sa.Column("barangay", sa.String(100)),
        sa.Column("address", sa.String(300), nullable=False),
        sa.Column("latitude", sa.Numeric(9, 7)),
        sa.Column("longitude", sa.Numeric(10, 7)),
        sa.Column("logo_url", sa.String(500)),
        sa.Column("storefront_url", sa.String(500)),
        sa.Column("logo_source_url", sa.String(500)),
        sa.Column("storefront_source_url", sa.String(500)),
        sa.Column("verification_status", sa.String(20), nullable=False, server_default="unverified"),
        sa.Column("image_verification_status", sa.String(20), nullable=False, server_default="not_found"),
        sa.Column("operating_status", sa.String(20), nullable=False, server_default="unknown"),
        sa.Column("review_status", sa.String(20), nullable=False, server_default="pending", index=True),
        sa.Column("source", sa.String(20), nullable=False, server_default="admin"),
        sa.Column("source_ref", sa.String(60)),
        sa.Column("linked_store_id", sa.BigInteger, sa.ForeignKey("identity.stores.id", ondelete="SET NULL")),
        sa.Column("remarks", sa.Text),
        sa.Column("reviewed_by", sa.BigInteger),
        sa.Column("reviewed_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint(_in("category", CATEGORIES), name="ck_dir_category"),
        sa.CheckConstraint(_in("verification_status", VERIFICATION), name="ck_dir_verification"),
        sa.CheckConstraint(_in("image_verification_status", VERIFICATION), name="ck_dir_image_verification"),
        sa.CheckConstraint(_in("operating_status", OPERATING), name="ck_dir_operating"),
        sa.CheckConstraint(_in("review_status", REVIEW), name="ck_dir_review"),
        sa.CheckConstraint("(latitude IS NULL) = (longitude IS NULL)", name="ck_dir_coords_pair"),
        sa.CheckConstraint("latitude IS NULL OR (latitude BETWEEN 11.3 AND 11.9 AND longitude BETWEEN 124.2 AND 124.7)",
                           name="ck_dir_coords_biliran"),
        sa.UniqueConstraint("source_ref", name="uq_dir_source_ref"),
        schema="identity",
    )
    # One listing per business name per municipality (case-insensitive), so imports cannot duplicate.
    op.execute("CREATE UNIQUE INDEX uq_dir_name_municipality ON identity.directory_listings "
               "(lower(name), municipality)")


def downgrade() -> None:
    op.drop_table("directory_listings", schema="identity")

"""persist captain engine settings (is_enabled, model, temperature) to DB

Revision ID: 021
Revises: 020
Create Date: 2026-09-08
"""
from alembic import op
import sqlalchemy as sa

revision = "021"
down_revision = "020"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "captain_engine_settings",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("company_uuid", sa.String(36), nullable=False, unique=True, index=True),
        sa.Column("is_enabled", sa.Boolean, nullable=False, server_default=sa.true()),
        sa.Column("default_model_name", sa.String(100), nullable=True),
        sa.Column("default_temperature", sa.Float, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), onupdate=sa.func.now()),
    )


def downgrade():
    op.drop_table("captain_engine_settings")

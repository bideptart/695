"""create composio_app_verification_tools

Revision ID: 022
Revises: 021
Create Date: 2026-09-08

Renumbered from 021 to 022 on 2026-09-09. It landed a day after
021_captain_engine_settings, which had already claimed 021, so alembic saw
two revisions with the same id and two heads and refused to resolve `head`
at all. The later arrival moves, which is the same fix this project applied
to the earlier 010-012 and 017 collisions. The two tables are independent,
so chaining this after 021 rather than beside it changes nothing about what
gets created.
"""
from alembic import op
import sqlalchemy as sa

revision = "022"
down_revision = "021"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "composio_app_verification_tools",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("app_name", sa.String(255), nullable=False),
        sa.Column("tool_slug", sa.String(255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index(
        "ix_composio_app_verification_tools_app_name",
        "composio_app_verification_tools", ["app_name"], unique=True,
    )


def downgrade():
    op.drop_table("composio_app_verification_tools")

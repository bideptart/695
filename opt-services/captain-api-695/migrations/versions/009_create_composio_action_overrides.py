"""create captain_composio_action_overrides

Revision ID: 009
Revises: 008
Create Date: 2026-09-02
"""
from alembic import op
import sqlalchemy as sa

revision = "009"
down_revision = "008"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "captain_composio_action_overrides",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("account_id", sa.BigInteger, nullable=False),
        sa.Column("composio_tool_slug", sa.String(255), nullable=False),
        sa.Column("display_name", sa.String(255), nullable=True),
        sa.Column("description", sa.Text, nullable=True),
        sa.Column("when_to_use", sa.Text, nullable=True),
        sa.Column("enabled", sa.Boolean, nullable=False, server_default="true"),
        sa.Column("default_parameters", sa.JSON, nullable=True),
        sa.Column("hidden_parameters", sa.JSON, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("account_id", "composio_tool_slug", name="uq_composio_override_account_slug"),
    )
    op.create_index("ix_captain_composio_overrides_account_id", "captain_composio_action_overrides", ["account_id"])


def downgrade():
    op.drop_table("captain_composio_action_overrides")

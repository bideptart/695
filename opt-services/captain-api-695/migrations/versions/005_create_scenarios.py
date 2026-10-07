"""create captain_scenarios

Revision ID: 005
Revises: 004
Create Date: 2026-09-02
"""
from alembic import op
import sqlalchemy as sa

revision = "005"
down_revision = "004"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "captain_scenarios",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("account_id", sa.BigInteger, nullable=False),
        sa.Column("assistant_id", sa.BigInteger, nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("description", sa.Text, nullable=True),
        sa.Column("instruction", sa.Text, nullable=False),
        sa.Column("enabled", sa.Boolean, nullable=False, server_default="true"),
        sa.Column("tools", sa.JSON, nullable=True, server_default="[]"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_captain_scenarios_account_id", "captain_scenarios", ["account_id"])
    op.create_index("ix_captain_scenarios_assistant_id", "captain_scenarios", ["assistant_id"])
    op.create_index("ix_captain_scenarios_enabled", "captain_scenarios", ["enabled"])


def downgrade():
    op.drop_table("captain_scenarios")

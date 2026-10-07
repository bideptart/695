"""create captain_template_submissions

Revision ID: 007
Revises: 006
Create Date: 2026-09-02
"""
from alembic import op
import sqlalchemy as sa

revision = "007"
down_revision = "006"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "captain_template_submissions",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("account_id", sa.BigInteger, nullable=False),
        sa.Column("custom_tool_id", sa.BigInteger, nullable=True),
        sa.Column("contact_id", sa.BigInteger, nullable=True),
        sa.Column("submitted_data", sa.JSON, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_captain_template_submissions_account_id", "captain_template_submissions", ["account_id"])
    op.create_index("ix_captain_template_submissions_custom_tool_id", "captain_template_submissions", ["custom_tool_id"])


def downgrade():
    op.drop_table("captain_template_submissions")

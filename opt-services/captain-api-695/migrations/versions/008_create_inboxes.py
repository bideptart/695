"""create captain_inboxes

Revision ID: 008
Revises: 007
Create Date: 2026-09-02
"""
from alembic import op
import sqlalchemy as sa

revision = "008"
down_revision = "007"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "captain_inboxes",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("account_id", sa.BigInteger, nullable=False),
        sa.Column("captain_assistant_id", sa.BigInteger, nullable=False),
        sa.Column("inbox_id", sa.BigInteger, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("captain_assistant_id", "inbox_id", name="uq_captain_inbox"),
    )
    op.create_index("ix_captain_inboxes_account_id", "captain_inboxes", ["account_id"])
    op.create_index("ix_captain_inboxes_assistant_id", "captain_inboxes", ["captain_assistant_id"])


def downgrade():
    op.drop_table("captain_inboxes")

"""add priority, labels and snoozed_until to captain_conversations

Revision ID: 015
Revises: 014
Create Date: 2026-09-07

`status` (already VARCHAR(10)) now also carries 'pending' and 'snoozed', matching
Chatwoot's open/resolved/pending/snoozed. No schema change needed for that.
"""
from alembic import op
import sqlalchemy as sa

revision = "015"
down_revision = "014"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("captain_conversations", sa.Column("priority", sa.String(10), nullable=True))
    op.add_column(
        "captain_conversations",
        sa.Column("labels", sa.JSON, nullable=False, server_default="[]"),
    )
    op.add_column(
        "captain_conversations",
        sa.Column("snoozed_until", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade():
    op.drop_column("captain_conversations", "snoozed_until")
    op.drop_column("captain_conversations", "labels")
    op.drop_column("captain_conversations", "priority")

"""add blocked flag to captain_conversations

Revision ID: 016
Revises: 015
Create Date: 2026-09-07
"""
from alembic import op
import sqlalchemy as sa

revision = "016"
down_revision = "015"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "captain_conversations",
        sa.Column("blocked", sa.Boolean, nullable=False, server_default=sa.false()),
    )


def downgrade():
    op.drop_column("captain_conversations", "blocked")

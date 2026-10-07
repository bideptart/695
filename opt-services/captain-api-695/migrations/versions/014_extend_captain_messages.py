"""extend captain_messages with message_type and author_name

Revision ID: 014
Revises: 013
Create Date: 2026-09-07

Adds:
  - message_type: 'text' (visitor / assistant / agent chat), 'note' (agent-only
    private note), 'activity' (system event line). Existing rows are all 'text'.
  - author_name: who performed the action / wrote the note, for dashboard display.
"""
from alembic import op
import sqlalchemy as sa

revision = "014"
down_revision = "013"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "captain_messages",
        sa.Column("message_type", sa.String(12), nullable=False, server_default="text"),
    )
    op.add_column("captain_messages", sa.Column("author_name", sa.String(255), nullable=True))
    op.create_index(
        "ix_captain_messages_conversation_type",
        "captain_messages",
        ["conversation_id", "message_type"],
    )


def downgrade():
    op.drop_index("ix_captain_messages_conversation_type", table_name="captain_messages")
    op.drop_column("captain_messages", "author_name")
    op.drop_column("captain_messages", "message_type")

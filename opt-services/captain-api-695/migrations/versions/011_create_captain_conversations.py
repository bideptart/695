"""create captain_conversations + captain_messages for persisted widget chats

Revision ID: 011
Revises: 010
Create Date: 2026-09-04
"""
from alembic import op
import sqlalchemy as sa

revision = "011"
down_revision = "010"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "captain_conversations",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("account_id", sa.BigInteger, nullable=False),
        sa.Column("inbox_id", sa.BigInteger, nullable=True),
        sa.Column("captain_assistant_id", sa.BigInteger, nullable=True),
        sa.Column("session_key", sa.String(64), nullable=False),
        sa.Column("visitor_name", sa.String(255), nullable=True),
        sa.Column("visitor_email", sa.String(255), nullable=True),
        sa.Column("page_url", sa.Text, nullable=True),
        sa.Column("owner", sa.String(10), nullable=False, server_default="ai"),
        sa.Column("last_message_snippet", sa.Text, nullable=True),
        sa.Column("last_message_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_captain_conversations_account_id", "captain_conversations", ["account_id"])
    op.create_index("ix_captain_conversations_inbox_id", "captain_conversations", ["inbox_id"])
    op.create_index("ix_captain_conversations_captain_assistant_id", "captain_conversations", ["captain_assistant_id"])
    op.create_index("ix_captain_conversations_session_key", "captain_conversations", ["session_key"])
    op.create_index(
        "uq_captain_conversations_inbox_session", "captain_conversations", ["inbox_id", "session_key"], unique=True,
    )
    op.create_index(
        "uq_captain_conversations_assistant_session", "captain_conversations", ["captain_assistant_id", "session_key"], unique=True,
    )

    op.create_table(
        "captain_messages",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("conversation_id", sa.BigInteger, sa.ForeignKey("captain_conversations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("role", sa.String(10), nullable=False),
        sa.Column("content", sa.Text, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_captain_messages_conversation_id", "captain_messages", ["conversation_id"])
    op.create_index("ix_captain_messages_created_at", "captain_messages", ["created_at"])


def downgrade():
    op.drop_table("captain_messages")
    op.drop_table("captain_conversations")

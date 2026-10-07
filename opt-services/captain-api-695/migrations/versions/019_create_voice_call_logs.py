"""create captain_voice_call_logs

Revision ID: 019
Revises: 018
Create Date: 2026-09-07
"""
from alembic import op
import sqlalchemy as sa

revision = "019"
down_revision = "018"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "captain_voice_call_logs",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("account_id", sa.BigInteger, nullable=False),
        sa.Column("captain_assistant_id", sa.BigInteger, nullable=True),
        sa.Column("voice_channel_id", sa.BigInteger, nullable=True),
        sa.Column("conversation_id", sa.String(128), nullable=True),
        sa.Column("call_sid", sa.String(128), nullable=True),
        sa.Column("from_number", sa.String(64), nullable=True),
        sa.Column("to_number", sa.String(64), nullable=True),
        sa.Column("duration_seconds", sa.Integer, default=0, nullable=False),
        sa.Column("recording_url", sa.Text, nullable=True),
        sa.Column("transcript", sa.JSON, nullable=True),
        sa.Column("outcome", sa.String(32), default="resolved", nullable=False),
        sa.Column("summary", sa.Text, nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_captain_voice_call_logs_account_id", "captain_voice_call_logs", ["account_id"])
    op.create_index("ix_captain_voice_call_logs_assistant_id", "captain_voice_call_logs", ["captain_assistant_id"])
    op.create_index("ix_captain_voice_call_logs_channel_id", "captain_voice_call_logs", ["voice_channel_id"])
    op.create_index("ix_captain_voice_call_logs_conversation_id", "captain_voice_call_logs", ["conversation_id"])
    op.create_index("ix_captain_voice_call_logs_call_sid", "captain_voice_call_logs", ["call_sid"])


def downgrade():
    op.drop_table("captain_voice_call_logs")

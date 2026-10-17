"""analytics logs: AI turns, AI tool calls, Copilot usage

Revision ID: 030
Revises: 029
Create Date: 2026-10-16

Three new tables, nothing existing is altered. Downgrade drops exactly these
three tables and the rows written since install.
"""
from alembic import op
import sqlalchemy as sa

revision = "030"
down_revision = "029"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "captain_ai_turn_logs",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("company_uuid", sa.String(36), nullable=False),
        sa.Column("assistant_id", sa.BigInteger, nullable=True),
        sa.Column("channel", sa.String(16), nullable=False),
        sa.Column("conversation_id", sa.String(64), nullable=True),
        sa.Column("question", sa.Text, nullable=True),
        sa.Column("question_key", sa.String(255), nullable=True),
        sa.Column("kb_checked", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("kb_best_distance", sa.Float, nullable=True),
        sa.Column("lookup_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("lookup_best_distance", sa.Float, nullable=True),
        sa.Column("faq_ids", sa.JSON, nullable=True),
        sa.Column("handoff", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("termination_reason", sa.String(32), nullable=True),
        sa.Column("handoff_reason", sa.String(255), nullable=True),
        sa.Column("tool_calls", sa.Integer, nullable=False, server_default="0"),
        sa.Column("tool_failures", sa.Integer, nullable=False, server_default="0"),
        sa.Column("latency_ms", sa.Integer, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_captain_ai_turn_logs_company_created", "captain_ai_turn_logs", ["company_uuid", "created_at"])

    op.create_table(
        "captain_ai_tool_call_logs",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("company_uuid", sa.String(36), nullable=False),
        sa.Column("assistant_id", sa.BigInteger, nullable=True),
        sa.Column("channel", sa.String(16), nullable=False),
        sa.Column("conversation_id", sa.String(64), nullable=True),
        sa.Column("tool_name", sa.String(128), nullable=False),
        sa.Column("tool_kind", sa.String(16), nullable=False),
        sa.Column("app", sa.String(64), nullable=True),
        sa.Column("ok", sa.Boolean, nullable=False),
        sa.Column("latency_ms", sa.Integer, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_captain_ai_tool_call_logs_company_created", "captain_ai_tool_call_logs", ["company_uuid", "created_at"])

    op.create_table(
        "captain_copilot_usage_logs",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("company_uuid", sa.String(36), nullable=False),
        sa.Column("user_uuid", sa.String(64), nullable=True),
        sa.Column("action", sa.String(32), nullable=False),
        sa.Column("surface", sa.String(16), nullable=False),
        sa.Column("ok", sa.Boolean, nullable=False),
        sa.Column("status_code", sa.Integer, nullable=True),
        sa.Column("latency_ms", sa.Integer, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_captain_copilot_usage_logs_company_created", "captain_copilot_usage_logs", ["company_uuid", "created_at"])
    op.create_index("ix_captain_copilot_usage_logs_company_user", "captain_copilot_usage_logs", ["company_uuid", "user_uuid"])


def downgrade():
    op.drop_index("ix_captain_copilot_usage_logs_company_user", table_name="captain_copilot_usage_logs")
    op.drop_index("ix_captain_copilot_usage_logs_company_created", table_name="captain_copilot_usage_logs")
    op.drop_table("captain_copilot_usage_logs")
    op.drop_index("ix_captain_ai_tool_call_logs_company_created", table_name="captain_ai_tool_call_logs")
    op.drop_table("captain_ai_tool_call_logs")
    op.drop_index("ix_captain_ai_turn_logs_company_created", table_name="captain_ai_turn_logs")
    op.drop_table("captain_ai_turn_logs")

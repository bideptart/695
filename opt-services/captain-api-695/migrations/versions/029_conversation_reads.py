"""per-agent last-read timestamps for captain conversations

Revision ID: 029
Revises: 028
Create Date: 2026-09-18
"""
from alembic import op
import sqlalchemy as sa

revision = "029"
down_revision = "028"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "captain_conversation_reads",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("conversation_id", sa.BigInteger, nullable=False, index=True),
        sa.Column("agent_user_uuid", sa.String(64), nullable=False, index=True),
        sa.Column(
            "last_read_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint(
            "conversation_id",
            "agent_user_uuid",
            name="uq_captain_conversation_reads_convo_agent",
        ),
    )


def downgrade():
    op.drop_table("captain_conversation_reads")

"""create captain_assistant_responses (faqs)

Revision ID: 004
Revises: 003
Create Date: 2026-09-02
"""
from alembic import op
import sqlalchemy as sa

revision = "004"
down_revision = "003"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "captain_assistant_responses",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("account_id", sa.BigInteger, nullable=False),
        sa.Column("assistant_id", sa.BigInteger, nullable=False),
        sa.Column("documentable_id", sa.BigInteger, nullable=True),
        sa.Column("documentable_type", sa.String(100), nullable=True),
        sa.Column("question", sa.String(1000), nullable=False),
        sa.Column("answer", sa.Text, nullable=False),
        sa.Column("embedding", sa.Text, nullable=True),  # stored as vector(1536) via pgvector
        sa.Column("status", sa.Integer, nullable=False, server_default="1"),
        sa.Column("edited", sa.Boolean, nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.execute("ALTER TABLE captain_assistant_responses ALTER COLUMN embedding TYPE vector(1536) USING NULL")
    op.execute(
        "CREATE INDEX vector_idx_faq_embedding ON captain_assistant_responses "
        "USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100)"
    )
    op.create_index("ix_captain_assistant_responses_account_id", "captain_assistant_responses", ["account_id"])
    op.create_index("ix_captain_assistant_responses_assistant_id", "captain_assistant_responses", ["assistant_id"])
    op.create_index("ix_captain_assistant_responses_status", "captain_assistant_responses", ["status"])


def downgrade():
    op.drop_table("captain_assistant_responses")

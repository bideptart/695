"""create captain_documents

Revision ID: 003
Revises: 002
Create Date: 2026-09-02
"""
from alembic import op
import sqlalchemy as sa

revision = "003"
down_revision = "002"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "captain_documents",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("account_id", sa.BigInteger, nullable=False),
        sa.Column("assistant_id", sa.BigInteger, nullable=False),
        sa.Column("name", sa.String(255), nullable=True),
        sa.Column("external_link", sa.String(2048), nullable=False),
        sa.Column("content", sa.Text, nullable=True),
        sa.Column("status", sa.Integer, nullable=False, server_default="0"),
        sa.Column("sync_status", sa.Integer, nullable=True),
        sa.Column("last_synced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_sync_attempted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("metadata", sa.JSON, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("assistant_id", "external_link", name="uq_document_assistant_link"),
    )
    op.create_index("ix_captain_documents_account_id", "captain_documents", ["account_id"])
    op.create_index("ix_captain_documents_assistant_id", "captain_documents", ["assistant_id"])
    op.create_index("ix_captain_documents_status", "captain_documents", ["status"])


def downgrade():
    op.drop_table("captain_documents")

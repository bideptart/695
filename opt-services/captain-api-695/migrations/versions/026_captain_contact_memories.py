"""contact memories mined from resolved conversations (feature_memory)

Revision ID: 026
Revises: 025
Create Date: 2026-09-16
"""
from alembic import op
import sqlalchemy as sa

revision = "026"
down_revision = "025"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "captain_contact_memories",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("company_uuid", sa.String(36), nullable=False, index=True),
        sa.Column("contact_id", sa.BigInteger, nullable=False, index=True),
        sa.Column("assistant_id", sa.BigInteger, nullable=True, index=True),
        sa.Column("conversation_id", sa.BigInteger, nullable=True, index=True),
        sa.Column("content", sa.Text, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), onupdate=sa.func.now(), nullable=False),
    )
    # The read path always filters on both, newest first.
    op.create_index(
        "ix_contact_memories_tenant_contact",
        "captain_contact_memories",
        ["company_uuid", "contact_id"],
    )


def downgrade():
    op.drop_index("ix_contact_memories_tenant_contact", table_name="captain_contact_memories")
    op.drop_table("captain_contact_memories")

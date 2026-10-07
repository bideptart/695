"""create captain_contacts + add contact_id to captain_conversations

Revision ID: 012
Revises: 011
Create Date: 2026-09-04
"""
from alembic import op
import sqlalchemy as sa

revision = "012"
down_revision = "011"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "captain_contacts",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("account_id", sa.BigInteger, nullable=False),
        sa.Column("inbox_id", sa.BigInteger, nullable=False),
        sa.Column("external_id", sa.String(255), nullable=False),
        sa.Column("name", sa.String(255), nullable=True),
        sa.Column("email", sa.String(255), nullable=True),
        sa.Column("phone_number", sa.String(255), nullable=True),
        sa.Column("avatar_url", sa.Text, nullable=True),
        sa.Column("custom_attributes", sa.JSON, nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_captain_contacts_account_id", "captain_contacts", ["account_id"])
    op.create_index("ix_captain_contacts_inbox_id", "captain_contacts", ["inbox_id"])
    op.create_index("ix_captain_contacts_external_id", "captain_contacts", ["external_id"])
    op.create_index(
        "uq_captain_contacts_inbox_external", "captain_contacts", ["inbox_id", "external_id"], unique=True,
    )

    op.add_column("captain_conversations", sa.Column("contact_id", sa.BigInteger, nullable=True))
    op.create_index("ix_captain_conversations_contact_id", "captain_conversations", ["contact_id"])


def downgrade():
    op.drop_index("ix_captain_conversations_contact_id", "captain_conversations")
    op.drop_column("captain_conversations", "contact_id")
    op.drop_table("captain_contacts")

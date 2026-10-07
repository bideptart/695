"""create captain_voice_channels

Revision ID: 018
Revises: 017
Create Date: 2026-09-07
"""
from alembic import op
import sqlalchemy as sa

revision = "018"
down_revision = "017"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "captain_voice_channels",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("account_id", sa.BigInteger, nullable=False),
        sa.Column("captain_assistant_id", sa.BigInteger, nullable=False),
        sa.Column("phone_number", sa.String(64), nullable=False),
        sa.Column("label", sa.String(255), nullable=True),
        sa.Column("did_uuid", sa.String(64), nullable=True),
        sa.Column("transfer_number", sa.String(64), nullable=True),
        sa.Column("enabled", sa.Boolean, nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("account_id", "phone_number", name="uq_captain_voice_channel_phone"),
    )
    op.create_index("ix_captain_voice_channels_account_id", "captain_voice_channels", ["account_id"])
    op.create_index("ix_captain_voice_channels_assistant_id", "captain_voice_channels", ["captain_assistant_id"])
    op.create_index("ix_captain_voice_channels_phone_number", "captain_voice_channels", ["phone_number"])


def downgrade():
    op.drop_table("captain_voice_channels")

"""extend captain_inboxes into a first-class website-channel inbox

Revision ID: 017
Revises: 016
Create Date: 2026-09-03
"""
from alembic import op
import sqlalchemy as sa

revision = "017"
down_revision = "016"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_constraint("uq_captain_inbox", "captain_inboxes", type_="unique")
    op.alter_column("captain_inboxes", "captain_assistant_id", nullable=True)
    op.alter_column("captain_inboxes", "inbox_id", nullable=True)

    op.add_column("captain_inboxes", sa.Column("name", sa.String(255), nullable=True))
    op.add_column("captain_inboxes", sa.Column("channel_type", sa.String(50), nullable=False, server_default="website"))
    op.add_column("captain_inboxes", sa.Column("website_domain", sa.String(255), nullable=True))
    op.add_column("captain_inboxes", sa.Column("enabled", sa.Boolean, nullable=False, server_default=sa.true()))
    op.add_column("captain_inboxes", sa.Column("config", sa.JSON, nullable=False, server_default="{}"))


def downgrade():
    op.drop_column("captain_inboxes", "config")
    op.drop_column("captain_inboxes", "enabled")
    op.drop_column("captain_inboxes", "website_domain")
    op.drop_column("captain_inboxes", "channel_type")
    op.drop_column("captain_inboxes", "name")

    op.alter_column("captain_inboxes", "inbox_id", nullable=False)
    op.alter_column("captain_inboxes", "captain_assistant_id", nullable=False)
    op.create_unique_constraint("uq_captain_inbox", "captain_inboxes", ["captain_assistant_id", "inbox_id"])

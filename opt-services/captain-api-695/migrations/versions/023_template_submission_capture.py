"""template/submission capture: content_type+content_attributes on messages,
message_id/conversation_id/tool_kind/tool_title on template_submissions

Revision ID: 023
Revises: 022
Create Date: 2026-09-08

NOTE on this local dev database's migration history: `alembic_version` here is
still stuck at "009" — migrations 010-021 exist as files but were never run
through `alembic upgrade` against this database. Two separate things caused
that:

  1. A now-resolved revision-id collision between an earlier website-inbox
     branch and an unrelated voice branch, both claiming 010/011/012.
  2. This file originally also claimed revision "017", colliding with the
     real `017_extend_captain_inboxes.py` — renumbered to 022 (after the
     current real head, 021) to fix that. It moved again to 023 on
     2026-09-09: a duplicate-021 collision on main was resolved by moving
     021_create_composio_app_verification_tools to 022, which is now this
     file's parent.

Every schema change through 021 — the captain_conversations/captain_messages/
captain_contacts backlog, and 020's account_id -> company_uuid tenancy switch
— was applied directly against this dev database via psql rather than through
`alembic upgrade`, to avoid running alembic through the broken graph. This
file's own two columns-sets were applied the same way. It documents the
schema for a clean install once the migration graph is actually fixed; it is
not verified to apply cleanly here.
"""
from alembic import op
import sqlalchemy as sa

revision = "023"
down_revision = "022"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("captain_messages", sa.Column("content_type", sa.String(20), nullable=True))
    op.add_column("captain_messages", sa.Column("content_attributes", sa.JSON, nullable=True))

    op.add_column("captain_template_submissions", sa.Column("message_id", sa.BigInteger, nullable=True))
    op.add_column("captain_template_submissions", sa.Column("conversation_id", sa.BigInteger, nullable=True))
    op.add_column("captain_template_submissions", sa.Column("tool_kind", sa.String(50), nullable=True))
    op.add_column("captain_template_submissions", sa.Column("tool_title", sa.String(255), nullable=True))
    op.create_index(
        "ux_template_submissions_message_id",
        "captain_template_submissions",
        ["message_id"],
        unique=True,
        postgresql_where=sa.text("message_id IS NOT NULL"),
    )


def downgrade():
    op.drop_index("ux_template_submissions_message_id", table_name="captain_template_submissions")
    op.drop_column("captain_template_submissions", "tool_title")
    op.drop_column("captain_template_submissions", "tool_kind")
    op.drop_column("captain_template_submissions", "conversation_id")
    op.drop_column("captain_template_submissions", "message_id")

    op.drop_column("captain_messages", "content_attributes")
    op.drop_column("captain_messages", "content_type")

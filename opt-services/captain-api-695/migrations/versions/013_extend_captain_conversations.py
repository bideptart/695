"""extend captain_conversations with status, assignment, and CSAT columns

Revision ID: 013
Revises: 012
Create Date: 2026-09-06
"""
from alembic import op
import sqlalchemy as sa

revision = "013"
down_revision = "012"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("captain_conversations", sa.Column("status", sa.String(10), nullable=False, server_default="open"))
    op.add_column("captain_conversations", sa.Column("assigned_agent_uuid", sa.String(64), nullable=True))
    op.add_column("captain_conversations", sa.Column("assigned_agent_name", sa.String(255), nullable=True))
    op.add_column("captain_conversations", sa.Column("csat_rating", sa.Integer, nullable=True))
    op.add_column("captain_conversations", sa.Column("csat_feedback", sa.Text, nullable=True))
    op.create_index("ix_captain_conversations_assigned_agent_uuid", "captain_conversations", ["assigned_agent_uuid"])


def downgrade():
    op.drop_index("ix_captain_conversations_assigned_agent_uuid", table_name="captain_conversations")
    op.drop_column("captain_conversations", "csat_feedback")
    op.drop_column("captain_conversations", "csat_rating")
    op.drop_column("captain_conversations", "assigned_agent_name")
    op.drop_column("captain_conversations", "assigned_agent_uuid")
    op.drop_column("captain_conversations", "status")

"""add per-minute billing fields to voice call logs

Revision ID: 027
Revises: 026
"""
from alembic import op
import sqlalchemy as sa

revision = '027'
down_revision = '026'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('captain_voice_call_logs', sa.Column('skill_used', sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column('captain_voice_call_logs', sa.Column('billable_from', sa.DateTime(timezone=True), nullable=True))
    op.add_column('captain_voice_call_logs', sa.Column('billed_minutes', sa.Integer(), nullable=False, server_default='0'))
    op.add_column('captain_voice_call_logs', sa.Column('billing_status', sa.String(32), nullable=True))


def downgrade():
    op.drop_column('captain_voice_call_logs', 'billing_status')
    op.drop_column('captain_voice_call_logs', 'billed_minutes')
    op.drop_column('captain_voice_call_logs', 'billable_from')
    op.drop_column('captain_voice_call_logs', 'skill_used')

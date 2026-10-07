"""add livekit sip trunk/rule ids to voice channels

Revision ID: 025
Revises: 024
"""
from alembic import op
import sqlalchemy as sa

revision = '025'
down_revision = '024'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('captain_voice_channels', sa.Column('livekit_sip_trunk_id', sa.String(64), nullable=True))
    op.add_column('captain_voice_channels', sa.Column('livekit_sip_dispatch_rule_id', sa.String(64), nullable=True))


def downgrade():
    op.drop_column('captain_voice_channels', 'livekit_sip_dispatch_rule_id')
    op.drop_column('captain_voice_channels', 'livekit_sip_trunk_id')

"""drop billable_from now that calls are charged once at the end

Revision ID: 028
Revises: 027
"""
from alembic import op
import sqlalchemy as sa

revision = '028'
down_revision = '027'
branch_labels = None
depends_on = None


def upgrade():
    # Marked the minute a live call qualified for metering. Calls are now billed
    # once they close, so the moment they qualified is no longer of any use.
    op.drop_column('captain_voice_call_logs', 'billable_from')


def downgrade():
    op.add_column(
        'captain_voice_call_logs',
        sa.Column('billable_from', sa.DateTime(timezone=True), nullable=True),
    )

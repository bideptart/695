"""create copilot call store (calls, turns, suggestions)

Revision ID: 010
Revises: 009
Create Date: 2026-09-07
"""
from alembic import op
import sqlalchemy as sa

revision = "010"
down_revision = "009"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "captain_copilot_calls",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("account_id", sa.BigInteger, nullable=False),
        sa.Column("sip_call_id", sa.String(255), nullable=False),
        sa.Column("socket_id", sa.String(255), nullable=True),
        sa.Column("agent_user_uuid", sa.String(64), nullable=True),
        # The tenant's FreeSWITCH domain: the only tenant discriminator on a
        # transcript event, so it is kept even though nothing routes on it yet.
        sa.Column("domain", sa.String(255), nullable=True),
        sa.Column("customer_phone", sa.String(32), nullable=True),
        sa.Column("contact_id", sa.String(64), nullable=True),
        sa.Column("direction", sa.String(16), nullable=True),
        sa.Column("queue_name", sa.String(255), nullable=True),
        sa.Column("campaign_name", sa.String(255), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("recap", sa.JSON, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("sip_call_id", name="uq_copilot_call_sip_id"),
    )
    op.create_index("ix_copilot_calls_account_id", "captain_copilot_calls", ["account_id"])
    op.create_index("ix_copilot_calls_sip_call_id", "captain_copilot_calls", ["sip_call_id"])
    op.create_index("ix_copilot_calls_agent", "captain_copilot_calls", ["agent_user_uuid"])
    op.create_index("ix_copilot_calls_phone", "captain_copilot_calls", ["customer_phone"])
    op.create_index("ix_copilot_calls_domain", "captain_copilot_calls", ["domain"])

    op.create_table(
        "captain_copilot_turns",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("sip_call_id", sa.String(255), nullable=False),
        sa.Column("seq", sa.Integer, nullable=False, server_default="0"),
        sa.Column("external_id", sa.String(255), nullable=True),
        sa.Column("speaker", sa.String(16), nullable=False),
        sa.Column("speaker_name", sa.String(255), nullable=True),
        sa.Column("text", sa.Text, nullable=False),
        sa.Column("language", sa.String(16), nullable=True),
        sa.Column("spoken_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        # Transcript events can be re-sent, so ingestion upserts on this.
        sa.UniqueConstraint("sip_call_id", "external_id", name="uq_copilot_turn_external"),
    )
    op.create_index("ix_copilot_turns_sip_call_id", "captain_copilot_turns", ["sip_call_id"])
    # The worker and the recap both read a call's turns in order.
    op.create_index("ix_copilot_turns_call_seq", "captain_copilot_turns", ["sip_call_id", "seq"])

    op.create_table(
        "captain_copilot_suggestions",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("account_id", sa.BigInteger, nullable=False),
        sa.Column("sip_call_id", sa.String(255), nullable=False),
        sa.Column("suggestion_key", sa.String(255), nullable=False),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column("level", sa.String(16), nullable=True),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("body", sa.Text, nullable=False),
        sa.Column("cites", sa.JSON, nullable=True),
        sa.Column("confidence", sa.Float, nullable=True),
        sa.Column("say_next_text", sa.Text, nullable=True),
        sa.Column("say_next_language", sa.String(16), nullable=True),
        sa.Column("trigger_seq", sa.Integer, nullable=True),
        sa.Column("vote", sa.String(8), nullable=True),
        sa.Column("vote_comment", sa.Text, nullable=True),
        sa.Column("voted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("delivered", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        # The console replaces a card by id, so a refined card supersedes its draft.
        sa.UniqueConstraint("sip_call_id", "suggestion_key", name="uq_copilot_suggestion_key"),
    )
    op.create_index("ix_copilot_suggestions_account_id", "captain_copilot_suggestions", ["account_id"])
    op.create_index("ix_copilot_suggestions_sip_call_id", "captain_copilot_suggestions", ["sip_call_id"])


def downgrade():
    op.drop_table("captain_copilot_suggestions")
    op.drop_table("captain_copilot_turns")
    op.drop_table("captain_copilot_calls")

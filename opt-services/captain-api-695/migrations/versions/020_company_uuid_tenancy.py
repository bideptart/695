"""switch captain tenancy from account_id to company_uuid

Revision ID: 020
Revises: 019
Create Date: 2026-09-08

Every captain table separated tenants with `account_id`, a BigInteger that
nothing outside this service could produce. The platform identifies a company
by `company_uuid` — it is what the login returns, what default-api's own models
associate on, and what the browser already stores — so `account_id` could never
be populated correctly and in practice was always 1.

This replaces the key rather than mapping onto it. Existing rows keep their data
but are moved to a placeholder company, because they were written when nothing
recorded whose they were: attaching them to a real company would be inventing an
owner. The tables are empty of customer data (the service is not deployed), so
this is the cheapest moment for the change.
"""
from alembic import op
import sqlalchemy as sa

revision = "020"
down_revision = "019"
branch_labels = None
depends_on = None

# Rows that predate tenancy. Deliberately not a real company: they were never
# attributable, and guessing an owner is the failure this migration exists to fix.
UNATTRIBUTED = "00000000-0000-0000-0000-000000000000"

# table -> (old index name, new index name)
TABLES = {
    "captain_assistants": ("ix_captain_assistants_account_id", "ix_captain_assistants_company_uuid"),
    "captain_assistant_responses": ("ix_captain_assistant_responses_account_id", "ix_captain_assistant_responses_company_uuid"),
    "captain_documents": ("ix_captain_documents_account_id", "ix_captain_documents_company_uuid"),
    "captain_scenarios": ("ix_captain_scenarios_account_id", "ix_captain_scenarios_company_uuid"),
    "captain_custom_tools": ("ix_captain_custom_tools_account_id", "ix_captain_custom_tools_company_uuid"),
    "captain_template_submissions": ("ix_captain_template_submissions_account_id", "ix_captain_template_submissions_company_uuid"),
    "captain_inboxes": ("ix_captain_inboxes_account_id", "ix_captain_inboxes_company_uuid"),
    "captain_composio_action_overrides": ("ix_captain_composio_overrides_account_id", "ix_captain_composio_action_overrides_company_uuid"),
    "captain_copilot_calls": ("ix_copilot_calls_account_id", "ix_captain_copilot_calls_company_uuid"),
    "captain_copilot_suggestions": ("ix_copilot_suggestions_account_id", "ix_captain_copilot_suggestions_company_uuid"),
    # Website-channel and voice-channel tables. captain_messages is deliberately
    # absent: it carries no tenant column of its own and is reached only through
    # captain_conversations, so it is scoped by its parent.
    "captain_conversations": ("ix_captain_conversations_account_id", "ix_captain_conversations_company_uuid"),
    "captain_contacts": ("ix_captain_contacts_account_id", "ix_captain_contacts_company_uuid"),
    "captain_voice_channels": ("ix_captain_voice_channels_account_id", "ix_captain_voice_channels_company_uuid"),
    "captain_voice_call_logs": ("ix_captain_voice_call_logs_account_id", "ix_captain_voice_call_logs_company_uuid"),
}

# Composite uniques that included the tenant key and must be rebuilt on it.
UNIQUES = [
    ("captain_custom_tools", "uq_custom_tool_account_slug", "uq_custom_tool_company_slug", ["company_uuid", "slug"]),
    ("captain_composio_action_overrides", "uq_composio_override_account_slug", "uq_composio_override_company_slug", ["company_uuid", "composio_tool_slug"]),
    ("captain_voice_channels", "uq_captain_voice_channel_phone", "uq_captain_voice_channel_company_phone", ["company_uuid", "phone_number"]),
]

def _drop_index_if_exists(name: str, table: str) -> None:
    op.execute(sa.text(f'DROP INDEX IF EXISTS "{name}"'))


def upgrade():
    bind = op.get_bind()

    for table, (old_ix, new_ix) in TABLES.items():
        _drop_index_if_exists(old_ix, table)
        op.add_column(table, sa.Column("company_uuid", sa.String(36), nullable=True))
        bind.execute(
            sa.text(f'UPDATE "{table}" SET company_uuid = :u WHERE company_uuid IS NULL'),
            {"u": UNATTRIBUTED},
        )
        op.alter_column(table, "company_uuid", nullable=False)
        op.create_index(new_ix, table, ["company_uuid"])

    for table, old_uq, new_uq, cols in UNIQUES:
        op.execute(sa.text(f'ALTER TABLE "{table}" DROP CONSTRAINT IF EXISTS "{old_uq}"'))
        op.create_unique_constraint(new_uq, table, cols)

    for table in TABLES:
        op.drop_column(table, "account_id")


def downgrade():
    bind = op.get_bind()

    for table, old_uq, new_uq, _ in UNIQUES:
        op.execute(sa.text(f'ALTER TABLE "{table}" DROP CONSTRAINT IF EXISTS "{new_uq}"'))

    for table, (old_ix, new_ix) in TABLES.items():
        _drop_index_if_exists(new_ix, table)
        # The original account_id is not recoverable — it was dropped, and it
        # never held a meaningful value. Rows come back under account 1, which
        # is what they effectively were.
        op.add_column(table, sa.Column("account_id", sa.BigInteger, nullable=True))
        bind.execute(sa.text(f'UPDATE "{table}" SET account_id = 1'))
        op.alter_column(table, "account_id", nullable=False)
        op.create_index(old_ix, table, ["account_id"])
        op.drop_column(table, "company_uuid")

    for table, old_uq, new_uq, cols in UNIQUES:
        legacy = ["account_id"] + cols[1:]
        op.create_unique_constraint(old_uq, table, legacy)

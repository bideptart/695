"""captain admin console: admin users, audit log, platform suspension flags

Revision ID: 024
Revises: 023
Create Date: 2026-09-18

Idempotent SQL, so it is safe to apply by psql as earlier revisions were.
"""
from alembic import op

revision = "024"
down_revision = "023"
branch_labels = None
depends_on = None

UPGRADE_SQL = """
CREATE TABLE IF NOT EXISTS captain_admin_users (
    id BIGSERIAL PRIMARY KEY,
    uuid VARCHAR(36) NOT NULL UNIQUE,
    email VARCHAR(255) NOT NULL UNIQUE,
    name VARCHAR(255),
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'admin',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    token_version INTEGER NOT NULL DEFAULT 0,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS captain_admin_audit (
    id BIGSERIAL PRIMARY KEY,
    admin_uuid VARCHAR(36),
    admin_email VARCHAR(255),
    action VARCHAR(64) NOT NULL,
    target_type VARCHAR(32),
    target_id VARCHAR(64),
    company_uuid VARCHAR(36),
    detail JSON,
    ip VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_captain_admin_audit_created ON captain_admin_audit (created_at DESC);
CREATE INDEX IF NOT EXISTS ix_captain_admin_audit_company ON captain_admin_audit (company_uuid);

ALTER TABLE captain_engine_settings ADD COLUMN IF NOT EXISTS admin_suspended BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE captain_engine_settings ADD COLUMN IF NOT EXISTS admin_suspended_reason TEXT;
ALTER TABLE captain_engine_settings ADD COLUMN IF NOT EXISTS admin_suspended_at TIMESTAMPTZ;
ALTER TABLE captain_engine_settings ADD COLUMN IF NOT EXISTS admin_label VARCHAR(255);
ALTER TABLE captain_engine_settings ADD COLUMN IF NOT EXISTS admin_notes TEXT;

ALTER TABLE captain_assistants ADD COLUMN IF NOT EXISTS admin_suspended BOOLEAN NOT NULL DEFAULT FALSE;
"""

DOWNGRADE_SQL = """
ALTER TABLE captain_assistants DROP COLUMN IF EXISTS admin_suspended;
ALTER TABLE captain_engine_settings DROP COLUMN IF EXISTS admin_notes;
ALTER TABLE captain_engine_settings DROP COLUMN IF EXISTS admin_label;
ALTER TABLE captain_engine_settings DROP COLUMN IF EXISTS admin_suspended_at;
ALTER TABLE captain_engine_settings DROP COLUMN IF EXISTS admin_suspended_reason;
ALTER TABLE captain_engine_settings DROP COLUMN IF EXISTS admin_suspended;
DROP TABLE IF EXISTS captain_admin_audit;
DROP TABLE IF EXISTS captain_admin_users;
"""


def upgrade():
    op.execute(UPGRADE_SQL)


def downgrade():
    op.execute(DOWNGRADE_SQL)

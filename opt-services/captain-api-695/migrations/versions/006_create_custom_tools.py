"""create captain_custom_tools

Revision ID: 006
Revises: 005
Create Date: 2026-09-02
"""
from alembic import op
import sqlalchemy as sa

revision = "006"
down_revision = "005"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "captain_custom_tools",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("account_id", sa.BigInteger, nullable=False),
        sa.Column("assistant_id", sa.BigInteger, nullable=True),
        sa.Column("slug", sa.String(255), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("description", sa.Text, nullable=True),
        sa.Column("kind", sa.String(50), nullable=False, server_default="http"),
        sa.Column("http_method", sa.String(10), nullable=False, server_default="GET"),
        sa.Column("endpoint_url", sa.Text, nullable=False, server_default=""),
        sa.Column("request_template", sa.Text, nullable=True),
        sa.Column("response_template", sa.Text, nullable=True),
        sa.Column("auth_type", sa.String(50), nullable=False, server_default="none"),
        sa.Column("auth_config", sa.JSON, nullable=True),
        sa.Column("param_schema", sa.JSON, nullable=True),
        sa.Column("output_schema", sa.JSON, nullable=False, server_default="{}"),
        sa.Column("config", sa.JSON, nullable=False, server_default="{}"),
        sa.Column("operation_type", sa.Integer, nullable=False, server_default="0"),
        sa.Column("customer_facing", sa.Boolean, nullable=False, server_default="false"),
        sa.Column("enabled", sa.Boolean, nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("account_id", "slug", name="uq_custom_tool_account_slug"),
    )
    op.create_index("ix_captain_custom_tools_account_id", "captain_custom_tools", ["account_id"])
    op.create_index("ix_captain_custom_tools_assistant_id", "captain_custom_tools", ["assistant_id"])


def downgrade():
    op.drop_table("captain_custom_tools")

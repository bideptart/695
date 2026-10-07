from sqlalchemy import Column, String, Text, BigInteger, Boolean, Integer, DateTime, JSON, func, UniqueConstraint
from app.config.database import Base

KINDS = ["http", "lead", "form", "button", "widget", "api_widget"]
API_CALLING_KINDS = ["http", "api_widget"]
AUTH_TYPES = ["none", "bearer", "basic", "header", "api_key"]
HTTP_METHODS = ["GET", "POST"]

# ── Auth-secret masking ──────────────────────────────────────────────────────
# A tool's stored credential is write-only over the API: reads get a sentinel,
# and a save that echoes the sentinel back keeps the stored value. Mirrors
# Chatwoot's Captain::CustomTool (MASK_SENTINEL / preserve_masked_auth_secret).
MASK_SENTINEL = "••••••"

# Which key of auth_config holds the secret, per auth_type. The other keys
# (a header name, a username) name the credential rather than authenticate it,
# so they stay readable. Shapes match the frontend's buildAuthConfig().
# Every key build_auth_headers() will read a secret out of, per auth type. The
# two must stay in step: a key the runtime reads but the mask does not cover is
# a secret handed back in plaintext on every read. That is not hypothetical —
# the mask used to list only "value" for header auth while compat.py writes the
# platform's own internal secret under "header_value", so it was never masked.
# `key` is deliberately absent from "header": there it names the header rather
# than holding the secret, and masking it would corrupt the outgoing request.
_SECRET_FIELDS = {
    "bearer": ("token",),
    "basic": ("password",),
    "header": ("value", "header_value"),
    "api_key": ("value", "key_value", "key"),
}


def secret_fields_for(auth_type):
    return _SECRET_FIELDS.get(auth_type or "none", ())


def mask_auth_config(auth_type, auth_config):
    """A copy of auth_config with every secret field replaced by the sentinel."""
    cfg = dict(auth_config or {})
    for field in secret_fields_for(auth_type):
        if isinstance(cfg.get(field), str) and cfg[field]:
            cfg[field] = MASK_SENTINEL
    return cfg


def restore_masked_auth_config(auth_type, incoming, stored):
    """When the client echoes the sentinel back, put the stored secret back."""
    cfg = dict(incoming or {})
    for field in secret_fields_for(auth_type):
        if cfg.get(field) == MASK_SENTINEL:
            cfg[field] = (stored or {}).get(field)
    return cfg


class CustomTool(Base):
    __tablename__ = "captain_custom_tools"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False, index=True)
    assistant_id = Column(BigInteger, nullable=True, index=True)
    slug = Column(String(255), nullable=False)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    kind = Column(String(50), nullable=False, default="http")
    http_method = Column(String(10), nullable=False, default="GET")
    endpoint_url = Column(Text, nullable=False, default="")
    request_template = Column(Text, nullable=True)
    response_template = Column(Text, nullable=True)
    auth_type = Column(String(50), nullable=False, default="none")
    auth_config = Column(JSON, nullable=True, default=dict)
    param_schema = Column(JSON, nullable=True, default=list)
    output_schema = Column(JSON, nullable=False, default=dict)
    config = Column(JSON, nullable=False, default=dict)
    # operation_type: 0=write, 1=read
    operation_type = Column(Integer, nullable=False, default=0)
    customer_facing = Column(Boolean, nullable=False, default=False)
    enabled = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    __table_args__ = (
        UniqueConstraint("company_uuid", "slug", name="uq_custom_tool_company_slug"),
    )

    @property
    def tool_id(self):
        return f"custom:{self.slug}"

    @property
    def calls_api(self):
        return self.kind in API_CALLING_KINDS

    @property
    def is_composio(self):
        return self.slug.startswith("composio_dynamic_")

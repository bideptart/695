import secrets
from typing import Optional
from sqlalchemy import Column, BigInteger, Boolean, DateTime, JSON, String, func
from app.config.database import Base

# Everything a website-channel inbox can be configured with, beyond its
# identity columns. Stored as one JSON blob (`config`) instead of ~25 separate
# columns — inbox-detail.tsx's tabs each PUT a slice of this shape.
DEFAULT_CONFIG = {
    "sender_name_type": "friendly",
    "bot_name": None,
    "widget_color": "#000000",
    "widget_position": "right",
    "widget_type": "standard",
    "welcome_heading": "Hi there!",
    "welcome_tagline": "We are here to help you out!!!",
    "launcher_title": None,
    "reply_time": "in_a_few_minutes",
    "feature_flags": {
        "display_file_picker": True,
        "display_emoji_picker": True,
        "allow_end_conversation": True,
        "use_inbox_avatar_and_name": False,
    },
    "channel_greeting_enabled": False,
    "channel_greeting_message": None,
    "email_collect_enabled": True,
    "allow_messages_after_resolved": True,
    "continuity_via_email": True,
    "csat_enabled": False,
    "csat_display_type": "emoji",
    "csat_message": None,
    "csat_survey_rule": {"condition": "any", "labels": []},
    "pre_chat_form_enabled": False,
    "pre_chat_message": "Share your queries or comments here.",
    "pre_chat_fields": [
        {"name": "email_address", "label": "Email Id", "type": "email", "enabled": True, "required": True},
        {"name": "full_name", "label": "Full Name", "type": "text", "enabled": True, "required": True},
        {"name": "phone_number", "label": "Phone number", "type": "phone", "enabled": False, "required": False},
    ],
    "business_hours_enabled": False,
    "business_hours_timezone": "UTC",
    "business_hours_unavailable_message": "We are unavailable at the moment. Leave a message and we'll get back to you.",
    "business_hours": {
        d: {"enabled": False, "open": "09:00", "close": "17:00"}
        for d in ("sun", "mon", "tue", "wed", "thu", "fri", "sat")
    },
    "allowed_domains": None,
    "enable_widget_in_mobile_apps": False,
    "identity_validation_enabled": False,
    "identity_validation_secret": None,
    "require_identity_validation": False,
    "auto_assignment_enabled": False,
    "collaborators": [],
}


def new_widget_secret() -> str:
    return secrets.token_hex(32)


class Inbox(Base):
    __tablename__ = "captain_inboxes"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False, index=True)
    captain_assistant_id = Column(BigInteger, nullable=True, index=True)
    # Set only for rows created via the legacy /assistants/{id}/inboxes link
    # endpoint — used to render the old data-assistant-id embed script instead
    # of a new data-inbox-id one, since only the original script is live.
    inbox_id = Column(BigInteger, nullable=True)
    name = Column(String(255), nullable=True)
    channel_type = Column(String(50), nullable=False, default="website")
    website_domain = Column(String(255), nullable=True)
    enabled = Column(Boolean, nullable=False, default=True)
    config = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    @property
    def is_legacy(self) -> bool:
        return self.inbox_id is not None and not self.name

    def merged_config(self) -> dict:
        return {**DEFAULT_CONFIG, **(self.config or {})}

    def ensure_identity_secret(self) -> bool:
        """Lazily generate the identity-validation secret for rows that
        predate it (legacy links). Sets self.config; caller must commit if
        this returns True."""
        cfg = self.config or {}
        if cfg.get("identity_validation_secret"):
            return False
        self.config = {**cfg, "identity_validation_secret": new_widget_secret()}
        return True

    def to_summary_dict(self, assistant_name: Optional[str]) -> dict:
        return {
            "id": str(self.id),
            "name": self.name or (assistant_name or "Website widget"),
            "channel_type": self.channel_type or "website",
            "website_domain": self.website_domain,
            "assistant_id": str(self.captain_assistant_id) if self.captain_assistant_id else None,
            "assistant_name": assistant_name,
            "legacy_assistant_id": str(self.captain_assistant_id) if self.is_legacy else None,
            "enabled": self.enabled,
        }

    def to_detail_dict(self, assistant_name: Optional[str]) -> dict:
        cfg = self.merged_config()
        return {
            "id": str(self.id),
            "name": self.name or (assistant_name or "Website widget"),
            "website_domain": self.website_domain,
            "assistant_id": str(self.captain_assistant_id) if self.captain_assistant_id else None,
            "assistant_name": assistant_name,
            "legacy_assistant_id": str(self.captain_assistant_id) if self.is_legacy else None,
            "sender_name_type": cfg["sender_name_type"],
            "bot_name": cfg["bot_name"],
            "widget_color": cfg["widget_color"],
            "widget_position": cfg["widget_position"],
            "widget_type": cfg["widget_type"],
            "welcome_heading": cfg["welcome_heading"],
            "welcome_tagline": cfg["welcome_tagline"],
            "launcher_title": cfg["launcher_title"],
            "reply_time": cfg["reply_time"],
            "feature_flags": cfg["feature_flags"],
            "channel_greeting_enabled": cfg["channel_greeting_enabled"],
            "channel_greeting_message": cfg["channel_greeting_message"],
            "email_collect_enabled": cfg["email_collect_enabled"],
            "allow_messages_after_resolved": cfg["allow_messages_after_resolved"],
            "continuity_via_email": cfg["continuity_via_email"],
            "csat_enabled": cfg["csat_enabled"],
            "csat_display_type": cfg["csat_display_type"],
            "csat_message": cfg["csat_message"],
            "csat_survey_rule": cfg["csat_survey_rule"],
            "pre_chat_form_enabled": cfg["pre_chat_form_enabled"],
            "pre_chat_message": cfg["pre_chat_message"],
            "pre_chat_fields": cfg["pre_chat_fields"],
            "business_hours_enabled": cfg["business_hours_enabled"],
            "business_hours_timezone": cfg["business_hours_timezone"],
            "business_hours_unavailable_message": cfg["business_hours_unavailable_message"],
            "business_hours": cfg["business_hours"],
            "allowed_domains": cfg["allowed_domains"],
            "enable_widget_in_mobile_apps": cfg["enable_widget_in_mobile_apps"],
            "identity_validation_enabled": cfg["identity_validation_enabled"],
            "identity_validation_secret": cfg["identity_validation_secret"],
            "require_identity_validation": cfg["require_identity_validation"],
            "auto_assignment_enabled": cfg["auto_assignment_enabled"],
            "collaborators": cfg["collaborators"],
        }

    def to_public_dict(self) -> dict:
        """Everything the embeddable widget needs to actually enforce a
        setting, not just display it — business hours, CSAT, pre-chat form,
        feature flags, etc. Deliberately excludes anything an unauthenticated
        visitor shouldn't see (identity_validation_secret, allowed_domains,
        collaborators)."""
        cfg = self.merged_config()
        return {
            "id": str(self.id),
            "name": self.name or "Website widget",
            "enabled": self.enabled,
            "has_assistant": self.captain_assistant_id is not None,
            "widget_color": cfg["widget_color"],
            "widget_position": cfg["widget_position"],
            "widget_type": cfg["widget_type"],
            "welcome_heading": cfg["welcome_heading"],
            "welcome_tagline": cfg["welcome_tagline"],
            "launcher_title": cfg["launcher_title"],
            "reply_time": cfg["reply_time"],
            "bot_name": cfg["bot_name"],
            "feature_flags": cfg["feature_flags"],
            "channel_greeting_enabled": cfg["channel_greeting_enabled"],
            "channel_greeting_message": cfg["channel_greeting_message"],
            "email_collect_enabled": cfg["email_collect_enabled"],
            "allow_messages_after_resolved": cfg["allow_messages_after_resolved"],
            "csat_enabled": cfg["csat_enabled"],
            "csat_display_type": cfg["csat_display_type"],
            "csat_message": cfg["csat_message"],
            "pre_chat_form_enabled": cfg["pre_chat_form_enabled"],
            "pre_chat_message": cfg["pre_chat_message"],
            "pre_chat_fields": cfg["pre_chat_fields"],
            "business_hours_enabled": cfg["business_hours_enabled"],
            "business_hours_unavailable_message": cfg["business_hours_unavailable_message"],
            "identity_validation_enabled": cfg["identity_validation_enabled"],
            "require_identity_validation": cfg["require_identity_validation"],
        }

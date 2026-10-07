"""
Mirrors Floatchat's ComposioService::AssistantToolEnablerService.
After seeding Composio tools, updates the assistant's allowed_tool_ids
to include only tools for apps this assistant has actively connected.
"""
import logging
from sqlalchemy.orm import Session
from app.models.assistant import Assistant
from app.models.custom_tool import CustomTool

logger = logging.getLogger(__name__)

COMPOSIO_PREFIX = "composio_dynamic_"


def enable_all(assistant: Assistant, db: Session) -> None:
    """
    Add all seeded Composio tool IDs to assistant.allowed_tool_ids.
    Non-composio IDs already in allowed_tool_ids are preserved.
    """
    composio_tools = (
        db.query(CustomTool)
        .filter_by(company_uuid=assistant.company_uuid, enabled=True)
        .filter(CustomTool.slug.like(f"{COMPOSIO_PREFIX}%"))
        .all()
    )
    composio_ids = [f"custom:{t.slug}" for t in composio_tools]

    config = dict(assistant.config or {})
    existing = [str(i) for i in (config.get("allowed_tool_ids") or [])]
    non_composio = [i for i in existing if COMPOSIO_PREFIX not in i]
    updated = list(dict.fromkeys(non_composio + composio_ids))  # preserve order, dedupe

    config["allowed_tool_ids"] = updated
    assistant.config = config
    db.commit()
    logger.info(
        f"AssistantToolEnabler: enabled {len(composio_ids)} composio tools "
        f"for assistant {assistant.id}"
    )


def disable_all(assistant: Assistant, db: Session) -> None:
    """Remove all Composio tool IDs from assistant.allowed_tool_ids."""
    config = dict(assistant.config or {})
    existing = [str(i) for i in (config.get("allowed_tool_ids") or [])]
    config["allowed_tool_ids"] = [i for i in existing if COMPOSIO_PREFIX not in i]
    assistant.config = config
    db.commit()

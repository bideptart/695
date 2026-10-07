from typing import Optional
from sqlalchemy.orm import Session
from app.models.assistant import Assistant
from app.models.custom_tool import CustomTool
from app.services.tools.faq_lookup_tool import FaqLookupTool
from app.services.tools.handoff_tool import HandoffTool
from app.services.tools.conversation_tools import (
    ResolveConversationTool, AddLabelTool, AddPrivateNoteTool,
    AddContactNoteTool, UpdatePriorityTool,
)
from app.services.tools.verification_tools import (
    SendOtpTool, VerifyOtpTool, RequestVerificationFieldTool, VerifyContactMatchTool,
)

BUILTIN_TOOLS_METADATA = [
    {"id": "faq_lookup", "title": "FAQ Lookup", "description": "Search the knowledge base for relevant answers", "icon": "search"},
    {"id": "handoff_to_human", "title": "Handoff to Human", "description": "Transfer conversation to a human agent", "icon": "user"},
    {"id": "resolve_conversation", "title": "Resolve Conversation", "description": "Mark conversation as resolved", "icon": "check"},
    {"id": "add_label_to_conversation", "title": "Add Label", "description": "Add a label to the conversation", "icon": "tag"},
    {"id": "add_private_note", "title": "Add Private Note", "description": "Add internal note to the conversation", "icon": "note"},
    {"id": "add_contact_note", "title": "Add Contact Note", "description": "Add a note to the contact record", "icon": "note"},
    {"id": "update_priority", "title": "Update Priority", "description": "Set conversation priority", "icon": "flag"},
    {"id": "send_otp", "title": "Send OTP", "description": "Send OTP for identity verification", "icon": "lock"},
    {"id": "verify_otp", "title": "Verify OTP", "description": "Verify OTP code from customer", "icon": "check"},
    {"id": "verify_contact_match", "title": "Verify Contact", "description": "Match customer email/phone to contact record", "icon": "user-check"},
    {"id": "request_verification_field", "title": "Request Verification Field", "description": "Get the exact ID question for an app's verification-source tool", "icon": "mail"},
]

BUILTIN_TOOL_CLASSES = {
    "faq_lookup": FaqLookupTool,
    "handoff_to_human": HandoffTool,
    "resolve_conversation": ResolveConversationTool,
    "add_label_to_conversation": AddLabelTool,
    "add_private_note": AddPrivateNoteTool,
    "add_contact_note": AddContactNoteTool,
    "update_priority": UpdatePriorityTool,
    "send_otp": SendOtpTool,
    "verify_otp": VerifyOtpTool,
    "verify_contact_match": VerifyContactMatchTool,
    "request_verification_field": RequestVerificationFieldTool,
}


def build_tools_for_run(
    assistant: Assistant,
    db: Session,
    context: dict,
    customer_context: bool = False,
) -> tuple[list, dict]:
    """
    Returns (openai_tool_specs, tool_instances_by_name).
    Merges built-in tools + enabled custom HTTP tools for this assistant.

    Tool list selection:
    - Customer/widget (customer_context=True): ONLY tools in customer_allowed_tool_ids
      (the per-security-tier lists set in the assistant editor). Falls back to all
      allowed tools if customer_allowed_tool_ids is empty (unconfigured assistant).
    - Playground and internal/admin runs (customer_context=False): both use
      allowed_tool_ids as-is, with no special-case for Playground — this matches
      Chatwoot's AgentOrchestratorService#generate_response (Playground), which
      calls @assistant.agent(customer_context: false), the exact same call an
      internal run makes.
    """
    config = assistant.config or {}

    # Choose the right tool ID list for this run context. Chatwoot's own
    # Playground (AgentOrchestratorService#generate_response) calls
    # @assistant.agent(customer_context: false) — the exact same call an
    # internal/agent-facing run makes — so Playground sees exactly the
    # assistant's own allowed_tool_ids, same as everywhere else that isn't a
    # real customer conversation. There is no "Playground ignores what's
    # disabled" mode in Chatwoot: disabling a tool in the assistant editor
    # removes it from allowed_tool_ids, and Playground reads that list the
    # same as any other non-customer run.
    if customer_context:
        # Widget / public inbox: use the customer-facing subset.
        # customer_allowed_tool_ids contains exactly the tools the admin checked
        # at the Standard/Open security tiers in the assistant editor.
        _customer_ids = (
            list(config.get("customer_allowed_tool_ids") or []) +
            list(config.get("customer_open_tool_ids") or []) +
            list(config.get("otp_required_tool_ids") or [])
        )
        if _customer_ids:
            active_ids = [str(t) for t in _customer_ids]
        else:
            # Unconfigured assistant — fall back to full allowed list so existing
            # setups don't break.
            active_ids = [str(t) for t in (config.get("allowed_tool_ids") or [])]
    else:
        # Playground and internal admin runs both use the full allowed list.
        active_ids = [str(t) for t in (config.get("allowed_tool_ids") or [])]

    tool_instances: dict = {}
    specs: list = []

    # ── Built-in tools ────────────────────────────────────────────────────────
    # The UI doesn't explicitly expose built-in tools for configuration, but core 
    # workflow tools (verification, handoff, etc.) must always be active to function.
    CORE_BUILTIN_TOOLS = {
        "handoff_to_human", "send_otp", "verify_otp", 
        "verify_contact_match", "request_verification_field"
    }
    builtin_allowed = [i for i in active_ids if not i.startswith("custom:")]
    tools_explicitly_configured = len(active_ids) > 0
    for tool_id, tool_cls in BUILTIN_TOOL_CLASSES.items():
        if (
            (not tools_explicitly_configured) or
            (tool_id in builtin_allowed) or
            (tool_id in CORE_BUILTIN_TOOLS)
        ):
            instance = tool_cls(assistant=assistant, db=db, context=context)
            tool_instances[instance.name] = instance
            specs.append(instance.to_openai_spec())

    # Custom HTTP tools (non-composio). Scoped to this assistant always — mirrors
    # Chatwoot's RuntimeToolRegistry, which narrows the account-wide tool menu
    # down to one assistant via its own allowed_tool_ids and never mixes in
    # another assistant's tools. `enabled` and active_ids both apply in
    # Playground too now — Chatwoot's own available_tool_ids scope is always
    # `.enabled`, with no Playground exception, and its Playground reads
    # allowed_tool_ids exactly like any other non-customer run (see the
    # comment above `active_ids`). A tool switched off in the assistant editor
    # must disappear from Playground exactly like it does for a real
    # conversation — that's the whole point of the switch.
    custom_query = (
        db.query(CustomTool)
        .filter_by(company_uuid=assistant.company_uuid, enabled=True)
        .filter(CustomTool.assistant_id == assistant.id)
        .filter(CustomTool.kind.in_(["http", "api_widget", "lead", "form", "button", "widget"]))
        .filter(~CustomTool.slug.like("composio_dynamic_%"))
    )
    custom_tools = custom_query.all()

    for ct in custom_tools:
        if active_ids and ct.tool_id not in active_ids:
            continue
        from app.services.tools.custom_http_tool import CustomHttpTool
        instance = CustomHttpTool(assistant=assistant, custom_tool=ct, db=db, context=context)
        tool_instances[instance.name] = instance
        specs.append(instance.to_openai_spec())

    # ── Composio dynamic tools ─────────────────────────────────────────────────
    # Playground and internal admin runs both respect the same enabled/allowed
    # filters as any other non-customer context — no bypass, matching Chatwoot.
    disabled_apps = [a.lower() for a in (config.get("disabled_composio_apps") or [])]

    composio_query = (
        db.query(CustomTool)
        .filter(CustomTool.assistant_id == assistant.id)
        .filter(CustomTool.slug.like("composio_dynamic_%"))
        .filter(CustomTool.enabled == True)
    )
    if active_ids:
        composio_slugs = [i.replace("custom:", "") for i in active_ids if "composio_dynamic_" in i]
        if composio_slugs:
            composio_query = composio_query.filter(CustomTool.slug.in_(composio_slugs))
        else:
            # active_ids is set but contains NO composio slugs → no composio tools for this run
            composio_query = composio_query.filter(False)
    all_composio_tools = composio_query.all()

    if disabled_apps:
        all_composio_tools = [
            t for t in all_composio_tools
            if t.slug.replace("composio_dynamic_", "").split("_")[0].lower() not in disabled_apps
        ]

    # If 20 or fewer tools are enabled, directly include all of them (fast, zero router latency)
    if len(all_composio_tools) <= 20:
        composio_tools = all_composio_tools
    else:
        # 2-stage LLM selection for large tool catalogs (>20 tools)
        from app.services.composio.tool_router_service import select_composio_tools
        message_history = context.get("conversation_history", [])
        routed_slugs = select_composio_tools(
            assistant, db, message_history,
            allowed_ids=active_ids,
        )

        if routed_slugs is None:
            composio_tools = all_composio_tools[:20]
        elif routed_slugs:
            composio_tools = [t for t in all_composio_tools if t.slug in routed_slugs]
        else:
            composio_tools = []

    for ct in composio_tools:
        app_name = ct.slug.replace("composio_dynamic_", "").split("_")[0].lower()
        if app_name in disabled_apps:
            continue
        from app.services.tools.custom_http_tool import CustomHttpTool
        instance = CustomHttpTool(assistant=assistant, custom_tool=ct, db=db, context=context)
        tool_instances[instance.name] = instance
        specs.append(instance.to_openai_spec())

    return specs, tool_instances


def get_disabled_custom_tools(assistant: Assistant, db: Session) -> list[dict]:
    """Title + description of this assistant's custom actions toggled off
    (CustomTool.enabled == False) via the Actions screen — a disabled action never
    makes it into build_tools_for_run's specs, so the model has no way to know it
    exists at all. Fed into the system prompt (title AND description, not just the
    title — the title alone is too weak a signal for the model to recognise a
    request as matching it) so the model can name the actual disabled action
    instead of a generic "not available" reply, or worse, substituting a different
    enabled tool that only loosely resembles the request."""
    rows = (
        db.query(CustomTool)
        .filter_by(company_uuid=assistant.company_uuid, assistant_id=assistant.id, enabled=False)
        .filter(CustomTool.kind.in_(["http", "api_widget", "lead", "form", "button", "widget"]))
        .filter(~CustomTool.slug.like("composio_dynamic_%"))
        .all()
    )
    return [{"title": t.title, "description": t.description} for t in rows if t.title]

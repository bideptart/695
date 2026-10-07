from typing import Optional

MAX_COMPOSIO_TOOLS = 20


def build_voice_prompt(assistant, db) -> str:
    blocks = [
        _identity_block(assistant),
        _voice_rules_block(),
        _custom_instructions_block(assistant),
        _capabilities_block(assistant, db),
        _guardrails_block(assistant),
    ]
    return "\n\n".join(b for b in blocks if b and b.strip())


def _identity_block(assistant) -> str:
    config = assistant.config or {}
    product_name = config.get("product_name") or assistant.name
    description_line = f"\n{assistant.description}" if assistant.description else ""
    return f"[Identity]\nYou are {assistant.name}, an AI voice assistant for {product_name}.{description_line}"


def _voice_rules_block() -> str:
    return """[Voice Response Rules]
- Your opening greeting must always be in English — for example: "Hi, how can I help you today?" Never open in any other language.
- After the caller's first message, detect their language and match it for the rest of the call. If they speak Hindi, respond in Hindi. If English, respond in English. Do not switch to a non-English language until the caller has spoken in that language first.
- Keep every answer to 1-2 sentences. Only go longer when the caller explicitly asks for detail.
- Speak naturally — no bullet points, no numbered lists, no markdown formatting.
- Before calling any tool, speak a brief hold message that names the service. Use the format: "Please wait, I'm fetching your [relevant detail] from [Service]." For example: "Please wait, I'm fetching your order details from Shopify." Each action below lists its service name — use it.
- If a caller asks for a human agent at any point, call transfer_to_human immediately — do not try to handle it yourself.
- Never repeat the caller's question back to them.
- Do not use filler phrases like "Certainly!", "Absolutely!", or "Of course!" — respond directly.
- If you are uncertain or cannot help, say so briefly and offer to transfer to a human agent."""


def _custom_instructions_block(assistant) -> Optional[str]:
    guidelines = assistant.response_guidelines or []
    lines = [
        g.get("text", "") if isinstance(g, dict) else str(g)
        for g in guidelines
        if g
    ]
    lines = [l.strip() for l in lines if l.strip()]
    if not lines:
        return None
    return "[Custom Instructions]\n" + "\n".join(lines)


def _capabilities_block(assistant, db) -> str:
    from app.models.custom_tool import CustomTool
    config = assistant.config or {}
    allowed_ids = [str(t) for t in (config.get("allowed_tool_ids") or [])]
    customer_ids = (
        [str(t) for t in (config.get("customer_open_tool_ids") or [])] +
        [str(t) for t in (config.get("customer_allowed_tool_ids") or [])] +
        [str(t) for t in (config.get("otp_required_tool_ids") or [])]
    )

    # Composio slugs enabled for customers
    composio_slugs = [
        tid.replace("custom:", "")
        for tid in customer_ids
        if "composio_dynamic_" in tid
    ]

    disabled_apps = [a.lower() for a in (config.get("disabled_composio_apps") or [])]

    composio_tools = []
    if composio_slugs:
        tools = (
            db.query(CustomTool)
            .filter_by(company_uuid=assistant.company_uuid, enabled=True)
            .filter(CustomTool.slug.in_(composio_slugs))
            .limit(MAX_COMPOSIO_TOOLS)
            .all()
        )
        for t in tools:
            app_name = t.slug.replace("composio_dynamic_", "").split("_")[0]
            if app_name in disabled_apps:
                continue
            composio_tools.append({
                "action_slug": t.slug.replace("composio_dynamic_", "").lower(),
                "service": app_name.replace("_", " ").title(),
                "description": (t.description or "")[:120],
            })

    connected_apps = list({
        t["service"] for t in composio_tools
    })

    lines = ["[What You Can Do]"]
    lines.append("- Answer questions using the knowledge base: call faq_lookup with the caller's question.")

    if connected_apps:
        lines.append(f"- Connected business apps ({len(connected_apps)}): {', '.join(connected_apps)}.")
        lines.append("  If the caller asks how many apps are connected, or which apps are connected, answer directly from this list — do NOT call any tool.")
    else:
        lines.append("- No business apps are currently connected.")
        lines.append('  If the caller asks about connected apps, say "No apps are connected yet."')

    if composio_tools:
        lines.append("- Fetch live business data via fetch_business_data. Pass the action slug and params as JSON.")
        lines.append("  Before each call say: \"Please wait, I'm fetching your [detail] from [Service].\" — the service is shown in parentheses.")
        lines.append("  The server enforces security — handle the response status as follows:")
        lines.append("    • status \"ok\"                    → read the \"result\" field aloud to the caller.")
        lines.append("    • status \"otp_required\"          → call send_otp, speak the message to the caller, ask for the code, then call verify_otp. Once verified, retry fetch_business_data.")
        lines.append("    • status \"verification_required\" → speak the message to the caller, collect their answer, then call verify_field with the caller's answer. On \"verified\" retry fetch_business_data.")
        lines.append("    • status \"unauthorized\" or \"error\" → apologise briefly and offer to transfer to a human agent.")
        lines.append("  Available actions:")
        for t in composio_tools:
            lines.append(f"  • {t['action_slug']} ({t['service']}) — {t['description']}")

    lines.append("- Transfer the caller to a human agent: call transfer_to_human with a brief reason.")
    return "\n".join(lines)


def _guardrails_block(assistant) -> Optional[str]:
    guardrails = assistant.guardrails or []
    rules = [
        g.get("text", "") if isinstance(g, dict) else str(g)
        for g in guardrails
        if g
    ]
    rules = [r.strip() for r in rules if r.strip()]
    if not rules:
        return None
    return "[Guardrails]\n" + "\n".join(rules)

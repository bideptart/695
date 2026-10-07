def format_messages(messages: list) -> list:
    """
    Format conversation message history for the LLM.
    Mirrors Floatchat's Captain::MessageFormatterService.
    Filters out private messages, maps incoming→user, outgoing→assistant.
    """
    result = []
    for msg in messages:
        if msg.get("private"):
            continue
        content = msg.get("content") or ""
        if not content.strip():
            continue
        role = "user" if msg.get("message_type") in ("incoming", "user") else "assistant"
        entry = {"role": role, "content": content}
        if msg.get("agent_name"):
            entry["agent_name"] = msg["agent_name"]
        result.append(entry)
    return result

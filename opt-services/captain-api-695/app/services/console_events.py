"""Announcing a conversation change to the agent consoles watching it.

Both sides of a conversation move it: the visitor writing in through the
widget, and an agent replying or resolving from the console. Both need to tell
every *other* console, and both need to apply the same collaborator rule when
they do — so the announcement lives here once rather than as a copy on each
side that can drift.
"""
from __future__ import annotations

import logging
from typing import Optional

from sqlalchemy.orm import Session

from app.models.assistant import Assistant
from app.models.conversation import Conversation
from app.models.inbox import Inbox
from app.services import live_channels
from app.utils.ownership import visible_to_agent

logger = logging.getLogger(__name__)


def _summary_for_console(db: Session, convo: Conversation, inbox: Optional[Inbox]) -> dict:
    """The conversation as the console's list endpoint would return it.

    `to_summary_dict` is the model's own view and does not carry the three
    fields that endpoint adds afterwards. The console now renders a pushed row
    without re-fetching, so a row that arrives here must be indistinguishable
    from a fetched one — otherwise a conversation that first appears over the
    socket shows a blank assistant label until something else reloads the list.
    """
    summary = convo.to_summary_dict()
    # A conversation records its assistant when it is created, so one that
    # started before its inbox had an assistant carries none; fall back to the
    # inbox's current assistant, exactly as the list endpoint does.
    assistant_id = convo.captain_assistant_id or (inbox.captain_assistant_id if inbox else None)
    summary["inbox_id"] = str(convo.inbox_id) if convo.inbox_id else None
    summary["assistant_id"] = str(assistant_id) if assistant_id else None
    summary["assistant_name"] = None
    if assistant_id:
        row = db.query(Assistant.name).filter(Assistant.id == assistant_id).first()
        summary["assistant_name"] = row[0] if row else None
    return summary


async def announce(
    db: Session,
    convo: Conversation,
    event: dict,
    inbox: Optional[Inbox] = None,
) -> int:
    """Tell the company's open consoles that this conversation moved.

    `inbox` is accepted because the widget path already holds it and a second
    query would be waste; the console path does not, so it is looked up.

    Returns how many sockets were told, which is what the tests assert on.

    Best effort: whatever is being announced has already been committed, and
    the console still polls as a fallback, so a socket that has gone away costs
    latency rather than the message — and must never turn a visitor's send or
    an agent's reply into a failed request.

    The collaborator filter is the part that must not be skipped. The channel
    is company-wide, so an agent who is not on a restricted inbox would
    otherwise be told about its conversations — conversations the HTTP list
    endpoint would have filtered out for them.
    """
    try:
        if inbox is None and convo.inbox_id:
            inbox = db.query(Inbox).filter_by(id=convo.inbox_id).first()
        collaborators = ((inbox.merged_config() or {}).get("collaborators") or []) if inbox else []
        summary = _summary_for_console(db, convo, inbox)
        return await live_channels.push(
            live_channels.company_channel(convo.company_uuid),
            {
                # The caller's own keys win, so a future event can carry its own
                # conversation payload without this quietly overwriting it.
                "conversation_id": convo.id,
                # The console applies this to its list directly, so it has to
                # be the same shape the list endpoint returns — see
                # _summary_for_console.
                "conversation": summary,
                **event,
            },
            predicate=lambda meta: visible_to_agent(collaborators, meta.get("agent_user_id")),
        )
    except Exception:
        logger.debug("console_events: announce failed for convo %s", convo.id, exc_info=True)
        return 0

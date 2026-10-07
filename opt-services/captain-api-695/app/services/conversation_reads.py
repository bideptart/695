"""Per-agent unread counts for the conversation sidebar.

Unread means visitor chat the agent has not opened. Opening the thread writes
`last_read_at`. Until that first open, only visitor messages after the latest
agent/assistant reply count — so a long AI-handled history does not light up
every old row the day this ships.
"""
from __future__ import annotations

import logging
from typing import Iterable, Optional

from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session

from app.models.conversation_read import ConversationRead
from app.models.message import Message

logger = logging.getLogger(__name__)

_VISITOR = "visitor"
# Everything the visitor hears from our side. "bot" is the resolution goodbye:
# it is a reply as far as the thread is concerned, so it moves the baseline for
# an agent who has never opened the conversation, exactly as the other two do.
_STAFF_ROLES = ("agent", "assistant", "bot")
_TEXT = "text"


def mark_read(db: Session, conversation_id: int, agent_user_uuid: str) -> None:
    """Record that this agent is looking at the conversation, now."""
    if not agent_user_uuid:
        return
    row = (
        db.query(ConversationRead)
        .filter_by(conversation_id=conversation_id, agent_user_uuid=agent_user_uuid)
        .first()
    )
    if row:
        row.last_read_at = func.now()
    else:
        db.add(
            ConversationRead(
                conversation_id=conversation_id,
                agent_user_uuid=agent_user_uuid,
            )
        )
    db.commit()


def decorate(db: Session, summaries: list[dict], agent_user_uuid: Optional[str]) -> list[dict]:
    """Attach `unread_count` and `last_message_role` to list payloads.

    Never raises. This runs inside five conversation-list endpoints, and an
    unread badge is not worth a 500 on the screen that lists the work — most
    concretely, deploy.sh copies migrations but does not run them, so the code
    can be live before 028 has created captain_conversation_reads. Without this
    guard that ordering takes the whole Conversations page down rather than
    just the badges.
    """
    if not summaries:
        return summaries
    try:
        return _decorate(db, summaries, agent_user_uuid)
    except Exception:
        logger.exception("conversation_reads: unread decoration failed; serving counts as 0")
        db.rollback()
        for row in summaries:
            row.setdefault("unread_count", 0)
            row.setdefault("last_message_role", None)
        return summaries


def _decorate(db: Session, summaries: list[dict], agent_user_uuid: Optional[str]) -> list[dict]:
    ids: list[int] = []
    for row in summaries:
        try:
            ids.append(int(row["id"]))
        except (KeyError, TypeError, ValueError):
            continue
    unread = unread_by_conversation(db, ids, agent_user_uuid)
    roles = last_text_role_by_conversation(db, ids)
    for row in summaries:
        try:
            cid = int(row["id"])
        except (KeyError, TypeError, ValueError):
            row.setdefault("unread_count", 0)
            row.setdefault("last_message_role", None)
            continue
        row["unread_count"] = unread.get(cid, 0)
        row["last_message_role"] = roles.get(cid)
    return summaries


def unread_by_conversation(
    db: Session,
    conversation_ids: Iterable[int],
    agent_user_uuid: Optional[str],
) -> dict[int, int]:
    ids = list(conversation_ids)
    if not ids:
        return {}

    read_sq = (
        db.query(
            ConversationRead.conversation_id.label("cid"),
            ConversationRead.last_read_at.label("at"),
        )
        .filter(ConversationRead.conversation_id.in_(ids))
        .filter(ConversationRead.agent_user_uuid == (agent_user_uuid or ""))
        .subquery()
    )
    staff_sq = (
        db.query(
            Message.conversation_id.label("cid"),
            func.max(Message.created_at).label("at"),
        )
        .filter(Message.conversation_id.in_(ids))
        .filter(Message.role.in_(_STAFF_ROLES))
        .filter(Message.message_type == _TEXT)
        .group_by(Message.conversation_id)
        .subquery()
    )
    cutoff = func.coalesce(read_sq.c.at, staff_sq.c.at)
    rows = (
        db.query(Message.conversation_id, func.count(Message.id))
        .outerjoin(read_sq, read_sq.c.cid == Message.conversation_id)
        .outerjoin(staff_sq, staff_sq.c.cid == Message.conversation_id)
        .filter(Message.conversation_id.in_(ids))
        .filter(Message.role == _VISITOR)
        .filter(Message.message_type == _TEXT)
        .filter(or_(cutoff.is_(None), Message.created_at > cutoff))
        .group_by(Message.conversation_id)
        .all()
    )
    return {int(cid): int(n) for cid, n in rows}


def last_text_role_by_conversation(db: Session, conversation_ids: Iterable[int]) -> dict[int, str]:
    ids = list(conversation_ids)
    if not ids:
        return {}
    latest = (
        db.query(Message.conversation_id, func.max(Message.id).label("mid"))
        .filter(Message.conversation_id.in_(ids))
        .filter(Message.message_type == _TEXT)
        .group_by(Message.conversation_id)
        .subquery()
    )
    rows = (
        db.query(Message.conversation_id, Message.role)
        .join(
            latest,
            and_(Message.conversation_id == latest.c.conversation_id, Message.id == latest.c.mid),
        )
        .all()
    )
    return {int(cid): role for cid, role in rows}

import logging

from app.config.database import SessionLocal
from app.models.assistant import Assistant
from app.models.contact_memory import ContactMemory
from app.models.conversation import Conversation
from app.models.inbox import Inbox
from app.models.message import Message
from app.services.conversations.faq_builder_service import transcript_from_messages
from app.services.conversations.memory_service import extract_memories_from_conversation
from app.workers.celery_app import celery_app

logger = logging.getLogger(__name__)


@celery_app.task(name="app.workers.contact_memory_worker.build_memories_from_conversation")
def build_memories_from_conversation(conversation_id: int):
    """Record durable facts about the contact from a resolved conversation.

    Gated on the assistant's `feature_memory` checkbox ("Capture key details as
    memories from customer interactions"), which until now was saved and read by
    nothing at all.
    """
    db = SessionLocal()
    try:
        convo = db.query(Conversation).filter_by(id=conversation_id).first()
        # No contact means no one to remember: an anonymous widget visitor is
        # identified only by a session key, which is gone by the next visit.
        if not convo or not convo.contact_id:
            return

        assistant = _assistant_for(db, convo)
        if not assistant or not (assistant.config or {}).get("feature_memory"):
            return

        # Idempotent — resolving twice must not record the same facts twice.
        already = (
            db.query(ContactMemory.id)
            .filter(
                ContactMemory.company_uuid == convo.company_uuid,
                ContactMemory.conversation_id == convo.id,
            )
            .first()
        )
        if already:
            return

        messages = (
            db.query(Message)
            .filter(Message.conversation_id == convo.id)
            .order_by(Message.created_at.asc())
            .all()
        )
        # Same transcript rules as FAQ mining: private agent notes and system
        # activity rows are excluded.
        transcript = transcript_from_messages(messages)
        if not transcript:
            return

        facts = extract_memories_from_conversation(transcript)
        if not facts:
            return

        known = {
            c.strip().lower()
            for (c,) in db.query(ContactMemory.content).filter(
                ContactMemory.company_uuid == convo.company_uuid,
                ContactMemory.contact_id == convo.contact_id,
            )
            if c
        }

        stored = 0
        for fact in facts:
            key = fact.strip().lower()
            if not key or key in known:
                continue
            known.add(key)
            db.add(ContactMemory(
                company_uuid=convo.company_uuid,
                contact_id=convo.contact_id,
                assistant_id=assistant.id,
                conversation_id=convo.id,
                content=fact,
            ))
            stored += 1

        db.commit()
        logger.info("Recorded %s memories for contact %s", stored, convo.contact_id)
    except Exception as e:
        logger.error("Memory build failed for conversation %s: %s", conversation_id, e)
        db.rollback()
    finally:
        db.close()


def _assistant_for(db, convo: Conversation):
    if convo.captain_assistant_id:
        return db.query(Assistant).filter_by(
            id=convo.captain_assistant_id, company_uuid=convo.company_uuid
        ).first()
    inbox = db.query(Inbox).filter_by(id=convo.inbox_id).first()
    if inbox and inbox.captain_assistant_id:
        return db.query(Assistant).filter_by(
            id=inbox.captain_assistant_id, company_uuid=convo.company_uuid
        ).first()
    return None


def run_after_response(conversation_id: int) -> None:
    """Entry point for FastAPI BackgroundTasks — see the matching note in
    conversation_faq_worker for why this is .run() and not .delay()."""
    try:
        build_memories_from_conversation.run(conversation_id)
    except Exception:  # logged and rolled back inside the task
        pass

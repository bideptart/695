import logging

from app.config.database import SessionLocal
from app.models.assistant import Assistant
from app.models.conversation import Conversation
from app.models.faq import FAQ
from app.models.inbox import Inbox
from app.models.message import Message
from app.services.conversations.faq_builder_service import (
    extract_faqs_from_conversation,
    transcript_from_messages,
)
from app.services.llm.embedding_service import generate_embedding
from app.workers.celery_app import celery_app

logger = logging.getLogger(__name__)

# Provenance marker on the rows this task writes, so a conversation's mined FAQs
# can be found again — used below to keep the task idempotent.
SOURCE_TYPE = "Conversation"


@celery_app.task(name="app.workers.conversation_faq_worker.build_faqs_from_conversation")
def build_faqs_from_conversation(conversation_id: int):
    """Mine a resolved conversation into draft FAQs.

    Gated on the assistant's `feature_faq` checkbox ("Generate FAQs from
    resolved conversations"), which until now was saved and never read.

    Rows land as status=0 (draft), not 1 (approved), and that is deliberate.
    search_faqs_by_embedding only returns status=1, so nothing mined here can
    reach a customer until a human approves it on the FAQs screen. A resolved
    support conversation is not curated content: it can carry personal details,
    a customer's own mistaken wording, or an answer the agent corrected later.
    The document miner does publish directly, because a document someone chose
    to upload is curated; a conversation is not.
    """
    db = SessionLocal()
    try:
        convo = db.query(Conversation).filter_by(id=conversation_id).first()
        if not convo:
            return

        assistant = _assistant_for(db, convo)
        if not assistant or not (assistant.config or {}).get("feature_faq"):
            return

        # Idempotent: resolving a conversation twice (reopened, then resolved
        # again) must not mine it twice.
        already = (
            db.query(FAQ.id)
            .filter(
                FAQ.company_uuid == convo.company_uuid,
                FAQ.documentable_type == SOURCE_TYPE,
                FAQ.documentable_id == convo.id,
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
        transcript = transcript_from_messages(messages)
        if not transcript:
            return

        mined = extract_faqs_from_conversation(transcript)
        if not mined:
            logger.info("No FAQs mined from conversation %s", convo.id)
            return

        # Skip anything this assistant already answers. Exact-question matching
        # only — near-duplicate detection belongs with the human reviewing the
        # drafts, not here, where a false match silently drops a real answer.
        existing = {
            q for (q,) in db.query(FAQ.question).filter(
                FAQ.company_uuid == convo.company_uuid,
                FAQ.assistant_id == assistant.id,
            )
        }

        created = 0
        for row in mined:
            question = row["question"].strip()
            answer = row["answer"].strip()
            if question in existing:
                continue
            existing.add(question)
            db.add(FAQ(
                company_uuid=convo.company_uuid,
                assistant_id=assistant.id,
                documentable_id=convo.id,
                documentable_type=SOURCE_TYPE,
                question=question[:1000],
                answer=answer,
                embedding=generate_embedding(f"{question}\n{answer}"),
                status=0,  # draft — awaits approval on the FAQs screen
            ))
            created += 1

        db.commit()
        logger.info("Mined %s draft FAQs from conversation %s", created, convo.id)
    except Exception as e:
        logger.error("Conversation FAQ build failed for %s: %s", conversation_id, e)
        db.rollback()
    finally:
        db.close()


def _assistant_for(db, convo: Conversation):
    """The assistant handling this conversation — set on the conversation, else
    inherited from its inbox."""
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
    """Entry point for FastAPI BackgroundTasks.

    Deliberately `.run()` and not `.delay()`. Prod sets
    CELERY_TASK_ALWAYS_EAGER=true and runs no Celery worker, so `.delay()` would
    execute inline *inside the request* and hold the resolve response open for
    the length of an LLM call — the caller would watch "Resolve" spin. Handing
    it to BackgroundTasks instead runs it once the response has been sent.

    The tradeoff is the honest one: a process restart mid-run loses the mining.
    The conversation is still resolved, it simply has no mined FAQs, and because
    the task is idempotent it is safe to trigger again.
    """
    try:
        build_faqs_from_conversation.run(conversation_id)
    except Exception:  # logged and rolled back inside the task
        pass

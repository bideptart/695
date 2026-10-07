"""Agent copilot for website conversations: summary and suggested replies."""
import json
import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.config.database import get_db
from app.config.settings import settings
from app.middlewares.auth import get_current_user, get_company_uuid
from app.models.assistant import Assistant
from app.models.conversation import Conversation
from app.models.message import Message

logger = logging.getLogger(__name__)
router = APIRouter(tags=["conversation-assist"])

MAX_MESSAGES = 60
MAX_CHARS_PER_MESSAGE = 1000
SENTIMENTS = ("positive", "neutral", "negative")
# Cosine distance; on 17 Sep matches were <=0.49 and unrelated FAQs >=0.72.
MAX_FAQ_DISTANCE = 0.6

SUMMARY_PROMPT = (
    "You summarise a live website chat for the support agent who is taking it over. "
    "Use only what the transcript shows; never invent names, amounts, dates or order details. "
    "Private notes are internal context from colleagues.\n\n"
    "Reply with JSON only, in this exact shape:\n"
    "{\n"
    '  "summary": "two or three sentences on what has happened so far",\n'
    '  "intent": "one short phrase: what the customer wants",\n'
    '  "sentiment": "positive | neutral | negative",\n'
    '  "key_points": ["up to 4 short facts the agent must not miss"],\n'
    '  "next_step": "one sentence: what the agent should do next"\n'
    "}"
)

SUGGEST_PROMPT = (
    "You draft replies for a human support agent answering a website chat. "
    "Write as the agent, in first person, ready to send to the customer. "
    "Answer the customer's latest message. Base facts only on the knowledge base and the transcript; "
    "if the answer is not there, ask a clarifying question or say you will check, and never invent policies, prices or dates. "
    "Never reveal private notes. Keep each reply under 70 words.\n\n"
    "Reply with JSON only: {\"suggestions\": [\"reply\", \"reply\", \"reply\"]} — "
    "three distinct options: a direct answer, a shorter version, and one that asks for any detail still needed."
)


def _conversation(db: Session, company_uuid: str, conversation_id: str) -> Conversation:
    try:
        cid = int(conversation_id)
    except ValueError:
        raise HTTPException(404, "Conversation not found")
    convo = db.query(Conversation).filter_by(id=cid, company_uuid=company_uuid).first()
    if not convo:
        raise HTTPException(404, "Conversation not found")
    return convo


def _transcript(db: Session, convo: Conversation, include_notes: bool) -> tuple[str, list[Message]]:
    types = ("text", "note") if include_notes else ("text",)
    rows = (
        db.query(Message)
        .filter(Message.conversation_id == convo.id, Message.message_type.in_(types))
        .order_by(Message.id.desc())
        .limit(MAX_MESSAGES)
        .all()
    )[::-1]
    who = {"visitor": convo.visitor_name or "Customer", "assistant": "AI assistant", "agent": "Agent"}
    lines = []
    for m in rows:
        label = "PRIVATE NOTE" if m.message_type == "note" else who.get(m.role, m.role)
        lines.append(f"{label}: {(m.content or '').strip()[:MAX_CHARS_PER_MESSAGE]}")
    return "\n".join(lines), rows


def _require_llm():
    if not str(settings.openai_api_key or "").strip():
        raise HTTPException(503, "AI suggestions are not configured on this server.")


def _complete_json(system: str, user: str, temperature: float) -> dict:
    from openai import OpenAI

    client = OpenAI(api_key=settings.openai_api_key, timeout=45)
    response = client.chat.completions.create(
        model=settings.openai_chat_model,
        messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
        temperature=temperature,
        response_format={"type": "json_object"},
    )
    return json.loads(response.choices[0].message.content or "{}")


def _knowledge(db: Session, convo: Conversation, query: str) -> list:
    if not convo.captain_assistant_id or not query.strip():
        return []
    try:
        from app.models.faq import FAQ
        from app.services.llm.embedding_service import generate_embedding

        embedding = generate_embedding(query)
        if not embedding:
            return []
        distance = FAQ.embedding.cosine_distance(embedding)
        return (
            db.query(FAQ)
            .filter(FAQ.assistant_id == convo.captain_assistant_id, FAQ.status == 1, FAQ.embedding.isnot(None))
            .filter(distance < MAX_FAQ_DISTANCE)
            .order_by(distance)
            .limit(4)
            .all()
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("[assist] knowledge lookup failed for conversation %s: %s", convo.id, exc)
        return []


def _last_id(rows: list[Message]):
    return str(rows[-1].id) if rows else None


@router.post("/widget-conversations/{conversation_id}/assist/summary")
async def summarize_conversation(
    conversation_id: str,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    convo = _conversation(db, company_uuid, conversation_id)
    transcript, rows = _transcript(db, convo, include_notes=True)
    if not any(m.role == "visitor" for m in rows):
        raise HTTPException(422, "There is nothing to summarise until the customer has sent a message.")
    _require_llm()

    try:
        raw = await run_in_threadpool(_complete_json, SUMMARY_PROMPT, f"Transcript:\n\n{transcript}", 0.2)
    except Exception as exc:  # noqa: BLE001
        logger.warning("[assist] summary failed for conversation %s: %s", convo.id, exc)
        raise HTTPException(502, "The AI could not summarise this conversation. Try again in a moment.")

    sentiment = str(raw.get("sentiment") or "").strip().lower()
    key_points = [str(p).strip() for p in (raw.get("key_points") or []) if str(p).strip()][:4]
    summary = str(raw.get("summary") or "").strip()
    if not summary:
        raise HTTPException(502, "The AI returned an empty summary. Try again in a moment.")
    return {
        "data": {
            "summary": summary,
            "intent": str(raw.get("intent") or "").strip(),
            "sentiment": sentiment if sentiment in SENTIMENTS else None,
            "key_points": key_points,
            "next_step": str(raw.get("next_step") or "").strip(),
            "message_count": len(rows),
            "last_message_id": _last_id(rows),
            "generated_at": datetime.now(timezone.utc).isoformat(),
        }
    }


@router.post("/widget-conversations/{conversation_id}/assist/suggest-reply")
async def suggest_reply(
    conversation_id: str,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    convo = _conversation(db, company_uuid, conversation_id)
    transcript, rows = _transcript(db, convo, include_notes=True)
    last_visitor = next((m for m in reversed(rows) if m.role == "visitor" and m.message_type == "text"), None)
    if not last_visitor:
        raise HTTPException(422, "There is no customer message to reply to yet.")
    _require_llm()

    faqs = await run_in_threadpool(_knowledge, db, convo, last_visitor.content or "")
    assistant = None
    if convo.captain_assistant_id:
        assistant = db.query(Assistant).filter_by(id=convo.captain_assistant_id, company_uuid=company_uuid).first()

    parts = []
    if faqs:
        parts.append("Knowledge base:\n" + "\n".join(f"- Q: {f.question}\n  A: {f.answer}" for f in faqs))
    rules = [g for g in (getattr(assistant, "guardrails", None) or []) if g and str(g).strip()]
    if rules:
        parts.append("Rules the reply must follow:\n" + "\n".join(f"- {g}" for g in rules))
    style = [g for g in (getattr(assistant, "response_guidelines", None) or []) if g and str(g).strip()]
    if style:
        parts.append("Style guidelines:\n" + "\n".join(f"- {g}" for g in style))
    parts.append(f"Transcript:\n\n{transcript}")

    try:
        raw = await run_in_threadpool(_complete_json, SUGGEST_PROMPT, "\n\n".join(parts), 0.5)
    except Exception as exc:  # noqa: BLE001
        logger.warning("[assist] suggest-reply failed for conversation %s: %s", convo.id, exc)
        raise HTTPException(502, "The AI could not draft a reply. Try again in a moment.")

    seen, suggestions = set(), []
    for s in raw.get("suggestions") or []:
        text = str(s).strip()
        if text and text.lower() not in seen:
            seen.add(text.lower())
            suggestions.append(text)
    if not suggestions:
        raise HTTPException(502, "The AI returned no suggestions. Try again in a moment.")
    return {
        "data": {
            "suggestions": suggestions[:3],
            "sources": [f.question for f in faqs],
            "reply_to_message_id": str(last_visitor.id),
            "last_message_id": _last_id(rows),
            "generated_at": datetime.now(timezone.utc).isoformat(),
        }
    }

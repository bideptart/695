"""Agent-assist Copilot endpoints, backing the phone console's side panel.

Named `copilot_assist` to keep it clearly apart from `copilot.py`, which is
the admin-side Copilot *chat threads* feature — different surface, different
data.

The contracts here are fixed by the console (see the header of
frontend/src/pages/phone/console/copilot-client.ts) and are mounted under the
same /api/captain prefix every other Captain page already talks to, rather
than the /api/ai path the original note suggested, because the model, the
call store and the workers all live in this service.
"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.config.database import get_db
from app.middlewares.auth import get_current_user, get_company_uuid
from app.models import CopilotCall, CopilotSuggestion
from app.services.copilot.ids import normalize_sip_call_id
from app.services.copilot.ask_service import answer_question
from app.services.copilot.recap_service import build_context, build_recap

router = APIRouter(tags=["copilot-assist"])


class ContextRequest(BaseModel):
    sipCallId: Optional[str] = ""
    phone: Optional[str] = ""
    contactId: Optional[str] = ""


class RecapRequest(BaseModel):
    sipCallId: str
    refresh: bool = False


class AskRequest(BaseModel):
    question: str
    sipCallId: Optional[str] = ""
    # The console holds the dialpad session, so it composes the call facts
    # (caller, number, queue, campaign) and sends them with the question.
    context: Optional[str] = ""


class FeedbackRequest(BaseModel):
    sipCallId: str
    suggestionId: str
    vote: str
    comment: Optional[str] = None


@router.post("/copilot/context")
async def copilot_context(
    body: ContextRequest,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """What our call store knows about this caller, before the agent speaks.

    Returns only the rows the console cannot derive itself. The console merges
    these over its own live rows by key, so its contact and routing rows are
    never overwritten by a service that knows less about the session.

    `contactId` is accepted because the console sends it, and is not used yet:
    prior calls are found by phone number, and this store has no contact
    records of its own to join against.
    """
    return build_context(
        db,
        sip_call_id=str(body.sipCallId or "").strip(),
        phone=str(body.phone or "").strip(),
        contact_id=str(body.contactId or "").strip(),
        company_uuid=get_company_uuid(request),
    )


@router.post("/copilot/recap")
async def copilot_recap(
    body: RecapRequest,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """The post-call summary. Measured stats always; prose when a model is configured."""
    sip_call_id = str(body.sipCallId or "").strip()
    if not sip_call_id:
        raise HTTPException(400, "sipCallId is required")
    return build_recap(
        db,
        sip_call_id,
        refresh=bool(body.refresh),
        company_uuid=get_company_uuid(request),
    )


@router.post("/copilot/ask")
async def copilot_ask(
    body: AskRequest,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """Answer the agent's typed question, on this call's transcript and facts.

    Replaces the AI360 socket the Ask box was built against, which needs a token
    from a service that has been unreachable since 10 Sep 2026. See
    services/copilot/ask_service.py for why this deliberately does not go
    through the assistant orchestrator.

    A missing model or a failed call comes back as an empty `answer` with a
    `reason`, not an error status: the agent is mid-call, and the console shows
    the reason in the thread rather than raising a toast over the dialpad.
    """
    question = str(body.question or "").strip()
    if not question:
        raise HTTPException(400, "question is required")

    return answer_question(
        db,
        sip_call_id=str(body.sipCallId or "").strip(),
        question=question,
        company_uuid=get_company_uuid(request),
        context=str(body.context or ""),
    )


@router.post("/copilot/feedback")
async def copilot_feedback(
    body: FeedbackRequest,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """Thumbs up/down on a suggestion — the training signal for the copilot."""
    company_uuid = get_company_uuid(request)
    vote = str(body.vote or "").strip().lower()
    if vote not in ("up", "down"):
        raise HTTPException(400, "vote must be 'up' or 'down'")

    sip_call_id = normalize_sip_call_id(body.sipCallId)
    suggestion_key = str(body.suggestionId or "").strip()
    if not sip_call_id or not suggestion_key:
        raise HTTPException(400, "sipCallId and suggestionId are required")

    suggestion = (
        db.query(CopilotSuggestion)
        .filter(
            CopilotSuggestion.sip_call_id == sip_call_id,
            CopilotSuggestion.suggestion_key == suggestion_key,
            CopilotSuggestion.company_uuid == company_uuid,
        )
        .first()
    )
    if not suggestion:
        # A vote on a card we have no record of is a client/worker mismatch
        # worth surfacing, not something to silently accept.
        raise HTTPException(404, "suggestion not found")

    from sqlalchemy import func as sa_func

    suggestion.vote = vote
    suggestion.vote_comment = (body.comment or "").strip() or None
    suggestion.voted_at = sa_func.now()
    db.commit()
    return {"ok": True, "sipCallId": sip_call_id, "suggestionId": suggestion_key, "vote": vote}


@router.get("/copilot/calls/{sip_call_id}")
async def copilot_get_call(
    sip_call_id: str,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """The stored transcript and cards for one call.

    Not part of the console contract — it exists so the ingestion and worker
    can be inspected without a database client while this is being built.
    """
    sip_call_id = normalize_sip_call_id(sip_call_id)
    call = (
        db.query(CopilotCall)
        .filter(
            CopilotCall.sip_call_id == sip_call_id,
            CopilotCall.company_uuid == get_company_uuid(request),
        )
        .first()
    )
    if not call:
        raise HTTPException(404, "call not found")

    from app.services.copilot.recap_service import get_turns

    turns = get_turns(db, sip_call_id)
    suggestions = (
        db.query(CopilotSuggestion)
        .filter_by(sip_call_id=sip_call_id)
        .order_by(CopilotSuggestion.created_at.asc())
        .all()
    )
    return {
        "call": {
            "sip_call_id": call.sip_call_id,
            "socket_id": call.socket_id,
            "agent_user_uuid": call.agent_user_uuid,
            "domain": call.domain,
            "customer_phone": call.customer_phone,
            "started_at": call.started_at,
            "ended_at": call.ended_at,
        },
        "turns": [
            {"seq": t.seq, "speaker": t.speaker, "text": t.text} for t in turns
        ],
        "suggestions": [
            {
                "id": s.suggestion_key, "kind": s.kind, "level": s.level,
                "title": s.title, "body": s.body, "confidence": s.confidence,
                "sayNext": {"text": s.say_next_text} if s.say_next_text else None,
                "vote": s.vote,
            }
            for s in suggestions
        ],
    }

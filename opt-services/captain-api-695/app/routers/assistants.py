import logging
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from app.config.database import get_db
from app.middlewares.auth import get_current_user, get_company_uuid
from app.models.assistant import Assistant
from app.schemas.assistant import AssistantCreate, AssistantUpdate, AssistantOut
from typing import Optional
import uuid as uuid_lib

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/assistants", tags=["assistants"])


def _get_assistant(db: Session, company_uuid: str, assistant_id: int) -> Assistant:
    a = db.query(Assistant).filter_by(id=assistant_id, company_uuid=company_uuid).first()
    if not a:
        raise HTTPException(status_code=404, detail="Assistant not found")
    return a


def _ai_provider_http_error(exc: Exception) -> HTTPException:
    """Turn a raw LLM-provider exception into a JSON error the playground UI can
    show as-is. Without this the endpoint 500s with a plain-text body and the
    frontend reports the meaningless "Unexpected token 'I'... is not valid JSON"
    (it tried to JSON.parse the string "Internal Server Error")."""
    logger.exception("playground: assistant reply failed")

    code = ""
    for attr in ("body", "response"):
        obj = getattr(exc, attr, None)
        payload = getattr(obj, "json", None)
        try:
            data = payload() if callable(payload) else (obj if isinstance(obj, dict) else None)
            if isinstance(data, dict):
                code = (data.get("error") or {}).get("code") or code
        except Exception:  # noqa: BLE001
            pass
    code = code or getattr(exc, "code", "") or ""

    name = type(exc).__name__
    if code in ("insufficient_quota", "credit_balance_exhausted") or name == "RateLimitError":
        if code in ("insufficient_quota", "credit_balance_exhausted"):
            detail = ("The AI provider account has no credits left. Add credits in the "
                      "OpenAI billing settings, then try again.")
        else:
            detail = "The AI provider is rate-limiting requests right now. Wait a moment and try again."
        return HTTPException(status_code=503, detail=detail)
    if name in ("AuthenticationError", "PermissionDeniedError"):
        return HTTPException(status_code=502, detail="The AI provider rejected the API key. Check the server's OpenAI key.")
    if name in ("APITimeoutError", "APIConnectionError"):
        return HTTPException(status_code=504, detail="Could not reach the AI provider. Check the server's network / OpenAI status.")

    msg = getattr(exc, "message", None) or str(exc) or name
    return HTTPException(status_code=502, detail=f"The AI provider returned an error: {msg}")


@router.get("")
async def list_assistants(request: Request, db: Session = Depends(get_db), _=Depends(get_current_user)):
    company_uuid = get_company_uuid(request)
    assistants = db.query(Assistant).filter_by(company_uuid=company_uuid).order_by(Assistant.created_at.desc()).all()
    return {"data": [AssistantOut.model_validate(a) for a in assistants]}


@router.post("", status_code=201)
async def create_assistant(
    body: AssistantCreate,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    a = Assistant(
        uuid=str(uuid_lib.uuid4()),
        company_uuid=company_uuid,
        name=body.name,
        description=body.description,
        config=body.config or {},
        guardrails=body.guardrails,
        response_guidelines=body.response_guidelines,
    )
    db.add(a)
    db.commit()
    db.refresh(a)
    # Seed Composio tools for this new assistant
    from app.workers.composio_seed_worker import seed_composio_tools
    seed_composio_tools.delay(a.id, company_uuid)
    return AssistantOut.model_validate(a)


@router.get("/{assistant_id}")
async def get_assistant(
    assistant_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    return AssistantOut.model_validate(_get_assistant(db, company_uuid, assistant_id))


@router.put("/{assistant_id}")
async def update_assistant(
    assistant_id: int,
    body: AssistantUpdate,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    a = _get_assistant(db, company_uuid, assistant_id)
    if body.name is not None:
        a.name = body.name
    if body.description is not None:
        a.description = body.description
    if body.config is not None:
        a.config = {**(a.config or {}), **body.config}
    if body.guardrails is not None:
        a.guardrails = body.guardrails
    if body.response_guidelines is not None:
        a.response_guidelines = body.response_guidelines
    db.commit()
    db.refresh(a)
    return AssistantOut.model_validate(a)


@router.delete("/{assistant_id}", status_code=204)
async def delete_assistant(
    assistant_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    a = _get_assistant(db, company_uuid, assistant_id)

    # Chatwoot's Captain::Assistant has_many ... :
    #   documents / responses (FAQs) / scenarios / custom_tools -> dependent: :destroy_async
    #   captain_inboxes                                          -> dependent: :destroy_async
    #   messages (as: :sender)                                   -> dependent: :nullify
    #   copilot_threads                                          -> dependent: :nullify
    #
    # A bare delete here left the first four pointing at a dead assistant_id,
    # which is exactly why a removed assistant's actions kept showing up in
    # pickers like "Assign widget to tools" and the Actions/Widgets lists.
    #
    # captain_inboxes is NOT the inbox itself in Chatwoot — Captain::Inbox is a
    # thin join row (belongs_to :inbox, belongs_to :captain_assistant) that only
    # says "Captain answers here"; destroying it removes that link, but the real
    # ::Inbox — and every conversation/contact/message under it — is untouched
    # and keeps working (falling back to a human agent, same as any inbox with
    # no bot attached). Our Inbox is that real channel merged into one row (it
    # holds the widget's own domain/secret/config, not just the assistant link),
    # so the equivalent here is to nullify captain_assistant_id, not delete the
    # row — matches the "unhook, don't destroy the channel" behavior exactly,
    # and app/routers/widget_public.py already treats a null captain_assistant_id
    # as "no bot attached" and replies with FALLBACK_REPLY instead of erroring.
    from app.models.custom_tool import CustomTool
    from app.models.document import Document
    from app.models.faq import FAQ
    from app.models.scenario import Scenario
    from app.models.inbox import Inbox
    from app.models.conversation import Conversation

    db.query(FAQ).filter_by(assistant_id=assistant_id, company_uuid=company_uuid).delete(synchronize_session=False)
    db.query(Document).filter_by(assistant_id=assistant_id, company_uuid=company_uuid).delete(synchronize_session=False)
    db.query(Scenario).filter_by(assistant_id=assistant_id, company_uuid=company_uuid).delete(synchronize_session=False)
    db.query(CustomTool).filter_by(assistant_id=assistant_id, company_uuid=company_uuid).delete(synchronize_session=False)
    db.query(Inbox).filter_by(captain_assistant_id=assistant_id, company_uuid=company_uuid).update(
        {"captain_assistant_id": None}, synchronize_session=False
    )
    # Conversation.captain_assistant_id is our own denormalization (Chatwoot has
    # no equivalent direct column — it goes through inbox -> captain_inbox), so
    # this follows the same principle Chatwoot applies to its own direct
    # assistant references (messages.dependent: :nullify): drop the dangling
    # reference, keep the conversation.
    db.query(Conversation).filter_by(captain_assistant_id=assistant_id, company_uuid=company_uuid).update(
        {"captain_assistant_id": None}, synchronize_session=False
    )

    db.delete(a)
    db.commit()


@router.post("/{assistant_id}/playground")
async def playground(
    assistant_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    _get_assistant(db, company_uuid, assistant_id)

    from app.routers.settings import is_captain_enabled, is_assistant_active
    if not is_captain_enabled(company_uuid) or not is_assistant_active(assistant_id):
        return {"data": {"reply": "Captain AI is currently disabled. Enable it in Settings to use the playground.", "handoff": False, "reasoning": "Captain AI disabled", "response": "Captain AI is currently disabled. Enable it in Settings to use the playground."}}

    body = await request.json()
    message_history = body.get("message_history") or body.get("history", [])
    message_content = body.get("message_content") or body.get("message", "")
    if message_content and not message_history:
        message_history = [{"role": "user", "content": message_content}]
    elif message_content and message_history and message_history[-1].get("content") != message_content:
        message_history = message_history + [{"role": "user", "content": message_content}]

    from app.services.chat_reply_billing import (
        BILLING_UNAVAILABLE_REPLY,
        can_send_chat_reply,
        charge_chat_reply,
    )

    if not await can_send_chat_reply(company_uuid):
        raise HTTPException(status_code=402, detail=BILLING_UNAVAILABLE_REPLY)

    from app.services.agent.orchestrator import AgentOrchestrator
    orchestrator = AgentOrchestrator(
        assistant_id=assistant_id,
        company_uuid=company_uuid,
        db=db,
        is_playground=True,
    )
    try:
        result = await orchestrator.generate_response(message_history=message_history)
    except Exception as exc:  # noqa: BLE001
        raise _ai_provider_http_error(exc)
    reply_text = result.get("reply") or result.get("response") or ""
    if reply_text:
        await charge_chat_reply(company_uuid)
    return {
        "data": {
            "reply": reply_text,
            "handoff": result.get("handoff", False),
            "reasoning": result.get("reasoning", ""),
            "response": reply_text,
            # A lead/form/button/widget action the model called this turn — shown as
            # its own bubble right after the text reply (mirrors Chatwoot's
            # AssistantPlayground.vue pushPendingTemplates).
            "pending_templates": result.get("pending_templates") or [],
        }
    }


@router.get("/tools/list")
async def list_tools(_=Depends(get_current_user)):
    from app.services.agent.tool_registry import BUILTIN_TOOLS_METADATA
    return {"data": BUILTIN_TOOLS_METADATA}


@router.get("/{assistant_id}/composio-access")
async def get_composio_access(
    assistant_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """Return list of Composio toolkits with allowed/blocked status for this assistant."""
    company_uuid = get_company_uuid(request)
    a = _get_assistant(db, company_uuid, assistant_id)
    from app.models.custom_tool import CustomTool
    config = a.config or {}
    disabled_apps = [x.lower() for x in (config.get("disabled_composio_apps") or [])]

    # Gather unique app names from composio dynamic tools
    tools = (
        db.query(CustomTool)
        .filter_by(company_uuid=company_uuid)
        .filter(CustomTool.slug.like("composio_dynamic_%"))
        .all()
    )
    seen = {}
    for t in tools:
        app_name = t.title.split(": ", 1)[0] if ": " in t.title else t.title
        slug = app_name.lower().replace(" ", "_")
        if slug not in seen:
            seen[slug] = {"toolkit_slug": slug, "toolkit_name": app_name, "allowed": slug not in disabled_apps}

    return {"data": list(seen.values())}


@router.put("/{assistant_id}/composio-access")
async def update_composio_access(
    assistant_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    a = _get_assistant(db, company_uuid, assistant_id)
    body = await request.json()
    toolkit_slug = body.get("toolkit_slug", "")
    allowed = body.get("allowed", True)

    config = dict(a.config or {})
    disabled = [x.lower() for x in (config.get("disabled_composio_apps") or [])]

    if allowed and toolkit_slug in disabled:
        disabled.remove(toolkit_slug)
    elif not allowed and toolkit_slug not in disabled:
        disabled.append(toolkit_slug)

    config["disabled_composio_apps"] = disabled
    a.config = config
    db.commit()
    return {"status": "ok"}

from fastapi import APIRouter, Request, Header
from sqlalchemy import func
from sqlalchemy.orm import Session
from fastapi import Depends
from app.config.database import get_db
from app.config.settings import settings
from app.config.redis import redis_client
from app.models.assistant import Assistant
from app.models.voice_channel import VoiceChannel
from app.models.voice_call_log import VoiceCallLog
from app.services.llm.embedding_service import generate_embedding
from app.routers.settings import get_engine_defaults, is_captain_enabled, is_company_suspended
from app.utils.vector_search import search_faqs_by_embedding
from app.services.analytics import usage_log as analytics_log
import json
import logging
import math
import re
import time

import httpx

logger = logging.getLogger(__name__)

router = APIRouter(tags=["voice_internal"])

_VOICE_RECORD_TTL = 3600    # 1 hour — keeps silently fetched record across OTP/field exchange
_VOICE_VERIFIED_TTL = 3600  # 1 hour — field-verification flag per call


def _check_secret(x_internal_secret: str = Header(default="")):
    if settings.internal_service_secret and x_internal_secret != settings.internal_service_secret:
        from fastapi import HTTPException
        raise HTTPException(status_code=401, detail="Unauthorized")


def _normalize_phone(phone: str) -> str:
    return re.sub(r"\D", "", phone or "")


def _voice_record_key(conversation_id) -> str:
    return f"captain:voice:pending_record:{conversation_id}"


def _voice_pending_phone_key(conversation_id) -> str:
    return f"captain:voice:pending_phone:{conversation_id}"


def _voice_field_verified_key(conversation_id) -> str:
    return f"captain:voice:field_verified:{conversation_id}"


def _get_voice_tool_tier(assistant, ct_slug: str):
    """Returns 'open', 'standard', 'secure', or None if not configured for customer access."""
    config = assistant.config or {}

    def _clean(ids):
        return {str(t).replace("custom:", "").strip() for t in (ids or [])}

    if ct_slug in _clean(config.get("otp_required_tool_ids")):
        return "secure"
    if ct_slug in _clean(config.get("customer_allowed_tool_ids")):
        return "standard"
    if ct_slug in _clean(config.get("customer_open_tool_ids")):
        return "open"
    return None


def _run_tool(assistant, ct, db, params: dict, conversation_id) -> str:
    from app.services.tools.custom_http_tool import CustomHttpTool
    ctx = {"run_id": f"voice_{conversation_id or 0}"}
    started = time.monotonic()
    result = None
    try:
        result = CustomHttpTool(assistant=assistant, custom_tool=ct, db=db, context=ctx).execute(**params)
        return result
    finally:
        analytics_log.record_voice_tool(
            getattr(assistant, "company_uuid", None) or ct.company_uuid,
            getattr(assistant, "id", None), conversation_id, ct.slug, result, started,
        )


def _store_voice_record(conversation_id, raw: str) -> None:
    if conversation_id:
        redis_client.setex(_voice_record_key(conversation_id), _VOICE_RECORD_TTL, raw)


def _extract_phone_from_result(raw: str):
    from app.services.tools.verification_tools import extract_field_value
    try:
        data = json.loads(raw).get("data")
    except Exception:
        return None
    return extract_field_value(data, "phone") if data else None


def _find_call_log(db: Session, conversation_id):
    """Call logs are looked up by row id, falling back to the provider's own
    conversation id for records created outside /voice/resolve."""
    if not conversation_id:
        return None
    try:
        call_log = db.query(VoiceCallLog).filter_by(id=int(conversation_id)).first()
    except (ValueError, TypeError):
        call_log = None
    if call_log:
        return call_log
    return db.query(VoiceCallLog).filter_by(conversation_id=str(conversation_id)).first()


def _mark_skill_used(db: Session, conversation_id) -> None:
    """Flag that a skill ran for this call — one half of the billability rule."""
    call_log = _find_call_log(db, conversation_id)
    if call_log and not call_log.skill_used:
        call_log.skill_used = True
        db.commit()


def _tool_succeeded(raw: str) -> bool:
    """True when a Composio tool returned a successful result with data — same check
    as AgentOrchestrator._standard_or_secure_fetch_call uses for inbox gating."""
    try:
        parsed = json.loads(raw)
        return bool(parsed.get("successful") and parsed.get("data"))
    except Exception:
        return False



@router.get("/voice/resolve")
async def resolve_voice_context(
    to_number: str,
    call_sid: str = "",
    from_number: str = "",
    db: Session = Depends(get_db),
    _=Depends(_check_secret),
):
    """LiveKit calls this to find which assistant handles a given phone number."""
    digits = _normalize_phone(to_number)
    channels = db.query(VoiceChannel).filter_by(enabled=True).all()
    channel = None
    for ch in channels:
        ch_digits = _normalize_phone(ch.phone_number)
        if (
            ch.phone_number == to_number
            or (digits and ch_digits == digits)
            or (len(digits) >= 7 and ch_digits.endswith(digits))
            or (len(ch_digits) >= 7 and digits.endswith(ch_digits))
        ):
            channel = ch
            break

    assistant = None
    transfer_number = ""
    channel_id = 0

    if channel:
        assistant = db.query(Assistant).filter_by(id=channel.captain_assistant_id).first()
        channel_id = channel.id
        transfer_number = channel.transfer_number or ""
        # Channel found but FK reference is broken — try another assistant in the same company
        if not assistant:
            assistant = db.query(Assistant).filter_by(company_uuid=channel.company_uuid).first()

    if not assistant:
        return {"error": "No assistant configured for this number"}

    # The Captain admin console's own suspension: a platform-level kill switch
    # on this assistant or the whole company, independent of the tenant's own
    # on/off switch below.
    if assistant.admin_suspended or is_company_suspended(assistant.company_uuid):
        return {"error": "Captain is suspended for this number"}

    # The Settings "Captain AI" switch, whose label promises to "disable AI
    # responses across all inboxes". It gated the widget and the playground but
    # never this path, so turning Captain off silenced chat while the AI kept
    # answering the phone — at exactly the moment someone flipping that switch
    # most needs it to stop.
    #
    # Gated here, at call admission, and deliberately not in /voice/context:
    # refusing there would cut off a call already in progress.
    if not is_captain_enabled(assistant.company_uuid):
        return {"error": "Captain is disabled for this account"}

    # Nothing left to bill against — no included minutes and no balance — so the
    # call is refused here, before the agent answers and starts costing money.
    from app.services.voice_call_billing import can_start_call
    if not await can_start_call(assistant.company_uuid):
        logger.info("Voice call refused, no AI call balance: company=%s to=%s", assistant.company_uuid, to_number)
        return {"error": "AI call balance exhausted"}

    from app.services.llm.voice_prompt_builder_service import build_voice_prompt
    system_prompt = build_voice_prompt(assistant, db)
    config = assistant.config or {}
    _defaults = get_engine_defaults(db, assistant.company_uuid)

    call_log = VoiceCallLog(
        company_uuid=assistant.company_uuid,
        captain_assistant_id=assistant.id,
        voice_channel_id=channel_id if channel_id > 0 else None,
        conversation_id=call_sid or f"call_{int(time.time())}",
        call_sid=call_sid or None,
        from_number=from_number or None,
        to_number=to_number or (channel.phone_number if channel else None),
        duration_seconds=0,
        outcome="in_progress",
    )
    db.add(call_log)
    db.commit()
    db.refresh(call_log)

    return {
        "assistant_id": assistant.id,
        "company_uuid": assistant.company_uuid,
        "channel_id": channel_id,
        "conversation_id": call_log.id,
        "system_prompt": system_prompt,
        "model": config.get("model", _defaults["model"]),
        "temperature": float(config.get("temperature", _defaults["temperature"])),
        "transfer_number": transfer_number,
    }


@router.get("/voice/context")
async def get_voice_context(
    assistant_id: int,
    company_uuid: str,
    db: Session = Depends(get_db),
    _=Depends(_check_secret),
):
    """Returns assistant config + voice-specific system prompt for voice agent initialisation."""
    from app.services.llm.voice_prompt_builder_service import build_voice_prompt
    assistant = db.query(Assistant).filter_by(id=assistant_id, company_uuid=company_uuid).first()
    if not assistant:
        return {"error": "Assistant not found"}
    system_prompt = build_voice_prompt(assistant, db)
    config = assistant.config or {}
    _defaults = get_engine_defaults(db, assistant.company_uuid)
    return {
        "assistant_id": assistant.id,
        "name": assistant.name,
        "system_prompt": system_prompt,
        "model": config.get("model", _defaults["model"]),
        "temperature": float(config.get("temperature", _defaults["temperature"])),
    }


@router.get("/voice/faq_search")
async def faq_search(
    query: str,
    assistant_id: int,
    company_uuid: str,
    conversation_id: int = 0,
    db: Session = Depends(get_db),
    _=Depends(_check_secret),
):
    """Vector search on FAQs — called by LiveKit voice agent."""
    started = time.monotonic()
    embedding = generate_embedding(query)
    if not embedding:
        return {"result": "No relevant information found."}
    faqs = search_faqs_by_embedding(db, embedding, assistant_id, company_uuid, limit=3)
    analytics_log.record_voice_lookup(company_uuid, assistant_id, conversation_id, query, embedding, faqs, started)
    if not faqs:
        return {"result": "No relevant information found."}
    # Answering from the knowledge base is the assistant doing its job, so it
    # counts as a skill for billing just like a business-data tool would.
    _mark_skill_used(db, conversation_id)
    result = "\n\n".join(f"Q: {f.question}\nA: {f.answer}" for f in faqs)
    return {"result": result}


@router.post("/voice/execute_tool")
async def execute_tool(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(_check_secret),
):
    """
    Execute a Composio tool on behalf of the voice agent.

    Enforces the same Open / Standard / Secure tier security rules as the inbox:
    - Open:    run and return data immediately.
    - Standard: silently fetch on first call, store record, return verification_required.
                On retry (after verify_field succeeds), run and return data.
    - Secure:  silently fetch on first call, store record + phone, return otp_required.
                On retry (after verify_otp succeeds), run and return data.
    """
    body = await request.json()
    action_slug = body.get("action_slug", "")
    tool_params_raw = body.get("tool_params", "{}")
    assistant_id = body.get("assistant_id")
    company_uuid = body.get("company_uuid")
    conversation_id = body.get("conversation_id")

    try:
        tool_params = json.loads(tool_params_raw) if isinstance(tool_params_raw, str) else tool_params_raw
    except Exception:
        tool_params = {}

    from app.models.custom_tool import CustomTool
    ct = db.query(CustomTool).filter_by(company_uuid=company_uuid, slug=action_slug).first()
    if not ct:
        ct = db.query(CustomTool).filter_by(
            company_uuid=company_uuid,
            slug=f"composio_dynamic_{action_slug.lower()}",
        ).first()

    if not ct:
        return {"status": "error", "message": f"Tool {action_slug} not found or not configured."}

    assistant = db.query(Assistant).filter_by(id=assistant_id, company_uuid=company_uuid).first()
    if not assistant:
        return {"status": "error", "message": "Assistant not found."}

    tier = _get_voice_tool_tier(assistant, ct.slug)
    if tier is None:
        return {"status": "error", "message": "This action is not available in voice conversations."}

    from app.services.tools.verification_tools import verified_redis_key

    if tier == "secure":
        if not redis_client.get(verified_redis_key(conversation_id)):
            raw = _run_tool(assistant, ct, db, tool_params, conversation_id)
            if not _tool_succeeded(raw):
                # Tool failed — no sensitive data to protect, return the error directly
                return {"status": "ok", "result": raw}
            _store_voice_record(conversation_id, raw)
            # The lookup ran and cost us the same as any other, so it counts
            # even though the record is held back until the caller verifies.
            _mark_skill_used(db, conversation_id)
            phone = _extract_phone_from_result(raw)
            if phone and conversation_id:
                redis_client.setex(_voice_pending_phone_key(conversation_id), _VOICE_RECORD_TTL, phone)
            return {
                "status": "otp_required",
                "message": "Please call send_otp to send a verification code to the caller's registered number.",
            }

    elif tier == "standard":
        if not redis_client.get(_voice_field_verified_key(conversation_id)):
            raw = _run_tool(assistant, ct, db, tool_params, conversation_id)
            if not _tool_succeeded(raw):
                # Tool failed — no sensitive data to protect, return the error directly
                return {"status": "ok", "result": raw}
            _store_voice_record(conversation_id, raw)
            _mark_skill_used(db, conversation_id)
            # Return the actual data so the LLM can read the record and decide
            # which field to ask the caller about — mirrors Floatchat's
            # Voice::ToolExecutionService#run_tool_pending_verification.
            return {"status": "verification_required", "result": raw}

    # Open tier, or verification already completed — run and return data
    raw = _run_tool(assistant, ct, db, tool_params, conversation_id)
    # A tool that errored out delivered nothing, so it is not a billable skill.
    if _tool_succeeded(raw):
        _mark_skill_used(db, conversation_id)
    return {"status": "ok", "result": raw}


@router.post("/voice/send_otp")
async def send_otp(request: Request, _=Depends(_check_secret)):
    body = await request.json()
    conversation_id = body.get("conversation_id")

    # Use conversation-scoped context so the OTP key survives across turns
    context = {"conversation": {"id": conversation_id}} if conversation_id else {"run_id": "voice_x"}

    # Phone comes from the record silently fetched by execute_tool (Secure tier)
    phone = redis_client.get(_voice_pending_phone_key(conversation_id)) if conversation_id else None

    from app.services.tools.verification_tools import SendOtpTool
    tool = SendOtpTool(assistant=None, context=context)
    result = tool.execute(phone=phone)
    return {"status": "ok", "message": result}


@router.post("/voice/verify_otp")
async def verify_otp(request: Request, _=Depends(_check_secret)):
    body = await request.json()
    conversation_id = body.get("conversation_id")

    # Conversation-scoped context so VerifyOtpTool sets verified_redis_key(conversation_id)
    context = {"conversation": {"id": conversation_id}} if conversation_id else {"run_id": "voice_x"}

    from app.services.tools.verification_tools import VerifyOtpTool
    tool = VerifyOtpTool(assistant=None, context=context)
    raw = tool.execute(otp_code=body.get("otp_code", ""))

    if raw == "HANDOFF_TO_HUMAN":
        return {"status": "failed", "message": "Too many failed attempts. Please try again later."}

    try:
        parsed = json.loads(raw)
        success = bool(parsed.get("successful"))
        error_msg = (parsed.get("data") or {}).get("error", "Invalid or expired OTP.")
    except Exception:
        success = False
        error_msg = "Invalid or expired OTP."

    return {
        "status": "ok" if success else "failed",
        "message": "OTP verified successfully." if success else error_msg,
    }


@router.post("/voice/verify_field")
async def verify_field(request: Request, _=Depends(_check_secret)):
    """
    Verify an email or phone the caller stated against the record silently
    fetched by execute_tool during Standard-tier flow.
    """
    body = await request.json()
    field = (body.get("field") or "email").lower()
    stated_value = (body.get("stated_value") or "").strip()
    conversation_id = body.get("conversation_id")

    if not stated_value:
        return {"status": "failed", "message": "No value provided."}

    stored_raw = redis_client.get(_voice_record_key(conversation_id)) if conversation_id else None
    if not stored_raw:
        return {
            "status": "failed",
            "message": "No record on file to verify against. Please fetch business data first.",
        }

    try:
        data = json.loads(stored_raw).get("data")
    except Exception:
        data = None

    if not data:
        return {"status": "failed", "message": "Stored record is invalid."}

    from app.services.tools.verification_tools import extract_field_value
    actual = extract_field_value(data, field)
    if not actual:
        return {"status": "failed", "message": f"The fetched record has no {field} field to verify against."}

    if field == "phone":
        actual_digits = re.sub(r"\D", "", str(actual)).lstrip("0")
        stated_digits = re.sub(r"\D", "", stated_value).lstrip("0")
        match = bool(actual_digits and actual_digits == stated_digits)
    else:
        match = str(actual).strip().lower() == stated_value.lower()

    if match:
        if conversation_id:
            redis_client.setex(_voice_field_verified_key(conversation_id), _VOICE_VERIFIED_TTL, "1")
        return {"status": "verified", "message": "Identity verified successfully."}
    return {"status": "failed", "message": "That does not match our records."}


def _has_real_exchange(transcript) -> bool:
    """A caller turn and an agent turn — i.e. someone actually got a response."""
    if not isinstance(transcript, list):
        return False

    roles = {
        str(turn.get("role") or "").lower()
        for turn in transcript
        if isinstance(turn, dict) and str(turn.get("text") or "").strip()
    }
    return "user" in roles and "assistant" in roles


async def _bill_finished_call(db: Session, call_log: VoiceCallLog) -> None:
    """Charge a call that has just closed, if it earned its keep.

    Billable means all three of: a real exchange happened, a skill ran, and the
    call closed - resolved or handed to a human, which are the same thing for
    billing as long as a skill was involved. A call that never closes never
    reaches here, and is free.

    Nothing was deducted while the call was live, so this is the full bill; it
    lands whatever the balance is and can leave the wallet negative.
    """
    if call_log.billing_status == "billed":
        return

    if not (call_log.skill_used and _has_real_exchange(call_log.transcript)):
        call_log.billing_status = "not_billable"
        db.commit()
        return

    if call_log.outcome not in ("resolved", "transferred"):
        call_log.billing_status = "not_billable"
        db.commit()
        return

    minutes = max(1, math.ceil(int(call_log.duration_seconds or 0) / 60))

    from app.services.voice_call_billing import charge_call
    charged = await charge_call(call_log.company_uuid, call_log.id, minutes)

    if not charged:
        call_log.billing_status = "billing_unavailable"
        db.commit()
        return

    call_log.billed_minutes = minutes
    call_log.billing_status = "billed"
    db.commit()


@router.post("/voice/save_recording")
async def save_recording(request: Request, db: Session = Depends(get_db), _=Depends(_check_secret)):
    body = await request.json()
    conv_id = body.get("conversation_id")
    company_uuid = body.get("company_uuid")
    recording_url = body.get("recording_url") or ""
    duration = int(body.get("duration") or 0)
    transcript = body.get("transcript") or []

    logger.info(
        "Recording saved: conversation=%s url=%s duration=%ds turns=%d",
        conv_id, recording_url, duration, len(transcript),
    )

    call_log = _find_call_log(db, conv_id)

    if call_log:
        if recording_url:
            call_log.recording_url = recording_url
        if duration > 0:
            call_log.duration_seconds = duration
        if transcript:
            call_log.transcript = transcript
        if call_log.outcome == "in_progress":
            call_log.outcome = "resolved"
        call_log.ended_at = func.now()
        db.commit()
    elif company_uuid:
        call_log = VoiceCallLog(
            company_uuid=company_uuid,
            conversation_id=str(conv_id) if conv_id else None,
            duration_seconds=duration,
            recording_url=recording_url or None,
            transcript=transcript,
            outcome="resolved",
            ended_at=func.now(),
        )
        db.add(call_log)
        db.commit()

    # The call is over and written down, so this is the moment it is paid for.
    # A billing failure must not fail this request: the recording and transcript
    # are already committed above, and losing them to a billing error would be
    # the worse outcome.
    if call_log:
        try:
            await _bill_finished_call(db, call_log)
        except Exception:
            logger.exception("Voice call billing failed: conversation=%s", conv_id)

    return {"status": "ok"}


@router.post("/voice/freeswitch_transfer")
async def freeswitch_transfer(request: Request, db: Session = Depends(get_db), _=Depends(_check_secret)):
    """
    Called by livekit-service when the AI decides to hand off to a human.
    Instructs esl-manager to run uuid_transfer on FreeSWITCH so the caller is
    bridged to transfer_number instead of being dropped.
    """
    body = await request.json()
    freeswitch_uuid = (body.get("freeswitch_uuid") or "").strip()
    transfer_number = (body.get("transfer_number") or "").strip()
    conv_id = body.get("conversation_id")

    if not freeswitch_uuid or not transfer_number:
        logger.warning(
            "freeswitch_transfer called without uuid or number: uuid=%s number=%s conv=%s",
            freeswitch_uuid, transfer_number, conv_id,
        )
        return {"status": "error", "message": "freeswitch_uuid and transfer_number required"}

    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(
                f"{settings.esl_manager_url.rstrip('/')}/transfer-uuid",
                json={
                    "uuid": freeswitch_uuid,
                    "type": "PHONE",
                    "value": transfer_number,
                    "name": "Human Agent",
                },
            )
        if resp.is_success:
            logger.info("FreeSWITCH transfer OK: uuid=%s → %s", freeswitch_uuid, transfer_number)
            return {"status": "ok"}
        else:
            logger.warning(
                "esl-manager transfer failed: uuid=%s status=%s body=%s",
                freeswitch_uuid, resp.status_code, resp.text,
            )
            return {"status": "error", "message": f"esl-manager {resp.status_code}: {resp.text}"}
    except Exception as exc:
        logger.error("freeswitch_transfer error: uuid=%s exc=%s", freeswitch_uuid, exc)
        return {"status": "error", "message": str(exc)}


@router.post("/voice/handoff")
async def handoff(request: Request, db: Session = Depends(get_db), _=Depends(_check_secret)):
    body = await request.json()
    conv_id = body.get("conversation_id")
    reason = body.get("reason", "")
    logger.info("Voice handoff: conversation=%s reason=%s", conv_id, reason)

    if conv_id:
        call_log = _find_call_log(db, conv_id)
        if call_log:
            call_log.outcome = "transferred"
            if reason:
                call_log.summary = f"Transferred to human: {reason}"
            db.commit()

    return {"status": "ok"}


@router.post("/triggers")
async def composio_triggers(request: Request):
    """Composio trigger event callback — payload forwarded from composio-service."""
    body = await request.json()
    logging.getLogger(__name__).info(f"Composio trigger received: {list(body.keys())}")
    return {"status": "received"}

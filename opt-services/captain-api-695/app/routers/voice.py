import logging

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from app.config.database import get_db
from app.config.settings import settings
from app.middlewares.auth import get_current_user, get_company_uuid
from app.models.assistant import Assistant
from app.models.voice_channel import VoiceChannel
from app.models.voice_call_log import VoiceCallLog
from app.services.voice import sip_provisioning_service

logger = logging.getLogger(__name__)

router = APIRouter(tags=["voice"])


@router.get("/voice/channels")
async def list_voice_channels(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    channels = db.query(VoiceChannel).filter_by(company_uuid=company_uuid).all()
    result = []
    for ch in channels:
        assistant = db.query(Assistant).filter_by(id=ch.captain_assistant_id).first()
        result.append({
            "id": ch.id,
            "channel_id": ch.id,
            "phone_number": ch.phone_number,
            "label": ch.label or f"Voice ({ch.phone_number})",
            "did_uuid": ch.did_uuid,
            "assistant_id": ch.captain_assistant_id,
            "assistant_name": assistant.name if assistant else None,
            "transfer_number": ch.transfer_number or "",
            "enabled": ch.enabled,
            "created_at": ch.created_at.isoformat() if ch.created_at else None,
        })
    return {"data": result}


# Backward-compat alias for floatchat /voice/inboxes
@router.get("/voice/inboxes")
async def list_voice_inboxes(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    return await list_voice_channels(request, db)


@router.post("/voice/channels", status_code=201)
async def create_or_link_voice_channel(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    body = await request.json()
    phone_number = str(body.get("phone_number") or "").strip()
    assistant_id = body.get("assistant_id")
    label = body.get("label") or f"Voice ({phone_number})"
    did_uuid = body.get("did_uuid")
    transfer_number = body.get("transfer_number")

    if not phone_number:
        raise HTTPException(400, "phone_number required")
    if not assistant_id:
        raise HTTPException(400, "assistant_id required")

    assistant = db.query(Assistant).filter_by(id=assistant_id, company_uuid=company_uuid).first()
    if not assistant:
        raise HTTPException(404, "Assistant not found")

    existing = db.query(VoiceChannel).filter_by(company_uuid=company_uuid, phone_number=phone_number).first()
    if existing:
        existing.captain_assistant_id = assistant.id
        existing.label = label
        if did_uuid:
            existing.did_uuid = did_uuid
        if transfer_number is not None:
            existing.transfer_number = transfer_number
        existing.enabled = True
        db.commit()
        db.refresh(existing)
        ch = existing
    else:
        ch = VoiceChannel(
            company_uuid=company_uuid,
            captain_assistant_id=assistant.id,
            phone_number=phone_number,
            label=label,
            did_uuid=did_uuid,
            transfer_number=transfer_number,
            enabled=True,
        )
        db.add(ch)
        db.commit()
        db.refresh(ch)

    # Tell default-api to update the MySQL DID's forward_call_actions so
    # FreeSWITCH routes inbound calls to the AI context instead of the old IVR.
    # This is fire-and-forget — a failure doesn't block the response but is
    # logged so the operator knows to check the number's routing manually.
    internal_api_url = settings.captain_internal_api_url or settings.main_api_url
    if settings.private_call_secret and internal_api_url:
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.post(
                    f"{internal_api_url.rstrip('/')}/internal/captain/did/enable-ai-routing",
                    json={
                        "phone_number": ch.phone_number,
                        "company_uuid": ch.company_uuid,
                        "assistant_name": assistant.name,
                    },
                    headers={"Authorization": f"Bearer {settings.private_call_secret}"},
                )
                if not resp.is_success:
                    logger.warning(
                        "enable-ai-routing failed for %s: %s %s",
                        ch.phone_number, resp.status_code, resp.text,
                    )
        except Exception as exc:
            logger.warning("enable-ai-routing request error for %s: %s", ch.phone_number, exc)

    # Provision LiveKit SIP trunk + dispatch rule for this number (fire-and-forget).
    if not ch.livekit_sip_trunk_id:
        trunk_id, rule_id = await sip_provisioning_service.provision(
            phone_number=ch.phone_number,
            label=ch.label or ch.phone_number,
            channel_id=ch.id,
        )
        if trunk_id:
            ch.livekit_sip_trunk_id = trunk_id
            ch.livekit_sip_dispatch_rule_id = rule_id
            db.commit()

    return {
        "id": ch.id,
        "phone_number": ch.phone_number,
        "label": ch.label,
        "assistant_id": ch.captain_assistant_id,
        "assistant_name": assistant.name,
        "did_uuid": ch.did_uuid,
        "transfer_number": ch.transfer_number,
        "enabled": ch.enabled,
        "livekit_sip_trunk_id": ch.livekit_sip_trunk_id,
        "livekit_sip_dispatch_rule_id": ch.livekit_sip_dispatch_rule_id,
    }


# Playground voice test: a LiveKit session with the voice agent for this number.
@router.post("/voice/channels/{channel_id}/test-session")
async def create_voice_test_session(
    channel_id: int,
    request: Request,
    db: Session = Depends(get_db),
    user=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    ch = db.query(VoiceChannel).filter_by(id=channel_id, company_uuid=company_uuid).first()
    if not ch:
        raise HTTPException(404, "Voice number not found")
    if not ch.enabled:
        raise HTTPException(400, "This voice number is turned off")
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                f"{settings.livekit_service_url.rstrip('/')}/test-session",
                json={"phone_number": ch.phone_number, "identity": str(user.get("user_id") or "admin")[:40]},
                headers={"X-Internal-Secret": settings.internal_service_secret},
            )
    except httpx.HTTPError as exc:
        logger.warning("voice test-session request failed: %s", exc)
        raise HTTPException(502, "The voice service is not reachable")
    if not resp.is_success:
        logger.warning("voice test-session failed: %s %s", resp.status_code, resp.text[:200])
        raise HTTPException(502, "Could not start the voice test")
    return {"data": resp.json()}


@router.put("/voice/channels/{channel_id}")
async def update_voice_channel(
    channel_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    ch = db.query(VoiceChannel).filter_by(id=channel_id, company_uuid=company_uuid).first()
    if not ch:
        raise HTTPException(404, "Voice channel not found")

    body = await request.json()
    if "assistant_id" in body:
        assistant = db.query(Assistant).filter_by(id=body["assistant_id"], company_uuid=company_uuid).first()
        if not assistant:
            raise HTTPException(404, "Assistant not found")
        ch.captain_assistant_id = assistant.id

    if "label" in body:
        ch.label = body["label"]
    if "transfer_number" in body:
        ch.transfer_number = body["transfer_number"]
    if "enabled" in body:
        ch.enabled = bool(body["enabled"])

    db.commit()
    db.refresh(ch)

    assistant = db.query(Assistant).filter_by(id=ch.captain_assistant_id).first()
    return {
        "id": ch.id,
        "phone_number": ch.phone_number,
        "label": ch.label,
        "assistant_id": ch.captain_assistant_id,
        "assistant_name": assistant.name if assistant else None,
        "transfer_number": ch.transfer_number,
        "enabled": ch.enabled,
    }


@router.delete("/voice/channels/{channel_id}", status_code=204)
async def delete_voice_channel(
    channel_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    ch = db.query(VoiceChannel).filter_by(id=channel_id, company_uuid=company_uuid).first()
    if ch:
        trunk_id = ch.livekit_sip_trunk_id
        rule_id = ch.livekit_sip_dispatch_rule_id
        phone_number = ch.phone_number
        company_uuid = ch.company_uuid
        db.delete(ch)
        db.commit()
        await sip_provisioning_service.deprovision(trunk_id, rule_id, phone_number)
        internal_api_url = settings.captain_internal_api_url or settings.main_api_url
        if settings.private_call_secret and internal_api_url:
            try:
                async with httpx.AsyncClient(timeout=8.0) as client:
                    resp = await client.post(
                        f"{internal_api_url.rstrip('/')}/internal/captain/did/disable-ai-routing",
                        json={"phone_number": phone_number, "company_uuid": company_uuid},
                        headers={"Authorization": f"Bearer {settings.private_call_secret}"},
                    )
                    if not resp.is_success:
                        logger.warning(
                            "disable-ai-routing failed for %s: %s %s",
                            phone_number, resp.status_code, resp.text,
                        )
            except Exception as exc:
                logger.warning("disable-ai-routing request error for %s: %s", phone_number, exc)


def _format_call_log(log: VoiceCallLog) -> dict:
    return {
        "id": str(log.id),
        "call_id": str(log.id),
        "session_id": str(log.id),
        "company_uuid": log.company_uuid,
        "assistant_id": log.captain_assistant_id,
        "channel_id": log.voice_channel_id,
        "from_number": log.from_number or "—",
        "to_number": log.to_number or "—",
        "duration_seconds": log.duration_seconds or 0,
        "duration": log.duration_seconds or 0,
        "outcome": log.outcome or "resolved",
        "status": log.outcome or "resolved",
        "recording_url": log.recording_url or None,
        "transcript": log.transcript or [],
        "summary": log.summary or None,
        "started_at": log.started_at.isoformat() if log.started_at else (log.created_at.isoformat() if log.created_at else None),
        "ended_at": log.ended_at.isoformat() if log.ended_at else None,
        "created_at": log.created_at.isoformat() if log.created_at else None,
    }


@router.get("/voice/inboxes/{inbox_id}/calls")
@router.get("/voice/channels/{inbox_id}/calls")
async def list_calls(
    inbox_id: int,
    request: Request,
    page: int = 1,
    limit: int = 50,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    query = db.query(VoiceCallLog).filter_by(company_uuid=company_uuid)

    # Check if channel exists to match by id or phone_number
    ch = db.query(VoiceChannel).filter_by(id=inbox_id, company_uuid=company_uuid).first()
    if ch:
        query = query.filter(
            (VoiceCallLog.voice_channel_id == ch.id) | (VoiceCallLog.to_number == ch.phone_number)
        )
    else:
        query = query.filter(VoiceCallLog.voice_channel_id == inbox_id)

    total_count = query.count()
    offset = max(0, (page - 1) * limit)
    logs = query.order_by(VoiceCallLog.started_at.desc()).offset(offset).limit(limit).all()

    return {
        "data": [_format_call_log(log) for log in logs],
        "meta": {"total_count": total_count, "page": page, "limit": limit, "inbox_id": inbox_id},
    }


@router.get("/voice/calls")
async def list_all_calls(
    request: Request,
    channel_id: int | None = None,
    assistant_id: int | None = None,
    page: int = 1,
    limit: int = 50,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    query = db.query(VoiceCallLog).filter_by(company_uuid=company_uuid)

    if channel_id:
        ch = db.query(VoiceChannel).filter_by(id=channel_id, company_uuid=company_uuid).first()
        if ch:
            query = query.filter(
                (VoiceCallLog.voice_channel_id == ch.id) | (VoiceCallLog.to_number == ch.phone_number)
            )
        else:
            query = query.filter(VoiceCallLog.voice_channel_id == channel_id)

    if assistant_id:
        query = query.filter(VoiceCallLog.captain_assistant_id == assistant_id)

    total_count = query.count()
    offset = max(0, (page - 1) * limit)
    logs = query.order_by(VoiceCallLog.started_at.desc()).offset(offset).limit(limit).all()

    return {
        "data": [_format_call_log(log) for log in logs],
        "meta": {"total_count": total_count, "page": page, "limit": limit},
    }


@router.get("/voice/calls/{call_id}")
async def get_call_detail(
    call_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    log = db.query(VoiceCallLog).filter_by(id=call_id, company_uuid=company_uuid).first()
    if not log:
        raise HTTPException(status_code=404, detail="Call record not found")
    return {"data": _format_call_log(log)}

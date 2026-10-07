"""Captain admin console API: cross-tenant views and platform controls. Reached only via admin-captain's nginx."""
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, or_, text
from sqlalchemy.orm import Session

from app.config.database import get_db
from app.config.settings import settings as app_settings
from app.middlewares.admin_auth import (
    can_edit, clear_login_failures, client_ip, current_admin, hash_password, issue_token,
    login_locked, owner_only, record_login_failure, require_gateway, verify_password,
)
from app.models import (
    Assistant, Contact, Conversation, CustomTool, Document, FAQ, Inbox, Message, Scenario,
    VoiceCallLog, VoiceChannel,
)
from app.models.admin import ADMIN_ROLES, AdminAudit, AdminUser
from app.routers.settings import AVAILABLE_MODELS, CaptainEngineSettings

router = APIRouter(prefix="/admin", tags=["captain-admin"], dependencies=[Depends(require_gateway)])

DOC_STATUS = {0: "pending", 1: "processing", 2: "available", 3: "failed"}


def _iso(v):
    return v.isoformat() if v else None


def _page(request: Request, default_size: int = 25):
    try:
        page = max(1, int(request.query_params.get("page", 1)))
        size = min(100, max(1, int(request.query_params.get("page_size", default_size))))
    except ValueError:
        page, size = 1, default_size
    return page, size


def _paged(query, page: int, size: int):
    total = query.order_by(None).count()
    return query.offset((page - 1) * size).limit(size).all(), {"page": page, "page_size": size, "total": total}


def _audit(db: Session, request: Request, admin: AdminUser, action: str, target_type=None, target_id=None,
           company_uuid=None, detail=None):
    db.add(AdminAudit(
        admin_uuid=admin.uuid if admin else None, admin_email=admin.email if admin else None,
        action=action, target_type=target_type, target_id=str(target_id) if target_id is not None else None,
        company_uuid=company_uuid, detail=detail or {}, ip=client_ip(request),
    ))


def _engine_row(db: Session, company_uuid: str) -> CaptainEngineSettings:
    row = db.query(CaptainEngineSettings).filter_by(company_uuid=company_uuid).first()
    if not row:
        row = CaptainEngineSettings(company_uuid=company_uuid, is_enabled=True,
                                    default_model_name=app_settings.openai_chat_model, default_temperature=0.3)
        db.add(row)
        db.flush()
    return row


def _labels(db: Session, company_uuids) -> dict:
    """Best display name per company: admin label, else widget domain, else first assistant name."""
    ids = [c for c in set(company_uuids) if c]
    if not ids:
        return {}
    out = {}
    for cu, label in db.query(CaptainEngineSettings.company_uuid, CaptainEngineSettings.admin_label) \
            .filter(CaptainEngineSettings.company_uuid.in_(ids)).all():
        if label:
            out[cu] = label
    rest = [c for c in ids if c not in out]
    if rest:
        for cu, dom in db.query(Inbox.company_uuid, Inbox.website_domain) \
                .filter(Inbox.company_uuid.in_(rest), Inbox.website_domain.isnot(None), Inbox.website_domain != "") \
                .order_by(Inbox.id).all():
            out.setdefault(cu, dom)
    rest = [c for c in ids if c not in out]
    if rest:
        for cu, name in db.query(Assistant.company_uuid, Assistant.name) \
                .filter(Assistant.company_uuid.in_(rest)).order_by(Assistant.id).all():
            out.setdefault(cu, name)
    return out


# ---------- auth ----------

@router.post("/auth/login")
async def login(request: Request, db: Session = Depends(get_db)):
    body = await request.json()
    email = str(body.get("email") or "").strip().lower()
    password = str(body.get("password") or "")
    ip = client_ip(request)
    if not email or not password:
        raise HTTPException(status_code=400, detail="Email and password are required.")
    if login_locked(email, ip):
        raise HTTPException(status_code=429, detail="Too many failed attempts. Try again in 15 minutes.")
    user = db.query(AdminUser).filter(func.lower(AdminUser.email) == email).first()
    if not user or not user.is_active or not verify_password(password, user.password_hash):
        record_login_failure(email, ip)
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    clear_login_failures(email, ip)
    user.last_login_at = datetime.now(timezone.utc)
    _audit(db, request, user, "auth.login")
    db.commit()
    return {"token": issue_token(user), "admin": user.to_dict()}


@router.get("/auth/me")
def me(admin: AdminUser = Depends(current_admin)):
    return {"admin": admin.to_dict()}


@router.post("/auth/change-password")
async def change_password(request: Request, db: Session = Depends(get_db), admin: AdminUser = Depends(current_admin)):
    body = await request.json()
    if not verify_password(str(body.get("current_password") or ""), admin.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    new = str(body.get("new_password") or "")
    if len(new) < 10:
        raise HTTPException(status_code=400, detail="New password must be at least 10 characters.")
    admin.password_hash = hash_password(new)
    admin.token_version = (admin.token_version or 0) + 1
    _audit(db, request, admin, "auth.change_password")
    db.commit()
    return {"token": issue_token(admin), "admin": admin.to_dict()}


# ---------- overview ----------

@router.get("/overview")
def overview(request: Request, db: Session = Depends(get_db), _=Depends(current_admin)):
    try:
        days = min(180, max(7, int(request.query_params.get("days", 30))))
    except ValueError:
        days = 30
    since = datetime.now(timezone.utc) - timedelta(days=days)

    companies = db.execute(text("""
        SELECT count(*) FROM (
          SELECT company_uuid FROM captain_assistants UNION SELECT company_uuid FROM captain_inboxes
          UNION SELECT company_uuid FROM captain_conversations UNION SELECT company_uuid FROM captain_voice_call_logs
        ) c""")).scalar() or 0
    active = db.execute(text("""
        SELECT count(*) FROM (
          SELECT company_uuid FROM captain_conversations WHERE last_message_at >= :s
          UNION SELECT company_uuid FROM captain_voice_call_logs WHERE started_at >= :s
        ) c"""), {"s": since}).scalar() or 0

    totals = {
        "companies": companies,
        "active_companies": active,
        "suspended_companies": db.query(CaptainEngineSettings).filter_by(admin_suspended=True).count(),
        "assistants": db.query(Assistant).count(),
        "inboxes": db.query(Inbox).count(),
        "voice_channels": db.query(VoiceChannel).count(),
        "documents": db.query(Document).count(),
        "faqs": db.query(FAQ).count(),
        "conversations": db.query(Conversation).count(),
        "messages": db.query(Message).count(),
        "voice_calls": db.query(VoiceCallLog).count(),
        "voice_minutes": round((db.query(func.coalesce(func.sum(VoiceCallLog.duration_seconds), 0)).scalar() or 0) / 60, 1),
    }
    period = {
        "conversations": db.query(Conversation).filter(Conversation.created_at >= since).count(),
        "messages": db.query(Message).filter(Message.created_at >= since).count(),
        "voice_calls": db.query(VoiceCallLog).filter(VoiceCallLog.started_at >= since).count(),
        "voice_minutes": round((db.query(func.coalesce(func.sum(VoiceCallLog.duration_seconds), 0))
                                .filter(VoiceCallLog.started_at >= since).scalar() or 0) / 60, 1),
    }

    series_rows = db.execute(text("""
        WITH d AS (SELECT generate_series(date_trunc('day', CAST(:s AS timestamptz)), date_trunc('day', now()), interval '1 day')::date AS day)
        SELECT d.day,
          (SELECT count(*) FROM captain_conversations c WHERE c.created_at::date = d.day) AS conversations,
          (SELECT count(*) FROM captain_messages m WHERE m.created_at::date = d.day AND m.message_type = 'text') AS messages,
          (SELECT count(*) FROM captain_voice_call_logs v WHERE v.started_at::date = d.day) AS voice_calls,
          (SELECT coalesce(sum(duration_seconds), 0) FROM captain_voice_call_logs v WHERE v.started_at::date = d.day) AS voice_seconds
        FROM d ORDER BY d.day"""), {"s": since}).fetchall()
    series = [{"date": r.day.isoformat(), "conversations": r.conversations, "messages": r.messages,
               "voice_calls": r.voice_calls, "voice_minutes": round(r.voice_seconds / 60, 1)} for r in series_rows]

    top_rows = db.execute(text("""
        SELECT company_uuid, sum(conv) AS conversations, sum(msg) AS messages, sum(calls) AS voice_calls FROM (
          SELECT c.company_uuid, count(DISTINCT c.id) AS conv, count(m.id) AS msg, 0 AS calls
            FROM captain_conversations c LEFT JOIN captain_messages m ON m.conversation_id = c.id AND m.created_at >= :s
           WHERE c.last_message_at >= :s OR c.created_at >= :s GROUP BY c.company_uuid
          UNION ALL
          SELECT company_uuid, 0, 0, count(*) FROM captain_voice_call_logs WHERE started_at >= :s GROUP BY company_uuid
        ) x GROUP BY company_uuid ORDER BY sum(msg) + sum(calls) * 10 DESC LIMIT 8"""), {"s": since}).fetchall()
    labels = _labels(db, [r.company_uuid for r in top_rows])
    top = [{"company_uuid": r.company_uuid, "label": labels.get(r.company_uuid), "conversations": int(r.conversations),
            "messages": int(r.messages), "voice_calls": int(r.voice_calls)} for r in top_rows]

    channels = [{"channel": ch or "website", "count": n} for ch, n in
                db.query(Inbox.channel_type, func.count(Inbox.id)).group_by(Inbox.channel_type).all()]
    outcomes = [{"outcome": o or "unknown", "count": n} for o, n in
                db.query(VoiceCallLog.outcome, func.count(VoiceCallLog.id))
                .filter(VoiceCallLog.started_at >= since).group_by(VoiceCallLog.outcome).all()]

    return {"days": days, "totals": totals, "period": period, "series": series, "top_companies": top,
            "inbox_channels": channels, "voice_outcomes": outcomes}


# ---------- companies ----------

_COMPANY_SQL = """
WITH ids AS (
  SELECT company_uuid FROM captain_assistants UNION SELECT company_uuid FROM captain_inboxes
  UNION SELECT company_uuid FROM captain_conversations UNION SELECT company_uuid FROM captain_voice_call_logs
  UNION SELECT company_uuid FROM captain_engine_settings
)
SELECT ids.company_uuid,
  (SELECT count(*) FROM captain_assistants a WHERE a.company_uuid = ids.company_uuid) AS assistants,
  (SELECT count(*) FROM captain_inboxes i WHERE i.company_uuid = ids.company_uuid) AS inboxes,
  (SELECT count(*) FROM captain_voice_channels vc WHERE vc.company_uuid = ids.company_uuid) AS voice_channels,
  (SELECT count(*) FROM captain_documents d WHERE d.company_uuid = ids.company_uuid) AS documents,
  (SELECT count(*) FROM captain_conversations c WHERE c.company_uuid = ids.company_uuid) AS conversations,
  (SELECT count(*) FROM captain_voice_call_logs v WHERE v.company_uuid = ids.company_uuid) AS voice_calls,
  GREATEST(
    (SELECT max(last_message_at) FROM captain_conversations c WHERE c.company_uuid = ids.company_uuid),
    (SELECT max(started_at) FROM captain_voice_call_logs v WHERE v.company_uuid = ids.company_uuid)
  ) AS last_activity_at,
  (SELECT min(created_at) FROM captain_assistants a WHERE a.company_uuid = ids.company_uuid) AS first_seen_at,
  s.is_enabled, s.admin_suspended, s.admin_label, s.default_model_name
FROM ids LEFT JOIN captain_engine_settings s ON s.company_uuid = ids.company_uuid
WHERE ids.company_uuid IS NOT NULL
"""


def _company_row(r, labels) -> dict:
    return {
        "company_uuid": r.company_uuid,
        "label": labels.get(r.company_uuid),
        "assistants": r.assistants, "inboxes": r.inboxes, "voice_channels": r.voice_channels,
        "documents": r.documents, "conversations": r.conversations, "voice_calls": r.voice_calls,
        "last_activity_at": _iso(r.last_activity_at), "first_seen_at": _iso(r.first_seen_at),
        "is_enabled": True if r.is_enabled is None else bool(r.is_enabled),
        "admin_suspended": bool(r.admin_suspended),
        "model": r.default_model_name or app_settings.openai_chat_model,
    }


@router.get("/companies")
def list_companies(request: Request, db: Session = Depends(get_db), _=Depends(current_admin)):
    rows = db.execute(text(_COMPANY_SQL)).fetchall()
    labels = _labels(db, [r.company_uuid for r in rows])
    items = [_company_row(r, labels) for r in rows]

    q = (request.query_params.get("search") or "").strip().lower()
    if q:
        items = [c for c in items if q in c["company_uuid"].lower() or q in (c["label"] or "").lower()]
    status = request.query_params.get("status") or "all"
    if status == "suspended":
        items = [c for c in items if c["admin_suspended"]]
    elif status == "disabled":
        items = [c for c in items if not c["is_enabled"] and not c["admin_suspended"]]
    elif status == "active":
        items = [c for c in items if c["is_enabled"] and not c["admin_suspended"]]

    sort = request.query_params.get("sort") or "activity"
    keyf = {
        "activity": lambda c: c["last_activity_at"] or "",
        "conversations": lambda c: c["conversations"],
        "voice_calls": lambda c: c["voice_calls"],
        "assistants": lambda c: c["assistants"],
        "name": lambda c: (c["label"] or "~").lower(),
    }.get(sort, lambda c: c["last_activity_at"] or "")
    items.sort(key=keyf, reverse=sort != "name")

    page, size = _page(request)
    return {"data": items[(page - 1) * size: page * size], "meta": {"page": page, "page_size": size, "total": len(items)}}


@router.get("/companies/{company_uuid}")
def company_detail(company_uuid: str, db: Session = Depends(get_db), _=Depends(current_admin)):
    rows = db.execute(text(_COMPANY_SQL + " AND ids.company_uuid = :cu"), {"cu": company_uuid}).fetchall()
    if not rows:
        raise HTTPException(status_code=404, detail="Company not found in Captain.")
    labels = _labels(db, [company_uuid])
    summary = _company_row(rows[0], labels)
    s = db.query(CaptainEngineSettings).filter_by(company_uuid=company_uuid).first()
    settings_out = {
        "is_enabled": s.is_enabled if s else True,
        "default_model_name": (s.default_model_name if s else None) or app_settings.openai_chat_model,
        "default_temperature": s.default_temperature if s and s.default_temperature is not None else 0.3,
        "admin_suspended": bool(s.admin_suspended) if s else False,
        "admin_suspended_reason": s.admin_suspended_reason if s else None,
        "admin_suspended_at": _iso(s.admin_suspended_at) if s else None,
        "admin_label": s.admin_label if s else None,
        "admin_notes": s.admin_notes if s else None,
        "available_models": AVAILABLE_MODELS,
    }

    assistants = db.query(Assistant).filter_by(company_uuid=company_uuid).order_by(Assistant.id).all()
    a_ids = [a.id for a in assistants]

    def counts(model, col):
        if not a_ids:
            return {}
        return dict(db.query(col, func.count(model.id)).filter(col.in_(a_ids)).group_by(col).all())

    docs, faqs = counts(Document, Document.assistant_id), counts(FAQ, FAQ.assistant_id)
    scen, tools = counts(Scenario, Scenario.assistant_id), counts(CustomTool, CustomTool.assistant_id)
    convs = counts(Conversation, Conversation.captain_assistant_id)
    a_names = {a.id: a.name for a in assistants}

    inboxes = db.query(Inbox).filter_by(company_uuid=company_uuid).order_by(Inbox.id).all()
    voice = db.query(VoiceChannel).filter_by(company_uuid=company_uuid).order_by(VoiceChannel.id).all()
    company_tools = db.query(CustomTool).filter_by(company_uuid=company_uuid).order_by(CustomTool.id).all()

    return {
        "summary": summary,
        "settings": settings_out,
        "assistants": [{
            "id": str(a.id), "uuid": a.uuid, "name": a.name, "description": a.description,
            "model": (a.config or {}).get("model") or settings_out["default_model_name"],
            "admin_suspended": bool(a.admin_suspended),
            "documents": docs.get(a.id, 0), "faqs": faqs.get(a.id, 0), "scenarios": scen.get(a.id, 0),
            "tools": tools.get(a.id, 0), "conversations": convs.get(a.id, 0),
            "created_at": _iso(a.created_at), "updated_at": _iso(a.updated_at),
        } for a in assistants],
        "inboxes": [{**i.to_summary_dict(a_names.get(i.captain_assistant_id)), "created_at": _iso(i.created_at)} for i in inboxes],
        "voice_channels": [{
            "id": str(v.id), "phone_number": v.phone_number, "label": v.label, "enabled": bool(v.enabled),
            "assistant_id": str(v.captain_assistant_id), "assistant_name": a_names.get(v.captain_assistant_id),
            "transfer_number": v.transfer_number,
        } for v in voice],
        "tools": [{
            "id": str(t.id), "slug": t.slug, "title": t.title, "kind": t.kind, "enabled": bool(getattr(t, "enabled", True)),
            "assistant_id": str(t.assistant_id) if t.assistant_id else None, "http_method": t.http_method,
            "endpoint_url": t.endpoint_url,
        } for t in company_tools],
    }


@router.patch("/companies/{company_uuid}")
async def update_company(company_uuid: str, request: Request, db: Session = Depends(get_db),
                         admin: AdminUser = Depends(can_edit)):
    body = await request.json()
    row = _engine_row(db, company_uuid)
    changed = {}
    if "admin_label" in body:
        row.admin_label = (str(body["admin_label"] or "").strip() or None)
        changed["admin_label"] = row.admin_label
    if "admin_notes" in body:
        row.admin_notes = (str(body["admin_notes"] or "").strip() or None)
        changed["admin_notes"] = True
    if "is_enabled" in body:
        row.is_enabled = bool(body["is_enabled"])
        changed["is_enabled"] = row.is_enabled
    if "default_model_name" in body:
        model = str(body["default_model_name"])
        if model not in AVAILABLE_MODELS:
            raise HTTPException(status_code=400, detail="Unknown model.")
        row.default_model_name = model
        changed["default_model_name"] = model
    if "default_temperature" in body:
        temp = float(body["default_temperature"])
        if not 0 <= temp <= 2:
            raise HTTPException(status_code=400, detail="Temperature must be between 0 and 2.")
        row.default_temperature = temp
        changed["default_temperature"] = temp
    _audit(db, request, admin, "company.update", "company", company_uuid, company_uuid, changed)
    db.commit()
    return {"ok": True}


@router.post("/companies/{company_uuid}/suspend")
async def suspend_company(company_uuid: str, request: Request, db: Session = Depends(get_db),
                          admin: AdminUser = Depends(can_edit)):
    body = await request.json()
    reason = str(body.get("reason") or "").strip()
    if not reason:
        raise HTTPException(status_code=400, detail="A reason is required.")
    row = _engine_row(db, company_uuid)
    row.admin_suspended = True
    row.admin_suspended_reason = reason
    row.admin_suspended_at = datetime.now(timezone.utc)
    _audit(db, request, admin, "company.suspend", "company", company_uuid, company_uuid, {"reason": reason})
    db.commit()
    return {"ok": True}


@router.post("/companies/{company_uuid}/unsuspend")
def unsuspend_company(company_uuid: str, request: Request, db: Session = Depends(get_db),
                      admin: AdminUser = Depends(can_edit)):
    row = _engine_row(db, company_uuid)
    row.admin_suspended = False
    row.admin_suspended_reason = None
    row.admin_suspended_at = None
    _audit(db, request, admin, "company.unsuspend", "company", company_uuid, company_uuid)
    db.commit()
    return {"ok": True}


@router.get("/companies/{company_uuid}/documents")
def company_documents(company_uuid: str, request: Request, db: Session = Depends(get_db), _=Depends(current_admin)):
    page, size = _page(request)
    q = db.query(Document).filter_by(company_uuid=company_uuid)
    if request.query_params.get("assistant_id"):
        q = q.filter(Document.assistant_id == int(request.query_params["assistant_id"]))
    rows, meta = _paged(q.order_by(Document.id.desc()), page, size)
    return {"data": [{
        "id": str(d.id), "name": d.name, "external_link": d.external_link, "assistant_id": str(d.assistant_id),
        "status": DOC_STATUS.get(d.status, "pending"), "content_chars": len(d.content or ""),
        "last_synced_at": _iso(d.last_synced_at), "created_at": _iso(d.created_at),
    } for d in rows], "meta": meta}


@router.get("/companies/{company_uuid}/faqs")
def company_faqs(company_uuid: str, request: Request, db: Session = Depends(get_db), _=Depends(current_admin)):
    page, size = _page(request)
    q = db.query(FAQ).filter_by(company_uuid=company_uuid)
    if request.query_params.get("assistant_id"):
        q = q.filter(FAQ.assistant_id == int(request.query_params["assistant_id"]))
    rows, meta = _paged(q.order_by(FAQ.id.desc()), page, size)
    return {"data": [{
        "id": str(f.id), "question": f.question, "answer": f.answer, "assistant_id": str(f.assistant_id),
        "status": f.status, "created_at": _iso(f.created_at),
    } for f in rows], "meta": meta}


# ---------- assistants, inboxes, voice channels ----------

@router.get("/assistants/{assistant_id}")
def assistant_detail(assistant_id: int, db: Session = Depends(get_db), _=Depends(current_admin)):
    a = db.query(Assistant).filter_by(id=assistant_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Assistant not found.")
    scenarios = db.query(Scenario).filter_by(assistant_id=a.id).order_by(Scenario.id).all()
    return {
        "id": str(a.id), "uuid": a.uuid, "company_uuid": a.company_uuid, "name": a.name,
        "description": a.description, "config": a.config or {}, "guardrails": a.guardrails or [],
        "response_guidelines": a.response_guidelines or [], "admin_suspended": bool(a.admin_suspended),
        "label": _labels(db, [a.company_uuid]).get(a.company_uuid),
        "scenarios": [{"id": str(s.id), "title": s.title, "description": s.description,
                       "instruction": s.instruction, "enabled": bool(s.enabled)} for s in scenarios],
        "created_at": _iso(a.created_at), "updated_at": _iso(a.updated_at),
    }


@router.patch("/assistants/{assistant_id}")
async def update_assistant(assistant_id: int, request: Request, db: Session = Depends(get_db),
                           admin: AdminUser = Depends(can_edit)):
    a = db.query(Assistant).filter_by(id=assistant_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Assistant not found.")
    body = await request.json()
    if "admin_suspended" in body:
        a.admin_suspended = bool(body["admin_suspended"])
        _audit(db, request, admin, "assistant.suspend" if a.admin_suspended else "assistant.unsuspend",
               "assistant", a.id, a.company_uuid, {"name": a.name})
    db.commit()
    return {"ok": True, "admin_suspended": bool(a.admin_suspended)}


@router.patch("/inboxes/{inbox_id}")
async def update_inbox(inbox_id: int, request: Request, db: Session = Depends(get_db),
                       admin: AdminUser = Depends(can_edit)):
    i = db.query(Inbox).filter_by(id=inbox_id).first()
    if not i:
        raise HTTPException(status_code=404, detail="Inbox not found.")
    body = await request.json()
    if "enabled" in body:
        i.enabled = bool(body["enabled"])
        _audit(db, request, admin, "inbox.enable" if i.enabled else "inbox.disable", "inbox", i.id,
               i.company_uuid, {"name": i.name})
    db.commit()
    return {"ok": True, "enabled": bool(i.enabled)}


@router.patch("/voice-channels/{channel_id}")
async def update_voice_channel(channel_id: int, request: Request, db: Session = Depends(get_db),
                               admin: AdminUser = Depends(can_edit)):
    v = db.query(VoiceChannel).filter_by(id=channel_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Voice channel not found.")
    body = await request.json()
    if "enabled" in body:
        v.enabled = bool(body["enabled"])
        _audit(db, request, admin, "voice_channel.enable" if v.enabled else "voice_channel.disable",
               "voice_channel", v.id, v.company_uuid, {"phone_number": v.phone_number})
    db.commit()
    return {"ok": True, "enabled": bool(v.enabled)}


# ---------- conversations ----------

@router.get("/conversations")
def list_conversations(request: Request, db: Session = Depends(get_db), _=Depends(current_admin)):
    p = request.query_params
    q = db.query(Conversation)
    if p.get("company_uuid"):
        q = q.filter(Conversation.company_uuid == p["company_uuid"])
    if p.get("inbox_id"):
        q = q.filter(Conversation.inbox_id == int(p["inbox_id"]))
    if p.get("assistant_id"):
        q = q.filter(Conversation.captain_assistant_id == int(p["assistant_id"]))
    if p.get("status") in ("open", "resolved"):
        q = q.filter(Conversation.status == p["status"])
    if p.get("owner") in ("ai", "human"):
        q = q.filter(Conversation.owner == p["owner"])
    if p.get("search"):
        like = f"%{p['search'].strip()}%"
        q = q.filter(or_(Conversation.visitor_name.ilike(like), Conversation.visitor_email.ilike(like),
                         Conversation.last_message_snippet.ilike(like), Conversation.page_url.ilike(like)))
    if p.get("from"):
        q = q.filter(Conversation.created_at >= p["from"])
    if p.get("to"):
        q = q.filter(Conversation.created_at < p["to"])
    page, size = _page(request)
    rows, meta = _paged(q.order_by(Conversation.last_message_at.desc().nullslast(), Conversation.id.desc()), page, size)

    ids = [c.id for c in rows]
    msg_counts = dict(db.query(Message.conversation_id, func.count(Message.id))
                      .filter(Message.conversation_id.in_(ids)).group_by(Message.conversation_id).all()) if ids else {}
    inbox_names = dict(db.query(Inbox.id, Inbox.name).filter(Inbox.id.in_({c.inbox_id for c in rows if c.inbox_id})).all())
    a_names = dict(db.query(Assistant.id, Assistant.name)
                   .filter(Assistant.id.in_({c.captain_assistant_id for c in rows if c.captain_assistant_id})).all())
    labels = _labels(db, [c.company_uuid for c in rows])
    return {"data": [{
        **c.to_summary_dict(), "company_uuid": c.company_uuid, "company_label": labels.get(c.company_uuid),
        "inbox_id": str(c.inbox_id) if c.inbox_id else None, "inbox_name": inbox_names.get(c.inbox_id),
        "assistant_id": str(c.captain_assistant_id) if c.captain_assistant_id else None,
        "assistant_name": a_names.get(c.captain_assistant_id), "message_count": msg_counts.get(c.id, 0),
    } for c in rows], "meta": meta}


@router.get("/conversations/{conversation_id}")
def conversation_detail(conversation_id: int, db: Session = Depends(get_db), _=Depends(current_admin)):
    c = db.query(Conversation).filter_by(id=conversation_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    messages = db.query(Message).filter_by(conversation_id=c.id).order_by(Message.created_at, Message.id).all()
    contact = db.query(Contact).filter_by(id=c.contact_id).first() if c.contact_id else None
    inbox = db.query(Inbox).filter_by(id=c.inbox_id).first() if c.inbox_id else None
    assistant = db.query(Assistant).filter_by(id=c.captain_assistant_id).first() if c.captain_assistant_id else None
    return {
        "conversation": {**c.to_summary_dict(), "company_uuid": c.company_uuid,
                         "company_label": _labels(db, [c.company_uuid]).get(c.company_uuid),
                         "inbox_name": inbox.name if inbox else None,
                         "assistant_id": str(assistant.id) if assistant else None,
                         "assistant_name": assistant.name if assistant else None},
        "contact": contact.to_dict() if contact else None,
        "messages": [m.to_dict() for m in messages],
    }


# ---------- voice calls ----------

def _call_dict(v: VoiceCallLog, labels: dict, a_names: dict, with_transcript=False) -> dict:
    out = {
        "id": str(v.id), "company_uuid": v.company_uuid, "company_label": labels.get(v.company_uuid),
        "assistant_id": str(v.captain_assistant_id) if v.captain_assistant_id else None,
        "assistant_name": a_names.get(v.captain_assistant_id), "call_sid": v.call_sid,
        "from_number": v.from_number, "to_number": v.to_number, "duration_seconds": v.duration_seconds or 0,
        "outcome": v.outcome, "summary": v.summary, "has_recording": bool(v.recording_url),
        "started_at": _iso(v.started_at), "ended_at": _iso(v.ended_at),
    }
    if with_transcript:
        out["transcript"] = v.transcript or []
        out["recording_url"] = v.recording_url
    return out


@router.get("/voice-calls")
def list_voice_calls(request: Request, db: Session = Depends(get_db), _=Depends(current_admin)):
    p = request.query_params
    q = db.query(VoiceCallLog)
    if p.get("company_uuid"):
        q = q.filter(VoiceCallLog.company_uuid == p["company_uuid"])
    if p.get("assistant_id"):
        q = q.filter(VoiceCallLog.captain_assistant_id == int(p["assistant_id"]))
    if p.get("outcome"):
        q = q.filter(VoiceCallLog.outcome == p["outcome"])
    if p.get("search"):
        like = f"%{p['search'].strip()}%"
        q = q.filter(or_(VoiceCallLog.from_number.ilike(like), VoiceCallLog.to_number.ilike(like),
                         VoiceCallLog.summary.ilike(like), VoiceCallLog.call_sid.ilike(like)))
    if p.get("from"):
        q = q.filter(VoiceCallLog.started_at >= p["from"])
    if p.get("to"):
        q = q.filter(VoiceCallLog.started_at < p["to"])
    page, size = _page(request)
    rows, meta = _paged(q.order_by(VoiceCallLog.started_at.desc(), VoiceCallLog.id.desc()), page, size)
    labels = _labels(db, [v.company_uuid for v in rows])
    a_names = dict(db.query(Assistant.id, Assistant.name)
                   .filter(Assistant.id.in_({v.captain_assistant_id for v in rows if v.captain_assistant_id})).all())
    outcomes = [o for (o,) in db.query(VoiceCallLog.outcome).distinct().all() if o]
    return {"data": [_call_dict(v, labels, a_names) for v in rows], "meta": {**meta, "outcomes": outcomes}}


@router.get("/voice-calls/{call_id}")
def voice_call_detail(call_id: int, db: Session = Depends(get_db), _=Depends(current_admin)):
    v = db.query(VoiceCallLog).filter_by(id=call_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Call not found.")
    a_names = dict(db.query(Assistant.id, Assistant.name).filter(Assistant.id == v.captain_assistant_id).all()) \
        if v.captain_assistant_id else {}
    return _call_dict(v, _labels(db, [v.company_uuid]), a_names, with_transcript=True)


# ---------- admin users & audit ----------

@router.get("/users")
def list_admins(db: Session = Depends(get_db), _=Depends(owner_only)):
    return {"data": [u.to_dict() for u in db.query(AdminUser).order_by(AdminUser.id).all()]}


@router.post("/users")
async def create_admin(request: Request, db: Session = Depends(get_db), admin: AdminUser = Depends(owner_only)):
    body = await request.json()
    email = str(body.get("email") or "").strip().lower()
    role = str(body.get("role") or "admin")
    password = str(body.get("password") or "")
    if "@" not in email:
        raise HTTPException(status_code=400, detail="A valid email is required.")
    if role not in ADMIN_ROLES:
        raise HTTPException(status_code=400, detail="Unknown role.")
    if len(password) < 10:
        raise HTTPException(status_code=400, detail="Password must be at least 10 characters.")
    if db.query(AdminUser).filter(func.lower(AdminUser.email) == email).first():
        raise HTTPException(status_code=409, detail="That email already has an account.")
    user = AdminUser(email=email, name=(str(body.get("name") or "").strip() or None), role=role,
                     password_hash=hash_password(password), is_active=True)
    db.add(user)
    db.flush()
    _audit(db, request, admin, "admin_user.create", "admin_user", user.uuid, None, {"email": email, "role": role})
    db.commit()
    return {"data": user.to_dict()}


@router.patch("/users/{user_uuid}")
async def update_admin(user_uuid: str, request: Request, db: Session = Depends(get_db),
                       admin: AdminUser = Depends(owner_only)):
    user = db.query(AdminUser).filter_by(uuid=user_uuid).first()
    if not user:
        raise HTTPException(status_code=404, detail="Admin not found.")
    body = await request.json()
    changed = {}
    if "name" in body:
        user.name = str(body["name"] or "").strip() or None
        changed["name"] = user.name
    if "role" in body:
        if body["role"] not in ADMIN_ROLES:
            raise HTTPException(status_code=400, detail="Unknown role.")
        if user.uuid == admin.uuid and body["role"] != "owner":
            raise HTTPException(status_code=400, detail="You cannot remove your own owner role.")
        user.role = body["role"]
        changed["role"] = user.role
    if "is_active" in body:
        if user.uuid == admin.uuid and not body["is_active"]:
            raise HTTPException(status_code=400, detail="You cannot deactivate yourself.")
        user.is_active = bool(body["is_active"])
        user.token_version = (user.token_version or 0) + 1
        changed["is_active"] = user.is_active
    if body.get("password"):
        if len(str(body["password"])) < 10:
            raise HTTPException(status_code=400, detail="Password must be at least 10 characters.")
        user.password_hash = hash_password(str(body["password"]))
        user.token_version = (user.token_version or 0) + 1
        changed["password"] = "reset"
    _audit(db, request, admin, "admin_user.update", "admin_user", user.uuid, None, {"email": user.email, **changed})
    db.commit()
    return {"data": user.to_dict()}


@router.get("/audit")
def audit_log(request: Request, db: Session = Depends(get_db), _=Depends(current_admin)):
    q = db.query(AdminAudit)
    if request.query_params.get("company_uuid"):
        q = q.filter(AdminAudit.company_uuid == request.query_params["company_uuid"])
    page, size = _page(request, 50)
    rows, meta = _paged(q.order_by(AdminAudit.id.desc()), page, size)
    labels = _labels(db, [r.company_uuid for r in rows])
    return {"data": [{**r.to_dict(), "company_label": labels.get(r.company_uuid)} for r in rows], "meta": meta}

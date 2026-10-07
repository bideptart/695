import csv
import io
from datetime import datetime
from fastapi import APIRouter, Depends, Request, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from typing import Optional
from app.config.database import get_db
from app.middlewares.auth import get_current_user, get_company_uuid
from app.models.template_submission import TemplateSubmission
from app.models.custom_tool import CustomTool
from app.models.contact import Contact
from app.models.conversation import Conversation
from app.routers.widget_public import _looks_generated
from app.utils.pagination import paginate

router = APIRouter(tags=["template_submissions"])
PER_PAGE = 25


def _base_query(db, company_uuid, kind=None, from_date=None, to_date=None):
    q = db.query(TemplateSubmission).filter_by(company_uuid=company_uuid)
    if kind:
        q = q.filter(TemplateSubmission.tool_kind == kind)
    if from_date and to_date:
        try:
            f = datetime.strptime(from_date, "%Y-%m-%d")
            t = datetime.strptime(to_date, "%Y-%m-%d").replace(hour=23, minute=59, second=59)
            q = q.filter(TemplateSubmission.created_at.between(f, t))
        except ValueError:
            pass
    return q.order_by(TemplateSubmission.created_at.desc())


@router.get("/template_submissions")
async def list_submissions(
    request: Request,
    page: int = 1,
    kind: Optional[str] = Query(None),
    from_date: Optional[str] = Query(None),
    to_date: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    q = _base_query(db, company_uuid, kind, from_date, to_date)
    items, meta = paginate(q, page, PER_PAGE)
    return {
        "payload": [_serialize(s, db) for s in items],
        "meta": meta,
    }


@router.get("/template_submissions/export")
async def export_submissions(
    request: Request,
    kind: Optional[str] = Query(None),
    from_date: Optional[str] = Query(None),
    to_date: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    items = _base_query(db, company_uuid, kind, from_date, to_date).all()
    csv_data = _generate_csv(items, db)
    filename = f"captain-submissions-{datetime.utcnow().date().isoformat()}.csv"
    return StreamingResponse(
        iter([csv_data]),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


def _tool_kind_title(s: TemplateSubmission, db: Session) -> tuple:
    """tool_kind/tool_title are snapshotted on the row at submission time (so a
    later rename/delete of the tool never changes what the answers meant) — a
    row saved before that column existed falls back to a live join."""
    if s.tool_kind or s.tool_title:
        return s.tool_kind, s.tool_title
    ct = db.query(CustomTool).filter_by(id=s.custom_tool_id).first() if s.custom_tool_id else None
    return (ct.kind if ct else None), (ct.title if ct else None)


def _contact_payload(s: TemplateSubmission, db: Session) -> Optional[dict]:
    if s.contact_id:
        contact = db.query(Contact).filter_by(id=s.contact_id).first()
        if contact:
            return {"id": contact.id, "name": contact.name, "email": contact.email}

    # Most widget visitors never go through identity-token validation, so
    # there's no linked Contact row — Chatwoot always has one (every
    # conversation belongs_to a contact there). Fall back to what we do have:
    # the conversation's own visitor identity, then the submission's own
    # answers — a lead/form always asks for name/email, so this is usually
    # the exact same value a real Contact row would have held anyway.
    name = email = None
    if s.conversation_id:
        convo = db.query(Conversation).filter_by(id=s.conversation_id).first()
        if convo:
            name = None if not convo.visitor_name or _looks_generated(convo.visitor_name) else convo.visitor_name
            email = convo.visitor_email
    data = s.submitted_data or {}
    name = name or data.get("name")
    email = email or data.get("email")
    if not name and not email:
        return None
    return {"id": None, "name": name, "email": email}


def _serialize(s: TemplateSubmission, db: Session) -> dict:
    kind, title = _tool_kind_title(s, db)
    return {
        "id": s.id,
        "kind": kind,
        "tool_name": title,
        "contact": _contact_payload(s, db),
        "submitted_data": s.submitted_data,
        "created_at": int(s.created_at.timestamp()) if s.created_at else None,
    }


# Spreadsheet apps render an embedded newline as a new visual line within the
# same cell, so a long unbroken answer is soft-wrapped instead of spilling
# off-screen as one line (mirrors Chatwoot's controller#wrap_for_csv).
_CSV_WRAP_WIDTH = 80


def _wrap_for_csv(value) -> str:
    text = "" if value is None else str(value)
    lines = text.split("\n")
    wrapped = []
    for line in lines:
        if len(line) <= _CSV_WRAP_WIDTH:
            wrapped.append(line)
            continue
        words, current = line.split(" "), ""
        for word in words:
            if current and len(current) + 1 + len(word) > _CSV_WRAP_WIDTH:
                wrapped.append(current)
                current = word
            else:
                current = f"{current} {word}".strip()
        if current:
            wrapped.append(current)
    return "\n".join(wrapped)


def _generate_csv(items: list, db: Session) -> str:
    # One column per submitted field (rather than a single JSON blob) so long
    # answers are fully readable in the exported file.
    field_keys = []
    seen = set()
    for s in items:
        for k in (s.submitted_data or {}).keys():
            if k not in seen:
                field_keys.append(k)
                seen.add(k)
    field_keys.sort()

    output = io.StringIO()
    writer = csv.writer(output)
    headers = (
        ["ID", "Type", "Tool", "Contact Name", "Contact Email"]
        + [k.replace("_", " ").title() for k in field_keys]
        + ["Created At"]
    )
    writer.writerow(headers)

    for s in items:
        kind, title = _tool_kind_title(s, db)
        contact = _contact_payload(s, db)
        data = s.submitted_data or {}
        row = [
            s.id,
            kind or "",
            title or "",
            (contact or {}).get("name") or "",
            (contact or {}).get("email") or "",
            *[_wrap_for_csv(data.get(k, "")) for k in field_keys],
            s.created_at.isoformat() if s.created_at else "",
        ]
        writer.writerow(row)

    return output.getvalue()

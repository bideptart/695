from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from app.config.database import get_db
from app.middlewares.auth import get_current_user, get_company_uuid
from app.models.assistant import Assistant
from app.models.inbox import Inbox

router = APIRouter(tags=["inboxes"])


def _get_assistant(db, company_uuid, assistant_id):
    a = db.query(Assistant).filter_by(id=assistant_id, company_uuid=company_uuid).first()
    if not a:
        raise HTTPException(404, "Assistant not found")
    return a


@router.get("/assistants/{assistant_id}/inboxes")
async def list_inboxes(
    assistant_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    _get_assistant(db, company_uuid, assistant_id)
    inboxes = db.query(Inbox).filter_by(captain_assistant_id=assistant_id, company_uuid=company_uuid).all()
    return {"data": [{"id": i.id, "inbox_id": i.inbox_id, "assistant_id": i.captain_assistant_id} for i in inboxes]}


@router.post("/assistants/{assistant_id}/inboxes", status_code=201)
async def link_inbox(
    assistant_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    _get_assistant(db, company_uuid, assistant_id)
    body = await request.json()
    inbox_id = body.get("inbox_id") or body.get("inbox", {}).get("inbox_id")
    if not inbox_id:
        raise HTTPException(400, "inbox_id required")

    existing = db.query(Inbox).filter_by(captain_assistant_id=assistant_id, inbox_id=inbox_id).first()
    if existing:
        return {"id": existing.id, "inbox_id": existing.inbox_id, "assistant_id": existing.captain_assistant_id}

    inbox = Inbox(company_uuid=company_uuid, captain_assistant_id=assistant_id, inbox_id=inbox_id)
    db.add(inbox)
    db.commit()
    db.refresh(inbox)
    return {"id": inbox.id, "inbox_id": inbox.inbox_id, "assistant_id": inbox.captain_assistant_id}


@router.delete("/assistants/{assistant_id}/inboxes", status_code=204)
async def unlink_inbox(
    assistant_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    _get_assistant(db, company_uuid, assistant_id)
    body = await request.json()
    inbox_id = body.get("inbox_id")
    if not inbox_id:
        raise HTTPException(400, "inbox_id required")
    inbox = db.query(Inbox).filter_by(captain_assistant_id=assistant_id, inbox_id=inbox_id).first()
    if inbox:
        db.delete(inbox)
        db.commit()

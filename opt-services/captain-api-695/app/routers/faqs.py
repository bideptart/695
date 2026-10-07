from fastapi import APIRouter, Depends, HTTPException, Request, Query
from sqlalchemy.orm import Session
from typing import Optional
from app.config.database import get_db
from app.middlewares.auth import get_current_user, get_company_uuid
from app.models.faq import FAQ
from app.schemas.faq import FAQCreate, FAQUpdate, FAQOut
from app.utils.ownership import assert_assistant_in_company
from app.utils.pagination import paginate

router = APIRouter(tags=["faqs"])
PER_PAGE = 25
STATUS_MAP = {"draft": 0, "pending": 0, "approved": 1}


def _get_faq(db, company_uuid, faq_id):
    f = db.query(FAQ).filter_by(id=faq_id, company_uuid=company_uuid).first()
    if not f:
        raise HTTPException(404, "FAQ not found")
    return f


@router.get("/faqs")
async def list_faqs(
    request: Request,
    page: int = 1,
    assistant_id: Optional[int] = Query(None),
    document_id: Optional[int] = Query(None),
    status: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    q = db.query(FAQ).filter_by(company_uuid=company_uuid)
    if assistant_id:
        q = q.filter(FAQ.assistant_id == assistant_id)
    if document_id:
        q = q.filter(FAQ.documentable_id == document_id, FAQ.documentable_type == "Document")
    if status and status in STATUS_MAP:
        q = q.filter(FAQ.status == STATUS_MAP[status])
    if search:
        like = f"%{search}%"
        q = q.filter((FAQ.question.ilike(like)) | (FAQ.answer.ilike(like)))
    q = q.order_by(FAQ.created_at.desc())
    items, meta = paginate(q, page, PER_PAGE)
    return {"data": [FAQOut.model_validate(f) for f in items], "meta": meta}


@router.post("/faqs", status_code=201)
async def create_faq(
    body: FAQCreate,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    assert_assistant_in_company(db, body.assistant_id, company_uuid)
    status_val = STATUS_MAP.get(body.status, 1)
    from app.services.llm.embedding_service import generate_embedding
    faq = FAQ(
        company_uuid=company_uuid,
        assistant_id=body.assistant_id,
        question=body.question,
        answer=body.answer,
        embedding=generate_embedding(f"{body.question}\n{body.answer}"),
        status=status_val,
    )
    db.add(faq)
    db.commit()
    db.refresh(faq)
    return FAQOut.model_validate(faq)


@router.get("/faqs/{faq_id}")
async def get_faq(
    faq_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    return FAQOut.model_validate(_get_faq(db, company_uuid, faq_id))


@router.put("/faqs/{faq_id}")
async def update_faq(
    faq_id: int,
    body: FAQUpdate,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    faq = _get_faq(db, company_uuid, faq_id)
    changed = False
    if body.question is not None:
        faq.question = body.question
        changed = True
    if body.answer is not None:
        faq.answer = body.answer
        changed = True
    if body.status is not None and body.status in STATUS_MAP:
        faq.status = STATUS_MAP[body.status]
    if changed:
        faq.edited = True
        # Re-embed on the row when the text changed (Chatwoot re-embeds on update
        # too), so search stays consistent with the edited question/answer.
        from app.services.llm.embedding_service import generate_embedding
        faq.embedding = generate_embedding(f"{faq.question}\n{faq.answer}")
    db.commit()
    db.refresh(faq)
    return FAQOut.model_validate(faq)


@router.delete("/faqs/{faq_id}", status_code=204)
async def delete_faq(
    faq_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    faq = _get_faq(db, company_uuid, faq_id)
    db.delete(faq)
    db.commit()


@router.post("/faqs/bulk_actions")
async def bulk_actions(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    body = await request.json()
    action = body.get("action")
    ids = body.get("ids", [])
    if not ids:
        raise HTTPException(400, "ids required")

    faqs = db.query(FAQ).filter(FAQ.id.in_(ids), FAQ.company_uuid == company_uuid).all()

    if action == "approve":
        for faq in faqs:
            faq.status = 1
        db.commit()
        return {"updated": len(faqs)}
    elif action == "delete":
        for faq in faqs:
            db.delete(faq)
        db.commit()
        return {"deleted": len(faqs)}
    else:
        raise HTTPException(400, "action must be approve or delete")

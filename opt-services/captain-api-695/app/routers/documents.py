import uuid as uuid_lib
from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile, File, Form
from sqlalchemy.orm import Session
from typing import Optional
from app.config.database import get_db
from app.middlewares.auth import get_current_user, get_company_uuid
from app.models.assistant import Assistant
from app.models.document import Document
from app.models.faq import FAQ
from app.schemas.document import DocumentOut
from app.utils.pagination import paginate

router = APIRouter(tags=["documents"])
PER_PAGE = 25


def _get_assistant(db, company_uuid, assistant_id):
    a = db.query(Assistant).filter_by(id=assistant_id, company_uuid=company_uuid).first()
    if not a:
        raise HTTPException(404, "Assistant not found")
    return a


@router.get("/assistants/{assistant_id}/documents")
async def list_documents(
    assistant_id: int,
    page: int = 1,
    request: Request = None,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    _get_assistant(db, company_uuid, assistant_id)
    q = (
        db.query(Document)
        .filter_by(assistant_id=assistant_id, company_uuid=company_uuid)
        .order_by(Document.created_at.desc())
    )
    items, meta = paginate(q, page, PER_PAGE)
    return {"data": [DocumentOut.model_validate(d) for d in items], "meta": meta}


@router.post("/assistants/{assistant_id}/documents", status_code=201)
async def create_document(
    assistant_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
    external_link: Optional[str] = Form(None),
    name: Optional[str] = Form(None),
    pdf_file: Optional[UploadFile] = File(None),
):
    company_uuid = get_company_uuid(request)
    _get_assistant(db, company_uuid, assistant_id)
    is_pdf = pdf_file is not None
    if not external_link and not is_pdf:
        raise HTTPException(400, "external_link or pdf_file required")
    link = external_link or f"PDF:{name or pdf_file.filename}_{uuid_lib.uuid4().hex[:8]}"
    doc = Document(
        company_uuid=company_uuid,
        assistant_id=assistant_id,
        name=name or (pdf_file.filename if is_pdf else external_link),
        external_link=link,
        status=0,
        metadata_={"is_pdf": is_pdf},
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    if is_pdf:
        pdf_bytes = await pdf_file.read()
        from app.workers.pdf_worker import process_pdf
        process_pdf.delay(doc.id, pdf_bytes=list(pdf_bytes))
    else:
        from app.workers.crawl_worker import crawl_document
        crawl_document.delay(doc.id)
    return DocumentOut.model_validate(doc)


@router.get("/assistants/{assistant_id}/documents/{document_id}")
async def get_document(
    assistant_id: int,
    document_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    _get_assistant(db, company_uuid, assistant_id)
    doc = db.query(Document).filter_by(id=document_id, assistant_id=assistant_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    return DocumentOut.model_validate(doc)


@router.delete("/assistants/{assistant_id}/documents/{document_id}", status_code=204)
async def delete_document(
    assistant_id: int,
    document_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    _get_assistant(db, company_uuid, assistant_id)
    doc = db.query(Document).filter_by(id=document_id, assistant_id=assistant_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    db.query(FAQ).filter_by(documentable_id=doc.id, documentable_type="Document").delete()
    db.delete(doc)
    db.commit()

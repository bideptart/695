"""
Compatibility router — maps the flat URL patterns the frontend pages use
to the backend's internal logic, without changing any existing routes.
"""
from datetime import datetime, timezone
from fastapi import (
    APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query,
    Request, UploadFile, WebSocket, WebSocketDisconnect,
)
from fastapi.responses import JSONResponse
from sqlalchemy import func
from starlette.concurrency import run_in_threadpool
from sqlalchemy.orm import Session
from typing import Optional
import asyncio
import base64
import binascii
import json
import logging
import uuid as uuid_lib
from html import escape as html_escape

from app.config.database import get_db
from app.middlewares.auth import get_current_user, get_company_uuid
from app.services.identity_service import identity_for_token
from app.models.assistant import Assistant
from app.models.custom_tool import CustomTool, KINDS
from app.models.document import Document
from app.models.faq import FAQ
from app.models.inbox import Inbox, new_widget_secret
from app.models.conversation import Conversation
from app.models.message import Message
from app.schemas.custom_tool import CustomToolOut
from app.schemas.document import DocumentOut
from app.schemas.faq import FAQOut
from app.services import notification_service
from app.services import console_events
from app.services import conversation_reads
from app.services import live_channels
from app.services.handoff_notify import notify_assigned_agent
from app.utils.ownership import assert_assistant_in_company, visible_to_agent
from app.utils.pagination import paginate
from app.workers.contact_memory_worker import run_after_response as run_contact_memories
from app.workers.conversation_faq_worker import run_after_response as run_conversation_faqs

logger = logging.getLogger(__name__)

router = APIRouter(tags=["compat"])
PER_PAGE = 25
STATUS_MAP = {"pending": 0, "approved": 1}

# ── Custom Tools  (/custom-tools  ↔  /custom_tools) ─────────────────────────

@router.get("/custom-tools")
async def compat_list_tools(
    request: Request,
    assistant_id: Optional[int] = Query(None),
    kind: Optional[str] = Query(None),
    searchKey: Optional[str] = Query(None),
    page: int = 1,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    q = db.query(CustomTool).filter_by(company_uuid=company_uuid).order_by(CustomTool.created_at.desc())
    if assistant_id:
        q = q.filter((CustomTool.assistant_id == assistant_id) | (CustomTool.assistant_id == None))
    else:
        # Composio tools are per-assistant — never show them for a new (unsaved) assistant
        q = q.filter(~CustomTool.slug.like("composio_dynamic_%"))
    if kind:
        q = q.filter(CustomTool.kind == kind)
    if searchKey:
        term = f"%{searchKey.strip()}%"
        q = q.filter((CustomTool.title.ilike(term)) | (CustomTool.slug.ilike(term)))
    items = q.all()
    out = [CustomToolOut.model_validate(t).model_dump(mode="json") for t in items]
    for i, t in zip(items, out):
        t["composio_tool_slug"] = t["slug"].replace("composio_dynamic_", "") if t.get("slug", "").startswith("composio_dynamic_") else None
        t["composio_connection_id"] = None
        # Convert int operation_type (0=write, 1=read) to string for frontend
        t["operation_type"] = "read" if t.get("operation_type") == 1 else "write"
    meta = {"total_count": len(items)}
    return {"data": out, "payload": out, "meta": meta}


@router.post("/custom-tools", status_code=201)
async def compat_create_tool(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    import re as _re
    company_uuid = get_company_uuid(request)
    body = await request.json()

    title = body.get("title", "").strip()
    if not title:
        raise HTTPException(400, "title required")

    assistant_id = body.get("assistant_id")
    assistant_obj = None
    if assistant_id:
        assistant_obj = db.query(Assistant).filter_by(id=int(assistant_id), company_uuid=company_uuid).first()

    # Enforce maximum limit of 25 toolkit slots (Floatchat limit)
    custom_count = db.query(CustomTool).filter_by(company_uuid=company_uuid).filter(~CustomTool.slug.like("composio_dynamic_%")).count()
    from app.services.composio_service import composio_service
    entity_id = assistant_obj.composio_entity_id if assistant_obj else f"assistant_{assistant_id or 'global'}"
    conn_count = 0
    try:
        conns = await composio_service.get_connections(entity_id=entity_id)
        conn_count = len([c for c in conns if c.get("status") == "ACTIVE"])
    except Exception:
        pass
    if (custom_count + conn_count) >= 25:
        raise HTTPException(400, "Maximum limit of 25 toolkit slots reached. Please delete an action before creating a new one.")
    kind = body.get("kind", "http")
    if kind not in KINDS:
        raise HTTPException(400, f"kind must be one of {KINDS}")

    # A widget-family kind (or any config carrying a widget tree) is validated the
    # same way the underscore route does — invalid shapes are a 422, not a silent save.
    from app.routers.custom_tools import _validate_widget_shape
    _validate_widget_shape(kind, body.get("config") or {})

    # Auto-generate slug from title
    slug_base = _re.sub(r"[^a-z0-9]+", "_", title.lower()).strip("_")[:80]
    slug = slug_base
    counter = 1
    while db.query(CustomTool).filter_by(company_uuid=company_uuid, slug=slug).first():
        slug = f"{slug_base}_{counter}"
        counter += 1

    # operation_type: frontend sends 'read'/'write', DB stores 1/0
    op_raw = body.get("operation_type", "write")
    op_int = 1 if op_raw == "read" else 0

    ct = CustomTool(
        company_uuid=company_uuid,
        assistant_id=assistant_obj.id if assistant_obj else None,
        slug=slug,
        title=title,
        description=body.get("description"),
        kind=kind,
        http_method=body.get("http_method", "GET"),
        endpoint_url=body.get("endpoint_url", ""),
        request_template=body.get("request_template"),
        response_template=body.get("response_template"),
        auth_type=body.get("auth_type", "none"),
        auth_config=body.get("auth_config") or {},
        param_schema=body.get("param_schema") or [],
        output_schema=body.get("output_schema") or {},
        config=body.get("config") or {},
        operation_type=op_int,
        customer_facing=bool(body.get("customer_facing", False)),
        enabled=bool(body.get("enabled", True)),
    )
    db.add(ct)
    db.commit()
    db.refresh(ct)

    if assistant_obj:
        from app.routers.custom_tools import _link_to_assistant
        _link_to_assistant(db, assistant_obj, ct.tool_id)

    out = CustomToolOut.model_validate(ct).model_dump(mode="json")
    out["operation_type"] = "read" if ct.operation_type == 1 else "write"
    return out


@router.get("/custom-tools/{tool_id}")
async def compat_get_tool(
    tool_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    ct = db.query(CustomTool).filter_by(id=tool_id, company_uuid=company_uuid).first()
    if not ct:
        raise HTTPException(404, "Tool not found")
    out = CustomToolOut.model_validate(ct).model_dump(mode="json")
    out["composio_tool_slug"] = ct.slug.replace("composio_dynamic_", "") if ct.slug and ct.slug.startswith("composio_dynamic_") else None
    out["composio_connection_id"] = None
    out["operation_type"] = "read" if ct.operation_type == 1 else "write"
    return {"data": out, "payload": out, **out}


@router.delete("/custom-tools/{tool_id}", status_code=204)
async def compat_delete_tool(
    tool_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    ct = db.query(CustomTool).filter_by(id=tool_id, company_uuid=company_uuid).first()
    if not ct:
        raise HTTPException(404, "Tool not found")
    if ct.assistant_id:
        assistant = db.query(Assistant).filter_by(id=ct.assistant_id, company_uuid=company_uuid).first()
        if assistant:
            from app.routers.custom_tools import _unlink_from_assistant
            _unlink_from_assistant(db, assistant, ct.tool_id)
    if ct.slug and ct.slug.startswith("composio_dynamic_"):
        # For composio tools, disabling unlinks from assistant and marks disabled
        # but preserves the tool definition so playground can still use it
        ct.enabled = False
        db.commit()
    else:
        db.delete(ct)
        db.commit()


@router.put("/custom-tools/{tool_id}")
async def compat_update_tool(
    tool_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    ct = db.query(CustomTool).filter_by(id=tool_id, company_uuid=company_uuid).first()
    if not ct:
        raise HTTPException(404, "Tool not found")
    body = await request.json()
    if "config" in body:
        from app.routers.custom_tools import _validate_widget_shape
        _validate_widget_shape(body.get("kind", ct.kind), body["config"])
    if "auth_config" in body:
        from app.models.custom_tool import restore_masked_auth_config
        body["auth_config"] = restore_masked_auth_config(
            body.get("auth_type", ct.auth_type), body["auth_config"], ct.auth_config or {}
        )
    for field in ["title", "description", "kind", "http_method", "endpoint_url", "request_template",
                  "response_template", "auth_type", "auth_config", "param_schema",
                  "output_schema", "config", "customer_facing", "enabled"]:
        if field in body:
            setattr(ct, field, body[field])
    # operation_type: frontend sends 'read'/'write', DB stores 0/1
    if "operation_type" in body:
        val = body["operation_type"]
        ct.operation_type = 1 if val == "read" else 0
    db.commit()
    db.refresh(ct)
    out = CustomToolOut.model_validate(ct).model_dump(mode="json")
    out["operation_type"] = "read" if ct.operation_type == 1 else "write"
    return out


@router.post("/custom-tools/test")
async def compat_test_tool(request: Request, db: Session = Depends(get_db), _=Depends(get_current_user)):
    from app.routers.custom_tools import test_custom_tool
    return await test_custom_tool(request=request, db=db)


# ── Documents  (URL / PDF knowledge sources + FAQ generation) ───────────────
#
# Contract matches the React captain pages (src/pages/admin-settings/captain/
# documents.tsx): JSON in, `{data:{documents:[…]}}` out, and a document shape of
# {type, source_url, status: processing|ready|failed, content_length, …}.
# Semantics mirror Chatwoot's Captain::Document flow — a URL is crawled in the
# background, a PDF is read inline, and both then have their FAQs mined.

# Document.status ints → the three states the dashboard renders.
_DOC_STATUS_UI = {0: "processing", 1: "processing", 2: "ready", 3: "failed"}
MAX_PDF_BYTES = 10 * 1024 * 1024


def _is_pdf(doc: Document) -> bool:
    return bool((doc.metadata_ or {}).get("is_pdf")) or (doc.external_link or "").startswith("pdf://")


def _serialize_document(doc: Document, *, include_content: bool = False) -> dict:
    meta = doc.metadata_ or {}
    pdf = _is_pdf(doc)
    data = {
        "id": doc.id,
        "assistant_id": doc.assistant_id,
        "name": doc.name,
        "type": "pdf" if pdf else "url",
        "source_url": None if pdf else doc.external_link,
        "status": _DOC_STATUS_UI.get(doc.status, "processing"),
        "error_message": meta.get("error"),
        "content_length": len(doc.content or ""),
        "created_at": doc.created_at.isoformat() if doc.created_at else None,
        "updated_at": doc.updated_at.isoformat() if doc.updated_at else None,
    }
    if include_content:
        data["content"] = doc.content or ""
    return data


def _normalize_link(url: str) -> str:
    return (url or "").strip().rstrip("/")


@router.get("/documents")
async def compat_list_documents(
    request: Request,
    assistant_id: Optional[int] = Query(None),
    page: int = 1,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    q = db.query(Document).filter_by(company_uuid=company_uuid)
    if assistant_id:
        q = q.filter(Document.assistant_id == assistant_id)
    q = q.order_by(Document.created_at.desc())
    items, meta = paginate(q, page, PER_PAGE)
    return {"data": [_serialize_document(d) for d in items], "meta": meta}


@router.post("/documents", status_code=201)
async def compat_create_document(
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    body = await request.json()

    assistant_id = body.get("assistant_id")
    if not assistant_id:
        raise HTTPException(400, "assistant_id required")
    assistant = db.query(Assistant).filter_by(id=assistant_id, company_uuid=company_uuid).first()
    if not assistant:
        raise HTTPException(404, "Assistant not found")

    name = (body.get("name") or "").strip() or None
    doc_type = (body.get("type") or "url").lower()
    file_base64 = body.get("file_base64")

    if doc_type == "pdf" or file_base64:
        doc = _create_pdf_document(db, company_uuid, assistant_id, name, file_base64)
    else:
        doc = _create_url_document(db, company_uuid, assistant_id, name, body, background_tasks)

    return {"data": {"documents": [_serialize_document(doc, include_content=True)]}}


def _create_url_document(db, company_uuid, assistant_id, name, body, background_tasks) -> Document:
    source_url = _normalize_link(body.get("source_url"))
    if not source_url:
        raise HTTPException(400, "source_url required")

    existing = (
        db.query(Document)
        .filter_by(company_uuid=company_uuid, assistant_id=assistant_id, external_link=source_url)
        .first()
    )
    # Re-adding a URL re-crawls it: the FAQ builder reconciles against a fresh
    # generation (keeps questions the page still supports, adds new ones, drops
    # gone ones) and leaves human-edited FAQs alone.
    doc = existing or Document(
        company_uuid=company_uuid,
        assistant_id=assistant_id,
        name=name or source_url,
        external_link=source_url,
    )
    doc.name = doc.name or name or source_url
    doc.status = 0  # pending
    doc.metadata_ = {**(doc.metadata_ or {}), "is_pdf": False, "error": None}
    db.add(doc)
    db.commit()
    db.refresh(doc)

    # Crawl + FAQ mining runs after the response is sent so the modal isn't held
    # open for the length of a multi-page fetch. The list shows "processing"
    # until a refresh; matches how Chatwoot's dashboard behaves.
    background_tasks.add_task(_run_crawl, doc.id)
    return doc


def _run_crawl(document_id: int):
    from app.workers.crawl_worker import crawl_document
    try:
        crawl_document.run(document_id)
    except Exception:  # noqa: BLE001 — already logged + persisted as failed inside the task
        pass


def _create_pdf_document(db, company_uuid, assistant_id, name, file_base64) -> Document:
    if not file_base64:
        raise HTTPException(400, "file_base64 required for a PDF document")
    try:
        pdf_bytes = base64.b64decode(file_base64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(400, "file_base64 is not valid base64")

    if not pdf_bytes.startswith(b"%PDF"):
        raise HTTPException(400, "Uploaded file is not a PDF")
    if len(pdf_bytes) > MAX_PDF_BYTES:
        raise HTTPException(400, "PDF exceeds the 10MB limit")

    doc = Document(
        company_uuid=company_uuid,
        assistant_id=assistant_id,
        name=name or f"PDF {uuid_lib.uuid4().hex[:8]}",
        external_link=f"pdf://{uuid_lib.uuid4()}",
        status=1,  # in_progress
        metadata_={"is_pdf": True, "error": None},
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)

    # Read the PDF here (Chatwoot does the same — the dashboard waits on it), then
    # hand off FAQ mining.
    from app.services.documents.pdf_service import extract_text_from_pdf_bytes
    try:
        text = extract_text_from_pdf_bytes(pdf_bytes)
    except Exception as e:  # noqa: BLE001
        text = None
        _mark_failed(db, doc, f"PDF extraction failed: {e}")
        return doc

    if not text:
        _mark_failed(db, doc, "No readable text could be extracted from the PDF.")
        return doc

    doc.content = text
    doc.status = 2  # available
    db.commit()
    db.refresh(doc)

    from app.workers.faq_builder_worker import build_faqs_from_document
    build_faqs_from_document.delay(doc.id)
    return doc


def _mark_failed(db, doc: Document, message: str):
    doc.status = 3
    doc.metadata_ = {**(doc.metadata_ or {}), "error": message}
    db.commit()
    db.refresh(doc)


@router.get("/documents/{document_id}")
async def compat_get_document(
    document_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    doc = db.query(Document).filter_by(id=document_id, company_uuid=company_uuid).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    data = _serialize_document(doc, include_content=True)
    # Lets the Edit Content dialog hide "Generate FAQs" once this document
    # already has some — matches Chatwoot: FAQs are generated once per
    # document and never auto-regenerated, even after a content edit.
    has_faqs = db.query(
        db.query(FAQ).filter_by(documentable_id=doc.id, documentable_type="Document").exists()
    ).scalar()
    data["has_faqs"] = bool(has_faqs)
    return {"data": data}


@router.put("/documents/{document_id}")
async def compat_update_document(
    document_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    doc = db.query(Document).filter_by(id=document_id, company_uuid=company_uuid).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    body = await request.json()
    if "name" in body and body["name"] is not None:
        doc.name = body["name"]
    if "content" in body and body["content"] is not None:
        doc.content = (body["content"] or "")[:200_000]
    db.commit()
    db.refresh(doc)
    return {"data": _serialize_document(doc, include_content=True)}


@router.delete("/documents/{document_id}", status_code=204)
async def compat_delete_document(
    document_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    doc = db.query(Document).filter_by(id=document_id, company_uuid=company_uuid).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    db.query(FAQ).filter_by(documentable_id=doc.id, documentable_type="Document").delete()
    db.delete(doc)
    db.commit()


@router.post("/documents/{document_id}/generate-faqs")
async def compat_generate_faqs(
    document_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """Synchronous FAQ suggestion for the "Edit content → Generate FAQs" panel.
    Returns the mined pairs for the author to review; nothing is persisted here
    (the dashboard saves the selected ones via POST /faqs/bulk)."""
    company_uuid = get_company_uuid(request)
    doc = db.query(Document).filter_by(id=document_id, company_uuid=company_uuid).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    if not (doc.content or "").strip():
        return {"data": {"faqs": []}}

    from app.services.documents.faq_builder_service import extract_faqs_from_content
    faqs = await run_in_threadpool(extract_faqs_from_content, doc.content)
    return {"data": {"faqs": faqs}}


# ── FAQs ────────────────────────────────────────────────────────────────────

@router.post("/faqs/bulk")
async def compat_bulk_faqs(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """Bulk-create reviewed FAQ suggestions from the document editor.
    Body: {assistant_id, document_id?, status: 'draft'|'approved', faqs:[{question,answer}]}.
    (The approve/delete bulk operation lives at /faqs/bulk_actions.)"""
    company_uuid = get_company_uuid(request)
    body = await request.json()

    assistant_id = body.get("assistant_id")
    if not assistant_id:
        raise HTTPException(400, "assistant_id required")
    assert_assistant_in_company(db, assistant_id, company_uuid)
    document_id = body.get("document_id")
    status_val = 1 if body.get("status") == "approved" else 0  # default: draft
    rows = body.get("faqs") or []

    from app.services.llm.embedding_service import generate_embedding
    created = []
    for row in rows:
        question = (row.get("question") or "").strip()
        answer = (row.get("answer") or "").strip()
        if not question or not answer:
            continue
        # Embed inline, on the row, in this transaction — same reasoning as the
        # document FAQ builder: the vector must be present when the FAQ commits so
        # playground search can find it, without depending on a follow-up task
        # reading the row back from a second session.
        faq = FAQ(
            company_uuid=company_uuid,
            assistant_id=assistant_id,
            documentable_id=document_id,
            documentable_type="Document" if document_id else None,
            question=question,
            answer=answer,
            embedding=generate_embedding(f"{question}\n{answer}"),
            status=status_val,
        )
        db.add(faq)
        created.append(faq)
    db.commit()

    return {"data": {"faqs": [FAQOut.model_validate(f) for f in created]}}


# ── Composio  (/composio/...  ↔  composio_service + composio_actions) ────────

@router.get("/composio/toolkit-assistants")
async def compat_toolkit_assistants(
    toolkit_slug: str = Query(...),
    request: Request = None,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """Return IDs of assistants that have tools seeded for this toolkit."""
    company_uuid = get_company_uuid(request)
    prefix = f"composio_dynamic_{toolkit_slug.lower().replace('-', '_')}_%"
    rows = (
        db.query(CustomTool.assistant_id)
        .filter(
            CustomTool.company_uuid == company_uuid,
            CustomTool.slug.like(prefix),
            CustomTool.assistant_id.isnot(None),
        )
        .distinct()
        .all()
    )
    return {"data": [str(r[0]) for r in rows]}


@router.get("/composio/toolkits")
async def compat_list_toolkits(
    search: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    limit: int = Query(24),
    cursor: Optional[str] = Query(None),
    _=Depends(get_current_user),
):
    from app.services.composio_service import composio_service
    try:
        res = await composio_service.list_toolkits(
            search=search or "",
            category=category or "",
            limit=limit,
            cursor=cursor or "",
        )
        return {
            "data": res.get("items", []),
            "next_cursor": res.get("next_cursor"),
            "total_items": res.get("total_items", 0),
            "total_pages": res.get("total_pages", 0),
        }
    except Exception:
        return {"data": [], "next_cursor": None, "total_items": 0, "total_pages": 0}


@router.get("/composio/categories")
async def compat_list_categories(_=Depends(get_current_user)):
    from app.services.composio_service import composio_service
    try:
        res = await composio_service.list_categories()
        return {"data": res}
    except Exception:
        return {"data": []}


@router.get("/composio/toolkits/{toolkit_slug}/tools")
async def compat_toolkit_tools(
    toolkit_slug: str,
    request: Request,
    assistant_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    from app.services.composio_service import composio_service
    company_uuid = get_company_uuid(request)
    raw_tools = await composio_service.get_toolkit_tools(toolkit_slug=toolkit_slug)

    q = (
        db.query(CustomTool)
        .filter_by(company_uuid=company_uuid)
        .filter(CustomTool.slug.like(f"composio_dynamic_{toolkit_slug.lower()}_%"))
    )
    if assistant_id:
        q = q.filter(CustomTool.assistant_id == assistant_id)
    enabled_map = {t.slug: t for t in q.all()}

    read_verbs = {"get", "fetch", "list", "search", "find", "read", "retrieve", "show", "view"}

    items = []
    for t in raw_tools:
        slug = t.get("slug", "")
        full_slug = f"composio_dynamic_{slug.lower()}"
        matched = enabled_map.get(full_slug)
        # Derive operation_type: prefer DB record, fall back to name heuristic
        if matched:
            op = "read" if matched.operation_type == 1 else "write"
        else:
            name = t.get("name", "")
            first_word = name.lower().split("_")[0] if "_" in name else (name.lower().split()[0] if name else "")
            op = "read" if first_word in read_verbs else "write"
        items.append({
            "id": matched.id if matched else None,
            "slug": slug,
            "name": t.get("name"),
            "description": t.get("description"),
            "enabled": bool(matched.enabled) if matched else False,
            "operation_type": op,
            "input_parameters": t.get("params", [])
        })

    return {"data": {"tools": items}}


@router.get("/composio/connections")
async def compat_list_connections(
    request: Request,
    assistant_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    from app.services.composio_service import composio_service
    company_uuid = get_company_uuid(request)
    target_id = assistant_id or 1
    assistant = db.query(Assistant).filter_by(id=target_id, company_uuid=company_uuid).first()
    entity_id = assistant.composio_entity_id if assistant else f"assistant_{target_id}"
    raw_conns = await composio_service.get_connections(entity_id=entity_id)

    _TRANSIENT = {"INITIATED", "INITIALIZING"}
    _RECONNECT = {"EXPIRED", "ERROR"}

    items = []
    for c in raw_conns:
        raw_status = c.get("status", "ACTIVE").upper()
        # Skip transient states — they haven't completed OAuth yet and should
        # not appear as real connections in the UI.
        if raw_status in _TRANSIENT:
            continue
        # Normalize terminal-failure states to a single frontend-friendly value.
        display_status = "RECONNECT_NEEDED" if raw_status in _RECONNECT else raw_status
        app_name = c.get("app_name", "")
        items.append({
            "id": c.get("id"),
            "connected_account_id": c.get("id"),
            "toolkit_slug": app_name,
            "toolkit_name": " ".join(w.capitalize() for w in app_name.replace("_", " ").replace("-", " ").split()) if app_name else "App",
            "status": display_status,
            "raw_status": raw_status,
            "created_at": c.get("created_at"),
            "logo": c.get("logo")
        })
    return {"data": items}


@router.delete("/composio/connections/{connection_id}", status_code=204)
async def compat_delete_connection(
    connection_id: str,
    request: Request,
    app_name: Optional[str] = Query(None),
    assistant_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    from app.services.composio_service import composio_service
    company_uuid = get_company_uuid(request)

    # Delete the main connection from Composio
    try:
        await composio_service.delete_connection(connection_id)
    except Exception:
        pass

    # Clean up any ghost connections for the same app (expired/initializing orphans)
    if app_name and assistant_id:
        target_assistant = db.query(Assistant).filter_by(id=assistant_id, company_uuid=company_uuid).first()
        if target_assistant:
            try:
                ghost_conns = await composio_service.get_connections(entity_id=target_assistant.composio_entity_id)
                for ghost in ghost_conns:
                    ghost_id = ghost.get("id")
                    if ghost_id and ghost_id != connection_id and ghost.get("app_name", "").lower() == app_name.lower():
                        try:
                            await composio_service.delete_connection(ghost_id)
                        except Exception:
                            pass
            except Exception:
                pass

    # Remove seeded CustomTool records for this app — scoped to assistant when provided
    if app_name:
        app_prefix = app_name.lower().replace("-", "_")
        q = db.query(CustomTool).filter(
            CustomTool.company_uuid == company_uuid,
            CustomTool.slug.like(f"composio_dynamic_{app_prefix}_%"),
        )
        if assistant_id:
            q = q.filter(CustomTool.assistant_id == assistant_id)
        q.delete(synchronize_session=False)
    db.commit()


@router.post("/composio/connections/{connection_id}/refresh")
async def compat_refresh_connection(connection_id: str, _=Depends(get_current_user)):
    return {"status": "ok"}


@router.post("/composio/connect")
async def compat_composio_connect(request: Request, db: Session = Depends(get_db), _=Depends(get_current_user)):
    body = await request.json()
    from app.services.composio_service import composio_service
    company_uuid = get_company_uuid(request)
    assistant_id = body.get("assistant_id")
    assistant = db.query(Assistant).filter_by(id=int(assistant_id), company_uuid=company_uuid).first() if assistant_id else None
    entity_id = assistant.composio_entity_id if assistant else f"assistant_{assistant_id or 'global'}"

    # Enforce maximum limit of 25 toolkit slots
    custom_count = db.query(CustomTool).filter_by(company_uuid=company_uuid).filter(~CustomTool.slug.like("composio_dynamic_%")).count()
    conn_count = 0
    try:
        conns = await composio_service.get_connections(entity_id=entity_id)
        conn_count = len([c for c in conns if c.get("status") == "ACTIVE"])
    except Exception:
        pass
    if (custom_count + conn_count) >= 25:
        raise HTTPException(400, "Maximum limit of 25 toolkit slots reached. Please delete an action before connecting an app.")

    result = await composio_service.initiate_connect(
        entity_id=entity_id,
        app_name=body.get("toolkit_slug", ""),
        redirect_url=body.get("redirect_url", ""),
    )
    return {"data": result}


@router.post("/composio/seed")
async def compat_seed_composio_tools(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    from app.workers.composio_seed_worker import seed_composio_tools
    body = await request.json()
    assistant_id = body.get("assistant_id")
    company_uuid = get_company_uuid(request)
    if not assistant_id:
        raise HTTPException(400, "assistant_id required")
    assistant = db.query(Assistant).filter_by(id=int(assistant_id), company_uuid=company_uuid).first()
    if not assistant:
        raise HTTPException(404, "assistant not found")
    seed_composio_tools.delay(assistant.id, company_uuid)
    return {"status": "seeding"}


@router.post("/composio/enable-toolkit")
async def compat_enable_toolkit(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """Seed a NO_AUTH toolkit — no OAuth connection needed, tools fetched by slug."""
    from app.workers.composio_seed_worker import seed_composio_toolkit
    body = await request.json()
    assistant_id = body.get("assistant_id")
    toolkit_slug = body.get("toolkit_slug", "")
    company_uuid = get_company_uuid(request)
    if not assistant_id or not toolkit_slug:
        raise HTTPException(400, "assistant_id and toolkit_slug required")
    assistant = db.query(Assistant).filter_by(id=int(assistant_id), company_uuid=company_uuid).first()
    if not assistant:
        raise HTTPException(404, "assistant not found")
    seed_composio_toolkit.delay(assistant.id, company_uuid, toolkit_slug)
    return {"status": "seeding", "toolkit_slug": toolkit_slug}


@router.delete("/composio/disable-toolkit", status_code=204)
async def compat_disable_toolkit(
    request: Request,
    toolkit_slug: str = Query(...),
    assistant_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """Remove all seeded tools for a NO_AUTH toolkit for this assistant."""
    company_uuid = get_company_uuid(request)
    app_prefix = toolkit_slug.lower().replace("-", "_")
    query = db.query(CustomTool).filter(
        CustomTool.company_uuid == company_uuid,
        CustomTool.slug.like(f"composio_dynamic_{app_prefix}_%"),
    )
    if assistant_id:
        query = query.filter(CustomTool.assistant_id == assistant_id)
    query.delete(synchronize_session=False)
    db.commit()


@router.post("/composio/enable-tool")
async def compat_enable_tool(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    body = await request.json()
    assistant_id = body.get("assistant_id")
    slug = body.get("composio_tool_slug") or body.get("slug", "")
    title = body.get("title") or slug
    description = body.get("description", "")
    connection_id = body.get("connection_id")
    input_params = body.get("input_parameters") or []

    from app.config.settings import settings as _settings
    _execute_url = f"{_settings.composio_service_url}/actions/execute"
    _secret = _settings.internal_service_secret

    _read_verbs = {"get", "fetch", "list", "search", "find", "read", "retrieve", "show", "view"}
    _first_word = title.lower().split("_")[0] if "_" in title else (title.lower().split()[0] if title else "")
    _op_type = 1 if _first_word in _read_verbs else 0  # 1=read, 0=write

    tool_slug = f"composio_dynamic_{slug.lower()}"
    ct = db.query(CustomTool).filter_by(company_uuid=company_uuid, slug=tool_slug).first()

    if not ct:
        ct = CustomTool(
            company_uuid=company_uuid,
            assistant_id=int(assistant_id) if assistant_id else None,
            title=title,
            description=description,
            kind="composio",
            slug=tool_slug,
            http_method="POST",
            endpoint_url=_execute_url,
            auth_type="header",
            auth_config={"header_name": "X-Internal-Secret", "header_value": _secret},
            param_schema=input_params,
            operation_type=_op_type,
            enabled=True,
        )
        db.add(ct)
    else:
        ct.enabled = True
        ct.endpoint_url = _execute_url
        ct.auth_type = "header"
        ct.auth_config = {"header_name": "X-Internal-Secret", "header_value": _secret}
        ct.operation_type = _op_type
        if assistant_id:
            ct.assistant_id = int(assistant_id)
        if input_params:
            ct.param_schema = input_params

    db.commit()
    db.refresh(ct)

    # Link to assistant's allowed_tool_ids
    if assistant_id:
        from app.models.assistant import Assistant as _Assistant
        asst = db.query(_Assistant).filter_by(id=int(assistant_id), company_uuid=company_uuid).first()
        if asst:
            from app.services.composio.assistant_tool_enabler import enable_all
            enable_all(asst, db)

    return {"data": {"id": ct.id, "slug": ct.slug, "enabled": ct.enabled}}


# ── Inboxes  (Website channel, Captain-only — see docs/captain-inboxes) ─────

def _assistant_names(db: Session, company_uuid: str, ids: set) -> dict:
    ids = {int(i) for i in ids if i}
    if not ids:
        return {}
    rows = db.query(Assistant).filter(Assistant.company_uuid == company_uuid, Assistant.id.in_(ids)).all()
    return {a.id: a.name for a in rows}


def _get_inbox(db: Session, company_uuid: str, inbox_id: int) -> Inbox:
    inbox = db.query(Inbox).filter_by(id=inbox_id, company_uuid=company_uuid).first()
    if not inbox:
        raise HTTPException(404, "Inbox not found")
    return inbox


def _get_conversation(db: Session, company_uuid: str, conversation_id: str) -> Conversation:
    convo = db.query(Conversation).filter_by(id=int(conversation_id), company_uuid=company_uuid).first()
    if not convo:
        raise HTTPException(404, "Conversation not found")
    return convo


# The rule itself lives in utils/ownership so the live push path applies the
# same one; this alias keeps the existing call sites reading as they did.
_visible_to_agent = visible_to_agent


def _agent_uuid(request: Request, agent_user_id: Optional[str] = None) -> Optional[str]:
    """Who is looking — query param first, then the JWT user."""
    if agent_user_id and agent_user_id.strip():
        return agent_user_id.strip()
    uid = getattr(request.state, "user_id", None)
    if uid and uid != "anonymous":
        return str(uid)
    return None


def _with_unread(db: Session, summaries: list, request: Request, agent_user_id: Optional[str] = None) -> list:
    return conversation_reads.decorate(db, summaries, _agent_uuid(request, agent_user_id))


async def _safe_json(request: Request) -> dict:
    """Body may be absent on action endpoints — tolerate that."""
    try:
        data = await request.json()
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _actor_name(body: dict) -> str:
    """Human name of the acting agent, for activity lines / note authorship.
    The frontend sends `agent_name` from its logged-in user; the thin local-dev
    auth carries no name of its own, so fall back to 'Agent'."""
    return (body.get("agent_name") or "").strip() or "Agent"


def _record_activity(db: Session, convo: Conversation, text: str) -> Message:
    """A centered system line in the dashboard thread ("Conversation was marked
    resolved by X"). Never shown to the visitor (message_type != 'text')."""
    msg = Message(conversation_id=convo.id, role="activity", content=text, message_type="activity")
    db.add(msg)
    convo.last_message_at = func.now()
    db.add(convo)
    return msg


def _conversation_row(c: Conversation, inbox_name: Optional[str] = None) -> dict:
    row = c.to_summary_dict()
    if inbox_name is not None:
        row["inbox_id"] = str(c.inbox_id) if c.inbox_id else None
        row["inbox_name"] = inbox_name
    return row


def _apply_assignee_filter(rows: list, assignee: Optional[str], agent_user_id: Optional[str]) -> list:
    if assignee in ("me", "mine"):
        return [c for c in rows if agent_user_id and c.assigned_agent_uuid == agent_user_id]
    if assignee == "unassigned":
        return [c for c in rows if not c.assigned_agent_uuid]
    return rows


def _visible_conversation_rows(
    db: Session,
    company_uuid: str,
    agent_user_id: Optional[str],
    inbox_id: Optional[int] = None,
) -> tuple[list, dict]:
    """Every conversation this agent may see, newest first, plus inbox names.

    The list endpoints and the counts endpoint both go through here. They have
    to: a badge that disagrees with the list under it is worse than no badge,
    and that is exactly what two copies of this query would eventually produce.
    """
    inboxes = db.query(Inbox).filter_by(company_uuid=company_uuid).all()
    if inbox_id:
        inboxes = [i for i in inboxes if i.id == inbox_id]
    names = {i.id: (i.name or "Website widget") for i in inboxes}
    visible_ids = [
        i.id for i in inboxes
        if visible_to_agent(i.merged_config().get("collaborators") or [], agent_user_id)
    ]
    if not visible_ids:
        return [], names
    rows = (
        db.query(Conversation)
        .filter(Conversation.company_uuid == company_uuid, Conversation.inbox_id.in_(visible_ids))
        .order_by(Conversation.last_message_at.desc().nullslast(), Conversation.created_at.desc())
        .all()
    )
    return rows, names


def _assignee_meta(rows: list, agent_user_id: Optional[str]) -> dict:
    return {
        "all": len(rows),
        "mine": sum(1 for c in rows if agent_user_id and c.assigned_agent_uuid == agent_user_id),
        "unassigned": sum(1 for c in rows if not c.assigned_agent_uuid),
    }


@router.get("/inboxes")
async def compat_list_inboxes(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    inboxes = db.query(Inbox).filter_by(company_uuid=company_uuid).order_by(Inbox.created_at.desc()).all()
    names = _assistant_names(db, company_uuid, {i.captain_assistant_id for i in inboxes})
    return {"data": [i.to_summary_dict(names.get(i.captain_assistant_id)) for i in inboxes]}


@router.post("/inboxes", status_code=201)
async def compat_create_inbox(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    body = await request.json()
    name = (body.get("name") or "").strip()
    if not name:
        raise HTTPException(400, "name required")

    assistant_id = body.get("assistant_id") or None
    if assistant_id:
        assistant = db.query(Assistant).filter_by(id=assistant_id, company_uuid=company_uuid).first()
        if not assistant:
            raise HTTPException(404, "Assistant not found")

    inbox = Inbox(
        company_uuid=company_uuid,
        captain_assistant_id=int(assistant_id) if assistant_id else None,
        name=name,
        channel_type="website",
        website_domain=(body.get("website_domain") or "").strip() or None,
        enabled=True,
        config={
            "widget_color": body.get("widget_color") or "#000000",
            "welcome_heading": body.get("welcome_heading") or "Hi there!",
            "welcome_tagline": body.get("welcome_tagline") or "We are here to help you out!!!",
            "channel_greeting_enabled": bool(body.get("channel_greeting_enabled")),
            "identity_validation_secret": new_widget_secret(),
        },
    )
    db.add(inbox)
    db.commit()
    db.refresh(inbox)
    return {"data": {"id": str(inbox.id)}}


@router.get("/inboxes/{inbox_id}")
async def compat_get_inbox(
    inbox_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    inbox = _get_inbox(db, company_uuid, inbox_id)
    if inbox.ensure_identity_secret():
        db.commit()
    names = _assistant_names(db, company_uuid, {inbox.captain_assistant_id})
    return {"data": inbox.to_detail_dict(names.get(inbox.captain_assistant_id))}


@router.delete("/inboxes/{inbox_id}", status_code=204)
async def compat_delete_inbox(
    inbox_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    inbox = db.query(Inbox).filter_by(id=inbox_id, company_uuid=company_uuid).first()
    if inbox:
        db.delete(inbox)
        db.commit()


@router.put("/inboxes/{inbox_id}/toggle")
async def compat_toggle_inbox(
    inbox_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    inbox = _get_inbox(db, company_uuid, inbox_id)
    body = await request.json()
    inbox.enabled = bool(body.get("enabled"))
    db.commit()
    return {"data": {"enabled": inbox.enabled}}


@router.post("/inboxes/{inbox_id}/regenerate-secret")
async def compat_regenerate_secret(
    inbox_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    inbox = _get_inbox(db, company_uuid, inbox_id)
    inbox.config = {**(inbox.config or {}), "identity_validation_secret": new_widget_secret()}
    db.commit()
    return {"data": {"identity_validation_secret": inbox.config["identity_validation_secret"]}}


@router.put("/inboxes/{inbox_id}/settings")
async def compat_update_inbox_settings(
    inbox_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    inbox = _get_inbox(db, company_uuid, inbox_id)
    body = await request.json()

    if "name" in body and (body["name"] or "").strip():
        inbox.name = body["name"].strip()
    if "website_domain" in body:
        inbox.website_domain = (body["website_domain"] or "").strip() or None

    config_fields = [
        "sender_name_type", "bot_name", "widget_color", "widget_position", "widget_type",
        "welcome_heading", "welcome_tagline", "launcher_title", "reply_time", "feature_flags",
        "channel_greeting_enabled", "channel_greeting_message", "email_collect_enabled",
        "allow_messages_after_resolved", "continuity_via_email",
    ]
    cfg = {**(inbox.config or {})}
    for field in config_fields:
        if field in body:
            cfg[field] = body[field]
    inbox.config = cfg
    db.commit()
    return {"status": "ok"}


@router.put("/inboxes/{inbox_id}/collaborators")
async def compat_update_collaborators(
    inbox_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    inbox = _get_inbox(db, company_uuid, inbox_id)
    body = await request.json()
    cfg = {**(inbox.config or {}), "collaborators": body.get("agents", [])}
    if "auto_assignment_enabled" in body:
        cfg["auto_assignment_enabled"] = bool(body["auto_assignment_enabled"])
    inbox.config = cfg
    db.commit()
    return {"status": "ok"}


@router.put("/inboxes/{inbox_id}/business-hours")
async def compat_update_business_hours(
    inbox_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    inbox = _get_inbox(db, company_uuid, inbox_id)
    body = await request.json()
    cfg = {
        **(inbox.config or {}),
        "business_hours_enabled": bool(body.get("enabled")),
        "business_hours_timezone": body.get("timezone", "UTC"),
        "business_hours_unavailable_message": body.get("unavailable_message"),
        "business_hours": body.get("days", {}),
    }
    inbox.config = cfg
    db.commit()
    return {"status": "ok"}


@router.put("/inboxes/{inbox_id}/csat")
async def compat_update_csat(
    inbox_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    inbox = _get_inbox(db, company_uuid, inbox_id)
    body = await request.json()
    cfg = {
        **(inbox.config or {}),
        "csat_enabled": bool(body.get("enabled")),
        "csat_display_type": body.get("display_type", "emoji"),
        "csat_message": body.get("message"),
        "csat_survey_rule": body.get("survey_rule", {"condition": "any", "labels": []}),
    }
    inbox.config = cfg
    db.commit()
    return {"status": "ok"}


@router.put("/inboxes/{inbox_id}/pre-chat-form")
async def compat_update_pre_chat_form(
    inbox_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    inbox = _get_inbox(db, company_uuid, inbox_id)
    body = await request.json()
    cfg = {
        **(inbox.config or {}),
        "pre_chat_form_enabled": bool(body.get("enabled")),
        "pre_chat_message": body.get("message"),
        "pre_chat_fields": body.get("fields", []),
    }
    inbox.config = cfg
    db.commit()
    return {"status": "ok"}


@router.put("/inboxes/{inbox_id}/configuration")
async def compat_update_configuration(
    inbox_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    inbox = _get_inbox(db, company_uuid, inbox_id)
    body = await request.json()
    cfg = {**(inbox.config or {})}
    for field in ["allowed_domains", "enable_widget_in_mobile_apps", "identity_validation_enabled", "require_identity_validation"]:
        if field in body:
            cfg[field] = body[field]
    inbox.config = cfg
    db.commit()
    return {"status": "ok"}


@router.put("/inboxes/{inbox_id}/bot-configuration")
async def compat_update_bot_configuration(
    inbox_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    inbox = _get_inbox(db, company_uuid, inbox_id)
    body = await request.json()
    assistant_id = body.get("assistant_id") or None
    if assistant_id:
        assistant = db.query(Assistant).filter_by(id=assistant_id, company_uuid=company_uuid).first()
        if not assistant:
            raise HTTPException(404, "Assistant not found")
        inbox.captain_assistant_id = int(assistant_id)
    else:
        inbox.captain_assistant_id = None
    db.commit()
    return {"status": "ok"}


@router.get("/inboxes/{inbox_id}/conversations")
async def compat_inbox_conversations(
    inbox_id: int,
    request: Request,
    agent_user_id: Optional[str] = Query(None),
    assignee: Optional[str] = Query("all"),
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    _get_inbox(db, company_uuid, inbox_id)  # 404s if the inbox is not this company's
    # Returns nothing when the agent is not a collaborator, which is the same
    # answer the explicit check here used to give.
    rows, _names = _visible_conversation_rows(db, company_uuid, agent_user_id, inbox_id)
    meta = _assignee_meta(rows, agent_user_id)
    visible = _apply_assignee_filter(rows, assignee, agent_user_id)
    return {
        "data": _with_unread(db, [c.to_summary_dict() for c in visible], request, agent_user_id),
        "meta": {"total_count": len(visible), **meta},
    }


@router.get("/conversations/meta")
async def compat_conversations_meta(
    request: Request,
    inbox_id: Optional[int] = Query(None),
    agent_user_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """Just the sidebar's tab counts — no conversation rows.

    The console applies what the socket pushes rather than re-reading the list,
    but all/mine/unassigned are counts over every conversation the agent can
    see, including the ones past the list's own cap. They cannot be derived
    from what the browser happens to be holding, so they are asked for — and
    only when an event arrives that could actually have changed them, which is
    a new conversation or a change of assignee.

    This is the counting half of the list endpoint and nothing else; both read
    the same rows through _visible_conversation_rows.
    """
    company_uuid = get_company_uuid(request)
    rows, _names = _visible_conversation_rows(db, company_uuid, agent_user_id, inbox_id)
    return {"data": _assignee_meta(rows, agent_user_id)}


@router.get("/inboxes/{inbox_id}/conversations/meta")
async def compat_inbox_conversations_meta(
    inbox_id: int,
    request: Request,
    agent_user_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """The same counts, for the sidebar scoped to one inbox."""
    company_uuid = get_company_uuid(request)
    _get_inbox(db, company_uuid, inbox_id)
    rows, _names = _visible_conversation_rows(db, company_uuid, agent_user_id, inbox_id)
    return {"data": _assignee_meta(rows, agent_user_id)}


@router.get("/conversations")
async def compat_all_conversations(
    request: Request,
    inbox_id: Optional[int] = Query(None),
    agent_user_id: Optional[str] = Query(None),
    assignee: Optional[str] = Query("all"),
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """All conversations across every Website-channel inbox on the account —
    the sidebar's "Conversations" view, as opposed to the per-inbox list
    nested under Inboxes → (inbox) → Conversations."""
    company_uuid = get_company_uuid(request)
    rows, names = _visible_conversation_rows(db, company_uuid, agent_user_id, inbox_id)
    meta = _assignee_meta(rows, agent_user_id)
    visible = _apply_assignee_filter(rows, assignee, agent_user_id)
    data = [
        _conversation_row(c, names.get(c.inbox_id, "Website widget"))
        for c in visible
    ]
    return {
        "data": _with_unread(db, data, request, agent_user_id),
        "meta": {"total_count": len(data), **meta},
    }


# ── Inbox channels  (legacy per-assistant enable/disable — see docs/captain-inboxes) ─

@router.get("/inbox-channels")
async def compat_list_inbox_channels(
    request: Request,
    assistant_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    if not assistant_id:
        return {"data": []}
    company_uuid = get_company_uuid(request)
    rows = db.query(Inbox).filter_by(company_uuid=company_uuid, captain_assistant_id=assistant_id).all()
    by_channel: dict = {}
    for r in rows:
        channel = r.channel_type or "website"
        by_channel[channel] = by_channel.get(channel, False) or r.enabled
    return {"data": [{"channel_type": c, "enabled": e} for c, e in by_channel.items()]}


async def _set_inbox_channel_enabled(db: Session, company_uuid: str, body: dict) -> dict:
    assistant_id = body.get("assistant_id")
    channel_type = body.get("channel_type") or "website"
    enabled = bool(body.get("enabled"))
    if not assistant_id:
        raise HTTPException(400, "assistant_id required")
    rows = db.query(Inbox).filter_by(company_uuid=company_uuid, captain_assistant_id=assistant_id, channel_type=channel_type).all()
    for r in rows:
        r.enabled = enabled
    db.commit()
    return {"channel_type": channel_type, "enabled": enabled}


@router.put("/inbox-channels")
async def compat_update_inbox_channel(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    body = await request.json()
    return {"data": await _set_inbox_channel_enabled(db, company_uuid, body)}


@router.post("/inbox-channels", status_code=201)
async def compat_create_inbox_channel(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    body = await request.json()
    return {"data": await _set_inbox_channel_enabled(db, company_uuid, body)}


# ── Widget conversations  (legacy per-assistant embed — no Inbox row) ────────

@router.get("/messenger-conversations")
async def compat_messenger_conversations(
    request: Request,
    agent_user_id: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """Every Captain conversation one agent can see, across all assistants.

    The messenger sidebar merges Captain conversations into a list alongside
    internal chats, so unlike `/widget-conversations` — which answers "this one
    assistant's conversations" and needs an `assistant_id` — this answers "this
    agent's conversations", spans assistants, and labels each row with the
    assistant it belongs to. The sidebar shows that label, which is why the
    per-assistant endpoint could not simply be reused.

    Visibility follows the same rule as the rest of the inbox: an inbox with no
    collaborators is open to everyone, one with collaborators only to the agents
    named on it (`_visible_to_agent`).

    `limit` exists because the sidebar polls this every 5 seconds; the newest
    conversations are the ones a sidebar shows, so older rows past the cap are
    not worth the query.
    """
    company_uuid = get_company_uuid(request)

    # One pass over the company's inboxes rather than a lookup per conversation:
    # each row needs its inbox's collaborator list to decide visibility.
    inboxes = db.query(Inbox).filter_by(company_uuid=company_uuid).all()
    inbox_meta = {
        ib.id: (
            (ib.merged_config() or {}).get("collaborators") or [],
            ib.captain_assistant_id,
        )
        for ib in inboxes
    }
    assistant_names = {
        a.id: a.name
        for a in db.query(Assistant).filter_by(company_uuid=company_uuid).all()
    }

    rows = (
        db.query(Conversation)
        .filter_by(company_uuid=company_uuid)
        .order_by(Conversation.last_message_at.desc().nullslast(), Conversation.created_at.desc())
        .all()
    )

    out = []
    for c in rows:
        collaborators, inbox_assistant_id = inbox_meta.get(c.inbox_id, ([], None))
        if not _visible_to_agent(collaborators, agent_user_id):
            continue
        # A conversation records its assistant when it is created, so one that
        # started before its inbox had an assistant carries none. Fall back to
        # the inbox's current assistant so those rows still say who owns them
        # rather than showing a blank label.
        assistant_id = c.captain_assistant_id or inbox_assistant_id
        item = c.to_summary_dict()
        item["assistant_id"] = str(assistant_id) if assistant_id else None
        item["assistant_name"] = assistant_names.get(assistant_id)
        item["inbox_id"] = str(c.inbox_id) if c.inbox_id else None
        out.append(item)
        if len(out) >= limit:
            break

    return {
        "data": _with_unread(db, out, request, agent_user_id),
        "meta": {"total_count": len(out)},
    }


# How long an agent's browser gets to prove who it is after the socket opens.
# Generous: this is one localStorage read and a send, not a round trip.
CONSOLE_AUTH_TIMEOUT_SECONDS = 10


@router.websocket("/live")
async def console_live_socket(websocket: WebSocket):
    """The agent console's live feed: new visitor messages, as they arrive.

    The console used to ask — a conversation list poll every eight seconds per
    open tab, plus a thread poll on whichever conversation was open, forever,
    whether or not anything had happened. This holds the socket and pushes.

    AUTHENTICATION. The browser WebSocket API cannot set an Authorization
    header, so the token arrives as the first frame instead of in the query
    string: nginx writes the query string into its access log, and a session
    token in a log file is a credential sitting in plain text on disk. The
    socket is accepted before that frame can be read — there is no other way to
    read it — but it is registered on no channel until the token resolves, so
    an unauthenticated socket is connected to nothing and is closed on the next
    line.

    VISIBILITY. One channel per company, not per assistant: an agent with two
    tabs on different assistants must not have one of them go deaf, and an
    agent switching assistants must not miss what arrived in between. The
    per-inbox collaborator rule is applied at push time instead, from the same
    `visible_to_agent` the conversation list calls — so this can never deliver
    a conversation the list endpoint would have filtered out.
    """
    await websocket.accept()

    try:
        raw = await asyncio.wait_for(
            websocket.receive_text(), timeout=CONSOLE_AUTH_TIMEOUT_SECONDS
        )
    except Exception:
        await live_channels.safe_close(websocket, code=4401, reason="Authentication timed out")
        return

    try:
        frame = json.loads(raw)
    except Exception:
        frame = {}
    token = (frame.get("token") or "").strip() if isinstance(frame, dict) else ""

    # identity_for_token talks to default-api over HTTP (cached). Off the event
    # loop, so one slow verification does not stall every other socket.
    identity = (await run_in_threadpool(identity_for_token, token) or {}) if token else {}
    company_uuid = identity.get("company_uuid")
    if not company_uuid:
        await live_channels.safe_close(websocket, code=4401, reason="Not signed in")
        return

    channel = live_channels.company_channel(company_uuid)
    await live_channels.register(
        channel, websocket, {"agent_user_id": identity.get("user_uuid")}
    )
    try:
        await websocket.send_json({"type": "ready"})
        # Messages still go over HTTP, which keeps every send path and its
        # validation unchanged. The only thing read here is the heartbeat.
        #
        # The reply matters more than it looks: nginx's proxy_read_timeout
        # counts silence *from upstream*, so a console left open on a quiet
        # afternoon would have the tunnel closed under it on a timer.
        while True:
            raw = await websocket.receive_text()
            if raw and '"ping"' in raw:
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.debug("live_channels: console socket ended", exc_info=True)
    finally:
        await live_channels.unregister(channel, websocket)


async def _notify_widget(conversation_id: int, event: dict) -> None:
    """Tell the visitor's open widget that something happened.

    Best effort by design. Whatever is being announced has already been
    committed, and the widget still polls as a fallback, so a socket that is
    not there costs a few seconds of latency and nothing else. push() swallows
    its own failures for the same reason.
    """
    await live_channels.push(live_channels.conversation_channel(conversation_id), event)


def _wake_due_snoozed(db: Session, company_uuid: str) -> None:
    """Reopen conversations whose snooze has expired.

    Snoozing sets a wake time but nothing was ever waking them, so a snoozed
    conversation stayed snoozed until the customer happened to write again.
    There is no scheduler on this deployment, so the wake happens here, when the
    list is read — which is the moment the result would otherwise be wrong.

    Rows with no wake time are left alone: those are snoozed until the customer
    replies, which widget_public already handles on the incoming message.
    """
    now = datetime.now(timezone.utc)
    updated = (
        db.query(Conversation)
        .filter(
            Conversation.company_uuid == company_uuid,
            Conversation.status == "snoozed",
            Conversation.snoozed_until.isnot(None),
            Conversation.snoozed_until <= now,
        )
        .update({"status": "open", "snoozed_until": None}, synchronize_session=False)
    )
    if updated:
        db.commit()


@router.get("/widget-conversations")
async def compat_widget_conversations(
    request: Request,
    assistant_id: Optional[int] = Query(None),
    agent_user_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    if not assistant_id:
        return {"data": [], "meta": {"total_count": 0}}
    company_uuid = get_company_uuid(request)
    _wake_due_snoozed(db, company_uuid)
    legacy_inbox = db.query(Inbox).filter_by(company_uuid=company_uuid, captain_assistant_id=assistant_id).first()
    collaborators = legacy_inbox.merged_config().get("collaborators") if legacy_inbox else []
    if not _visible_to_agent(collaborators or [], agent_user_id):
        return {"data": [], "meta": {"total_count": 0}}
    rows = (
        db.query(Conversation)
        .filter_by(company_uuid=company_uuid, captain_assistant_id=assistant_id)
        .order_by(Conversation.last_message_at.desc().nullslast(), Conversation.created_at.desc())
        .all()
    )
    return {
        "data": _with_unread(db, [c.to_summary_dict() for c in rows], request, agent_user_id),
        "meta": {"total_count": len(rows)},
    }


@router.get("/widget-conversations/{conversation_id}/messages")
async def compat_widget_conversation_messages(
    conversation_id: str,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    convo = _get_conversation(db, company_uuid, conversation_id)
    rows = db.query(Message).filter_by(conversation_id=convo.id).order_by(Message.id.asc()).all()
    payload = [m.to_dict() for m in rows]
    # Fetching the thread is how an agent opens it — that is the seen signal.
    agent_uuid = _agent_uuid(request)
    if agent_uuid:
        try:
            conversation_reads.mark_read(db, convo.id, agent_uuid)
        except Exception:
            logger.exception("mark_read failed for conversation %s", convo.id)
            db.rollback()
    return {"data": payload}


@router.post("/widget-conversations/{conversation_id}/read")
async def compat_mark_conversation_read(
    conversation_id: str,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    convo = _get_conversation(db, company_uuid, conversation_id)
    agent_uuid = _agent_uuid(request)
    if not agent_uuid:
        raise HTTPException(400, "agent identity required")
    conversation_reads.mark_read(db, convo.id, agent_uuid)
    return {"status": "ok"}


@router.post("/widget-conversations/{conversation_id}/reply")
async def compat_widget_reply(
    conversation_id: str,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    convo = _get_conversation(db, company_uuid, conversation_id)
    body = await request.json()
    content = (body.get("message") or "").strip()
    if not content:
        raise HTTPException(400, "message required")

    if body.get("private"):
        # Private note — agent-only. Never touches owner or the visitor-facing
        # last-message snippet, and message_type='note' keeps it out of the widget.
        msg = Message(
            conversation_id=convo.id, role="note", content=content,
            message_type="note", author_name=_actor_name(body),
        )
        db.add(msg)
        convo.last_message_at = func.now()
        db.add(convo)
        db.commit()
        db.refresh(msg)
        return {"data": msg.to_dict()}

    msg = Message(conversation_id=convo.id, role="agent", content=content, message_type="text")
    db.add(msg)
    convo.owner = "human"
    convo.last_message_snippet = content[:500]
    convo.last_message_at = func.now()
    db.add(convo)
    db.commit()
    db.refresh(msg)
    payload = msg.to_dict()
    # The reason this router exists in the visitor's world: their widget shows
    # the agent's reply now instead of on its next poll.
    await _notify_widget(convo.id, {"type": "message", "message": payload})
    await console_events.announce(db, convo, {"type": "message", "message": payload})
    return {"data": payload}


@router.post("/widget-conversations/{conversation_id}/hand-back-to-ai")
async def compat_hand_back_to_ai(
    conversation_id: str,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    convo = _get_conversation(db, company_uuid, conversation_id)
    body = await _safe_json(request)
    convo.owner = "ai"
    _record_activity(db, convo, f"{_actor_name(body)} handed the conversation back to the AI assistant")
    db.commit()
    # Who owns the thread decides whether the composer is the agent's to use,
    # so another agent looking at it needs to know now, not on the next poll.
    await console_events.announce(db, convo, {"type": "owner", "owner": convo.owner})
    return {"status": "ok"}


@router.post("/widget-conversations/{conversation_id}/resolve")
async def compat_resolve_conversation(
    conversation_id: str,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    convo = _get_conversation(db, company_uuid, conversation_id)
    body = await _safe_json(request)
    convo.status = "resolved"
    _record_activity(db, convo, f"Conversation was marked resolved by {_actor_name(body)}")
    # Send the assistant's resolution_message to the visitor if configured
    goodbye = None
    inbox = db.query(Inbox).filter_by(id=convo.inbox_id).first()
    if inbox and inbox.captain_assistant_id:
        assistant = db.query(Assistant).filter_by(id=inbox.captain_assistant_id).first()
        resolution_msg = (assistant.config or {}).get("resolution_message", "").strip() if assistant else ""
        if resolution_msg:
            goodbye = Message(
                conversation_id=convo.id,
                role="bot",
                content=resolution_msg,
                message_type="text",
            )
            db.add(goodbye)
    db.commit()
    # Push the goodbye before the status. The status locks the composer, so the
    # other order shows the visitor a closed chat and only then what was said.
    #
    # The socket delivers this; the widget's poll is the fallback. That poll
    # used to filter on role == "agent" once after_id was set, and this is role
    # "bot", so for a while it could arrive over the socket or not at all.
    if goodbye is not None:
        db.refresh(goodbye)
        await _notify_widget(convo.id, {"type": "message", "message": goodbye.to_dict()})
        await console_events.announce(db, convo, {"type": "message", "message": goodbye.to_dict()})
    await _notify_widget(convo.id, {"type": "status", "status": convo.status})
    await console_events.announce(db, convo, {"type": "status", "status": convo.status})
    # "Generate FAQs from resolved conversations" — the worker checks the
    # assistant's feature_faq flag and does nothing when it is off.
    background_tasks.add_task(run_conversation_faqs, convo.id)
    # "Capture key details as memories" — likewise gated inside the worker.
    background_tasks.add_task(run_contact_memories, convo.id)
    return {"data": convo.to_summary_dict()}


@router.post("/widget-conversations/{conversation_id}/reopen")
async def compat_reopen_conversation(
    conversation_id: str,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    convo = _get_conversation(db, company_uuid, conversation_id)
    body = await _safe_json(request)
    convo.status = "open"
    _record_activity(db, convo, f"Conversation was reopened by {_actor_name(body)}")
    db.commit()
    await _notify_widget(convo.id, {"type": "status", "status": convo.status})
    await console_events.announce(db, convo, {"type": "status", "status": convo.status})
    return {"data": convo.to_summary_dict()}


@router.put("/widget-conversations/{conversation_id}/assign")
async def compat_assign_conversation(
    conversation_id: str,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """Manual assignment/self-claim — a supplement to the round robin
    `auto_assignment_enabled` runs at conversation creation (widget_public.py),
    for picking up an unassigned thread or reassigning one by hand."""
    company_uuid = get_company_uuid(request)
    convo = _get_conversation(db, company_uuid, conversation_id)
    body = await request.json()
    new_uuid = body.get("agent_user_uuid") or None
    new_name = body.get("agent_user_name") or None
    actor = _actor_name(body)
    previous_uuid = convo.assigned_agent_uuid
    convo.assigned_agent_uuid = new_uuid
    convo.assigned_agent_name = new_name
    if not new_uuid:
        _record_activity(db, convo, f"Conversation unassigned by {actor}")
    elif new_uuid and new_uuid == _agent_uuid(request):
        _record_activity(db, convo, f"{actor} self-assigned this conversation")
    else:
        _record_activity(db, convo, f"Assigned to {new_name or 'an agent'} by {actor}")
    db.commit()
    # Assignment, priority, labels and blocking change what every other agent's
    # sidebar should show. The console no longer polls, so a change that is not
    # announced is a change the other consoles never learn about.
    await console_events.announce(db, convo, {"type": "conversation"})
    # Skip the header bell when the agent claimed it themselves — they already
    # know — or when the assignee did not change. Compared on uuid rather than
    # display name: two people in one account can share a name, and matching on
    # that silently drops the notification for one of them.
    if new_uuid and new_uuid != previous_uuid and new_uuid != _agent_uuid(request):
        background_tasks.add_task(notify_assigned_agent, convo.id)
    return {"data": convo.to_summary_dict()}


PRIORITIES = ("low", "medium", "high", "urgent")


@router.put("/widget-conversations/{conversation_id}/priority")
async def compat_set_priority(
    conversation_id: str,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    convo = _get_conversation(db, company_uuid, conversation_id)
    body = await request.json()
    raw = (body.get("priority") or "").strip().lower()
    new = raw if raw in PRIORITIES else None
    old = convo.priority
    actor = _actor_name(body)
    convo.priority = new
    if new == old:
        pass
    elif new is None:
        _record_activity(db, convo, f"{actor} removed the priority")
    elif old is None:
        _record_activity(db, convo, f"{actor} set the priority to {new.capitalize()}")
    else:
        _record_activity(db, convo, f"{actor} changed the priority from {old.capitalize()} to {new.capitalize()}")
    db.commit()
    # Assignment, priority, labels and blocking change what every other agent's
    # sidebar should show. The console no longer polls, so a change that is not
    # announced is a change the other consoles never learn about.
    await console_events.announce(db, convo, {"type": "conversation"})
    return {"data": convo.to_summary_dict()}


@router.put("/widget-conversations/{conversation_id}/labels")
async def compat_set_labels(
    conversation_id: str,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    convo = _get_conversation(db, company_uuid, conversation_id)
    body = await request.json()
    raw = body.get("labels")
    new = sorted({str(x).strip() for x in raw if str(x).strip()}) if isinstance(raw, list) else []
    old = set(convo.labels or [])
    actor = _actor_name(body)
    convo.labels = new
    added = [l for l in new if l not in old]
    removed = [l for l in old if l not in new]
    if added:
        _record_activity(db, convo, f"{actor} added {', '.join(added)}")
    if removed:
        _record_activity(db, convo, f"{actor} removed {', '.join(removed)}")
    db.commit()
    # Assignment, priority, labels and blocking change what every other agent's
    # sidebar should show. The console no longer polls, so a change that is not
    # announced is a change the other consoles never learn about.
    await console_events.announce(db, convo, {"type": "conversation"})
    return {"data": convo.to_summary_dict()}


@router.post("/widget-conversations/{conversation_id}/snooze")
async def compat_snooze_conversation(
    conversation_id: str,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    convo = _get_conversation(db, company_uuid, conversation_id)
    body = await _safe_json(request)
    convo.status = "snoozed"
    until = (body.get("until") or "").strip()
    try:
        from datetime import datetime
        convo.snoozed_until = datetime.fromisoformat(until) if until else None
    except ValueError:
        convo.snoozed_until = None
    _record_activity(db, convo, f"Conversation was snoozed by {_actor_name(body)}")
    db.commit()
    await _notify_widget(convo.id, {"type": "status", "status": convo.status})
    await console_events.announce(db, convo, {"type": "status", "status": convo.status})
    return {"data": convo.to_summary_dict()}


@router.post("/widget-conversations/{conversation_id}/mark-pending")
async def compat_mark_pending(
    conversation_id: str,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    convo = _get_conversation(db, company_uuid, conversation_id)
    body = await _safe_json(request)
    convo.status = "pending"
    convo.snoozed_until = None
    _record_activity(db, convo, f"Conversation was marked as pending by {_actor_name(body)}")
    db.commit()
    await _notify_widget(convo.id, {"type": "status", "status": convo.status})
    await console_events.announce(db, convo, {"type": "status", "status": convo.status})
    return {"data": convo.to_summary_dict()}


@router.post("/widget-conversations/{conversation_id}/block")
async def compat_block_conversation(
    conversation_id: str,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    convo = _get_conversation(db, company_uuid, conversation_id)
    body = await _safe_json(request)
    blocked = bool(body.get("blocked", True))
    convo.blocked = blocked
    actor = _actor_name(body)
    _record_activity(db, convo, f"{actor} {'blocked' if blocked else 'unblocked'} the contact")
    db.commit()
    # Assignment, priority, labels and blocking change what every other agent's
    # sidebar should show. The console no longer polls, so a change that is not
    # announced is a change the other consoles never learn about.
    await console_events.announce(db, convo, {"type": "conversation"})
    return {"data": convo.to_summary_dict()}


@router.post("/widget-conversations/{conversation_id}/transcript")
async def compat_send_transcript(
    conversation_id: str,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """Builds a plain-text transcript and either emails it or returns it to download.

    `send: true` with an `email` mails the transcript through notification-api,
    which owns the fleet's only mailer. Anything else is a download: the text is
    returned and the caller saves it. The activity line records which of the two
    actually happened, and a failed send is recorded as a failure rather than a
    send — an agent reading the thread must never see "emailed the transcript"
    for mail that never left.
    """
    company_uuid = get_company_uuid(request)
    convo = _get_conversation(db, company_uuid, conversation_id)
    body = await _safe_json(request)
    email = (body.get("email") or "").strip()
    send = bool(body.get("send")) and bool(email)
    actor = _actor_name(body)

    rows = (
        db.query(Message)
        .filter_by(conversation_id=convo.id)
        .filter(Message.message_type.in_(("text", "note")))
        .order_by(Message.id.asc())
        .all()
    )
    who = {"visitor": convo.visitor_name or "Visitor", "assistant": "Captain (AI)", "agent": "Agent"}
    lines = [
        f"Conversation #{convo.id} — {convo.visitor_name or 'Visitor'}",
        f"Inbox: {convo.inbox_id or '-'}   Status: {convo.status}",
        "=" * 48,
    ]
    for m in rows:
        stamp = m.created_at.strftime("%Y-%m-%d %H:%M") if m.created_at else ""
        label = "PRIVATE NOTE" if m.message_type == "note" else who.get(m.role, m.role)
        lines.append(f"[{stamp}] {label}: {m.content}")
    text = "\n".join(lines)

    if send:
        visitor = convo.visitor_name or "Visitor"
        # The send-email schema carries the message as one `body` string with no
        # attachment field, so the transcript is inlined. It is escaped and wrapped
        # in <pre> because it contains visitor-authored text and its line breaks
        # are what make it readable.
        html_body = (
            f"<p>Transcript of conversation #{convo.id} with {html_escape(visitor)}.</p>"
            '<pre style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px;'
            f'white-space:pre-wrap;line-height:1.5">{html_escape(text)}</pre>'
        )
        try:
            await notification_service.send_email(
                email, f"Transcript — conversation #{convo.id} with {visitor}", html_body
            )
        except notification_service.NotificationApiError as exc:
            _record_activity(
                db, convo, f"{actor} tried to email the transcript to {email} — delivery failed"
            )
            db.commit()
            raise HTTPException(502, str(exc))
        _record_activity(db, convo, f"{actor} emailed the transcript to {email}")
    else:
        _record_activity(db, convo, f"{actor} downloaded the transcript")

    db.commit()
    return {
        "data": {
            "text": text,
            "filename": f"conversation-{convo.id}.txt",
            "email": email or None,
            "sent": send,
        }
    }


@router.get("/agents")
async def compat_list_agents(
    request: Request,
    inbox_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    """Assignable agents — the collaborators configured on the account's Website
    inboxes (deduped). Used by the conversation panel's "Assigned Agent" picker."""
    company_uuid = get_company_uuid(request)
    q = db.query(Inbox).filter_by(company_uuid=company_uuid)
    if inbox_id:
        q = q.filter(Inbox.id == inbox_id)
    seen: dict = {}
    for inbox in q.all():
        for c in inbox.merged_config().get("collaborators") or []:
            uuid = c.get("user_uuid")
            if uuid and uuid not in seen:
                seen[uuid] = {"uuid": uuid, "name": c.get("user_name") or c.get("user_email") or "Agent",
                              "email": c.get("user_email")}
    return {"data": list(seen.values())}

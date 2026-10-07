import logging
import re
from fastapi import APIRouter, Depends, HTTPException, Request, Query
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified
from typing import Optional
from app.config.database import get_db
from app.middlewares.auth import get_current_user, get_company_uuid
from app.models.assistant import Assistant
from app.models.custom_tool import CustomTool, KINDS
from app.schemas.custom_tool import CustomToolCreate, CustomToolUpdate, CustomToolOut
from app.services.custom_tools.widget_config_validator import validate_widget_config
from app.utils.pagination import paginate

logger = logging.getLogger(__name__)
router = APIRouter(tags=["custom_tools"])
PER_PAGE = 25

WIDGET_KINDS = ("widget", "api_widget")
_SLUG_ATTEMPTS = 5


def _get_ct(db, company_uuid, tool_id):
    ct = db.query(CustomTool).filter_by(id=tool_id, company_uuid=company_uuid).first()
    if not ct:
        raise HTTPException(404, "Custom tool not found")
    return ct


def _slugify(text: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "_", (text or "").lower()).strip("_")
    return base or "tool"


def _assign_slug(db, company_uuid: str, title: str) -> str:
    base = _slugify(title)
    candidates = [base] + [f"{base}_{n}" for n in range(2, _SLUG_ATTEMPTS + 1)]
    taken = {
        s for (s,) in db.query(CustomTool.slug)
        .filter(CustomTool.company_uuid == company_uuid, CustomTool.slug.in_(candidates))
        .all()
    }
    free = next((c for c in candidates if c not in taken), None)
    if not free:
        raise HTTPException(422, "Could not generate a unique slug — pick a different title.")
    return free


def _validate_widget_shape(kind: str, config: Optional[dict]):
    """A widget-family tool (or any tool carrying a `config.widget` tree) renders
    straight to a customer, so its shape is checked on save."""
    config = config or {}
    widget = config.get("widget")
    if kind not in WIDGET_KINDS and not widget:
        return
    if kind in WIDGET_KINDS and not widget:
        raise HTTPException(422, "config.widget is required for a widget tool")
    if widget:
        errors = validate_widget_config(widget, kind)
        if errors:
            raise HTTPException(422, "; ".join(errors))


def _link_to_assistant(db, assistant, tool_id_str):
    config = assistant.config or {}
    allowed = list(set([str(t) for t in (config.get("allowed_tool_ids") or [])] + [tool_id_str]))
    open_ids = list(set([str(t) for t in (config.get("customer_open_tool_ids") or [])] + [tool_id_str]))
    config["allowed_tool_ids"] = allowed
    config["customer_open_tool_ids"] = open_ids
    assistant.config = {**config}
    flag_modified(assistant, "config")  # JSON column — reassignment alone isn't always tracked
    db.commit()


def _unlink_from_assistant(db, assistant, tool_id_str):
    config = dict(assistant.config or {})
    for field in ["allowed_tool_ids", "customer_open_tool_ids", "customer_allowed_tool_ids", "otp_required_tool_ids"]:
        ids = [str(t) for t in (config.get(field) or [])]
        if tool_id_str in ids:
            ids.remove(tool_id_str)
            config[field] = ids
    assistant.config = config
    flag_modified(assistant, "config")
    db.commit()


@router.get("/custom_tools")
async def list_custom_tools(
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

    items, pg = paginate(q, page=page, per_page=PER_PAGE)
    out = [CustomToolOut.model_validate(t).model_dump(mode="json") for t in items]
    for t in out:
        slug = t.get("slug", "")
        t["composio_tool_slug"] = slug.replace("composio_dynamic_", "") if slug.startswith("composio_dynamic_") else None
        t["composio_connection_id"] = None
    meta = {"total_count": pg["total_count"], "current_page": pg["page"], "per_page": pg["per_page"]}
    return {"data": out, "payload": out, "meta": meta}


@router.post("/custom_tools", status_code=201)
async def create_custom_tool(
    body: CustomToolCreate,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    if body.kind not in KINDS:
        raise HTTPException(400, f"kind must be one of {KINDS}")

    _validate_widget_shape(body.kind, body.config)

    slug = (body.slug or "").strip() or _assign_slug(db, company_uuid, body.title)
    existing = db.query(CustomTool).filter_by(company_uuid=company_uuid, slug=slug).first()
    if existing:
        raise HTTPException(409, "A tool with this slug already exists")

    assistant_id = None
    assistant_obj = None
    try:
        raw = await request.json()
    except Exception:
        raw = {}
    req_assistant_id = raw.get("assistant_id")
    if req_assistant_id:
        assistant_obj = db.query(Assistant).filter_by(id=req_assistant_id, company_uuid=company_uuid).first()
        if assistant_obj:
            assistant_id = assistant_obj.id

    # Enforce maximum limit of 25 toolkit slots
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

    ct = CustomTool(
        company_uuid=company_uuid,
        assistant_id=assistant_id,
        slug=slug,
        title=body.title,
        description=body.description,
        kind=body.kind,
        http_method=body.http_method,
        endpoint_url=body.endpoint_url or "",
        request_template=body.request_template,
        response_template=body.response_template,
        auth_type=body.auth_type,
        auth_config=body.auth_config or {},
        param_schema=body.param_schema or [],
        output_schema=body.output_schema or {},
        config=body.config or {},
        operation_type=body.operation_type or 0,
        # A widget-family tool exists to render in front of a customer, so it is
        # always customer-facing (matches Chatwoot's create path).
        customer_facing=body.customer_facing or body.kind in WIDGET_KINDS,
        enabled=body.enabled,
    )
    db.add(ct)
    db.commit()
    db.refresh(ct)

    if assistant_obj:
        _link_to_assistant(db, assistant_obj, ct.tool_id)

    return CustomToolOut.model_validate(ct)


@router.get("/custom_tools/{tool_id}")
async def get_custom_tool(
    tool_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    return CustomToolOut.model_validate(_get_ct(db, company_uuid, tool_id))


@router.put("/custom_tools/{tool_id}")
async def update_custom_tool(
    tool_id: int,
    body: CustomToolUpdate,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    ct = _get_ct(db, company_uuid, tool_id)
    updates = body.model_dump(exclude_none=True)

    if "config" in updates:
        _validate_widget_shape(updates.get("kind", ct.kind), updates["config"])

    if "auth_config" in updates:
        from app.models.custom_tool import restore_masked_auth_config
        updates["auth_config"] = restore_masked_auth_config(
            updates.get("auth_type", ct.auth_type), updates["auth_config"], ct.auth_config or {}
        )

    for field, value in updates.items():
        setattr(ct, field, value)
    db.commit()
    db.refresh(ct)
    return CustomToolOut.model_validate(ct)


@router.delete("/custom_tools/{tool_id}", status_code=204)
async def delete_custom_tool(
    tool_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    ct = _get_ct(db, company_uuid, tool_id)
    if ct.assistant_id:
        assistant = db.query(Assistant).filter_by(id=ct.assistant_id, company_uuid=company_uuid).first()
        if assistant:
            _unlink_from_assistant(db, assistant, ct.tool_id)
    db.delete(ct)
    db.commit()


@router.post("/custom_tools/test")
async def test_custom_tool(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    body = await request.json()
    tool_data = body.get("custom_tool", {})
    sample_params = body.get("sample_params", {})

    from app.models.custom_tool import CustomTool as CTModel, restore_masked_auth_config
    from app.services.tools.custom_http_tool import (
        _render_template, _check_private_ip, _do_request, build_auth_headers
    )

    auth_type = tool_data.get("auth_type", "none")
    auth_config = tool_data.get("auth_config", {}) or {}
    # Editing an existing tool: the form holds the masked secret, so read the
    # real one off the stored record to actually authenticate the probe.
    stored_id = tool_data.get("id")
    if stored_id:
        stored = db.query(CTModel).filter_by(id=stored_id, company_uuid=company_uuid).first()
        if stored:
            auth_config = restore_masked_auth_config(auth_type, auth_config, stored.auth_config or {})

    ct = CTModel(
        company_uuid=company_uuid,
        slug=tool_data.get("slug", "test"),
        title=tool_data.get("title", "test"),
        kind=tool_data.get("kind", "http"),
        http_method=tool_data.get("http_method", "GET"),
        endpoint_url=tool_data.get("endpoint_url", ""),
        request_template=tool_data.get("request_template"),
        response_template=tool_data.get("response_template"),
        auth_type=auth_type,
        auth_config=auth_config,
        param_schema=tool_data.get("param_schema", []),
        output_schema={},
        config={},
        operation_type=0,
        customer_facing=False,
        enabled=True,
    )

    try:
        url = _render_template(ct.endpoint_url or "", sample_params)
        body_str = _render_template(ct.request_template or "", sample_params) if ct.request_template else None
        # No allow_internal here, deliberately: `ct` above is built from the
        # request body, so its kind is whatever the caller typed. The loopback
        # allowlist is only ever safe for a stored, platform-created row.
        _check_private_ip(url)
        # Probe with the tool's real auth — same headers the live action would send.
        resp = _do_request(ct.http_method, url, body_str, build_auth_headers(ct.auth_type, ct.auth_config))
        return {"status": resp.status_code, "body": resp.text[:2000]}
    except Exception as e:
        return {"status": 422, "body": str(e)}


@router.post("/custom_tools/widget_ai_builder")
@router.post("/custom_tools/{tool_id}/widget_ai_builder")
async def widget_ai_builder(
    request: Request,
    tool_id: Optional[int] = None,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    body = await request.json()

    # kind comes from the body for a not-yet-created widget (the create flow
    # builds one before the tool exists); fall back to the stored record's kind.
    kind = body.get("kind")
    if not kind and tool_id is not None:
        kind = _get_ct(db, company_uuid, tool_id).kind
    kind = kind or "widget"

    from app.services.custom_tools.widget_ai_builder import build_widget_config
    result = build_widget_config(
        kind=kind,
        instruction=body.get("message", ""),
        current_config=body.get("current_config", {}),
        history=body.get("history", []),
        available_tool_slugs=body.get("available_tool_slugs", []),
        image_data=body.get("image_data"),
        image_mime_type=body.get("image_mime_type"),
    )
    if "error" in result:
        raise HTTPException(422, result["error"])
    return result

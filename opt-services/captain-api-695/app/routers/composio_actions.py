from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from app.config.database import get_db
from app.middlewares.auth import get_current_user, get_company_uuid
from app.models.custom_tool import CustomTool
from app.models.composio_action_override import ComposioActionOverride

router = APIRouter(tags=["composio_actions"])


@router.get("/composio_actions")
async def list_composio_actions(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    tools = (
        db.query(CustomTool)
        .filter_by(company_uuid=company_uuid)
        .filter(CustomTool.slug.like("composio_dynamic_%"))
        .order_by(CustomTool.created_at.desc())
        .all()
    )
    overrides = {
        o.composio_tool_slug: o
        for o in db.query(ComposioActionOverride).filter_by(company_uuid=company_uuid).all()
    }
    return [_serialize(t, overrides.get(t.slug)) for t in tools]


@router.post("/composio_actions/upsert")
async def upsert_override(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    body = await request.json()
    slug = body.get("composio_tool_slug")
    if not slug:
        raise HTTPException(400, "composio_tool_slug required")

    override_data = body.get("override", {})
    override = db.query(ComposioActionOverride).filter_by(
        company_uuid=company_uuid, composio_tool_slug=slug
    ).first()

    if not override:
        override = ComposioActionOverride(company_uuid=company_uuid, composio_tool_slug=slug)
        db.add(override)

    for field in ["display_name", "description", "when_to_use", "enabled", "default_parameters", "hidden_parameters"]:
        if field in override_data:
            setattr(override, field, override_data[field])

    db.commit()
    db.refresh(override)
    return _override_json(override)


@router.delete("/composio_actions/{composio_tool_slug}", status_code=204)
async def delete_override(
    composio_tool_slug: str,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    override = db.query(ComposioActionOverride).filter_by(
        company_uuid=company_uuid, composio_tool_slug=composio_tool_slug
    ).first()
    if override:
        db.delete(override)
        db.commit()


def _serialize(tool: CustomTool, override: ComposioActionOverride) -> dict:
    app_name = tool.title.split(": ", 1)[0] if ": " in tool.title else tool.title
    return {
        "slug": tool.slug,
        "app_name": app_name,
        "original_title": tool.title,
        "original_description": tool.description,
        "param_schema": tool.param_schema or [],
        "base_enabled": tool.enabled,
        "has_override": override is not None,
        "override": _override_json(override) if override else None,
    }


def _override_json(o: ComposioActionOverride) -> dict:
    return {
        "display_name": o.display_name,
        "description": o.description,
        "when_to_use": o.when_to_use,
        "enabled": o.enabled,
        "default_parameters": o.default_parameters or {},
        "hidden_parameters": o.hidden_parameters or [],
    }

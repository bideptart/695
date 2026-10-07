from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from app.config.database import get_db
from app.middlewares.auth import get_current_user, get_company_uuid
from app.models.assistant import Assistant
from app.models.scenario import Scenario
from app.schemas.scenario import ScenarioCreate, ScenarioUpdate, ScenarioOut

router = APIRouter(tags=["scenarios"])


def _get_assistant(db: Session, company_uuid: str, assistant_id: int) -> Assistant:
    a = db.query(Assistant).filter_by(id=assistant_id, company_uuid=company_uuid).first()
    if not a:
        raise HTTPException(status_code=404, detail="Assistant not found")
    return a


def _get_scenario(db: Session, assistant_id: int, scenario_id: int) -> Scenario:
    s = db.query(Scenario).filter_by(id=scenario_id, assistant_id=assistant_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Scenario not found")
    return s


@router.get("/assistants/{assistant_id}/scenarios")
async def list_scenarios(
    assistant_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    _get_assistant(db, company_uuid, assistant_id)
    scenarios = (
        db.query(Scenario)
        .filter_by(assistant_id=assistant_id)
        .order_by(Scenario.created_at.desc())
        .all()
    )
    return {"data": [ScenarioOut.model_validate(s) for s in scenarios]}


@router.post("/assistants/{assistant_id}/scenarios", status_code=201)
async def create_scenario(
    assistant_id: int,
    body: ScenarioCreate,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    _get_assistant(db, company_uuid, assistant_id)
    s = Scenario(
        company_uuid=company_uuid,
        assistant_id=assistant_id,
        title=body.title,
        description=body.description,
        instruction=body.instruction,
        enabled=body.enabled,
        tools=body.tools or [],
    )
    db.add(s)
    db.commit()
    db.refresh(s)
    return ScenarioOut.model_validate(s)


@router.get("/assistants/{assistant_id}/scenarios/{scenario_id}")
async def get_scenario(
    assistant_id: int,
    scenario_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    _get_assistant(db, company_uuid, assistant_id)
    return ScenarioOut.model_validate(_get_scenario(db, assistant_id, scenario_id))


@router.put("/assistants/{assistant_id}/scenarios/{scenario_id}")
async def update_scenario(
    assistant_id: int,
    scenario_id: int,
    body: ScenarioUpdate,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    _get_assistant(db, company_uuid, assistant_id)
    s = _get_scenario(db, assistant_id, scenario_id)
    if body.title is not None:
        s.title = body.title
    if body.description is not None:
        s.description = body.description
    if body.instruction is not None:
        s.instruction = body.instruction
    if body.enabled is not None:
        s.enabled = body.enabled
    if body.tools is not None:
        s.tools = body.tools
    db.commit()
    db.refresh(s)
    return ScenarioOut.model_validate(s)


@router.delete("/assistants/{assistant_id}/scenarios/{scenario_id}", status_code=204)
async def delete_scenario(
    assistant_id: int,
    scenario_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    _get_assistant(db, company_uuid, assistant_id)
    s = _get_scenario(db, assistant_id, scenario_id)
    db.delete(s)
    db.commit()

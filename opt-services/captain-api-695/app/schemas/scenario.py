from pydantic import BaseModel
from typing import Optional
from datetime import datetime


class ScenarioCreate(BaseModel):
    title: str
    description: Optional[str] = None
    instruction: str
    enabled: bool = True
    tools: Optional[list] = None


class ScenarioUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    instruction: Optional[str] = None
    enabled: Optional[bool] = None
    tools: Optional[list] = None


class ScenarioOut(BaseModel):
    id: int
    company_uuid: str
    assistant_id: int
    title: str
    description: Optional[str] = None
    instruction: str
    enabled: bool
    tools: Optional[list] = None
    handoff_key: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}

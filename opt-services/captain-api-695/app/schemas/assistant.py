from pydantic import BaseModel
from typing import Optional, Any
from datetime import datetime


class AssistantCreate(BaseModel):
    name: str
    description: Optional[str] = None
    config: Optional[dict] = None
    guardrails: Optional[list] = None
    response_guidelines: Optional[list] = None


class AssistantUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    config: Optional[dict] = None
    guardrails: Optional[list] = None
    response_guidelines: Optional[list] = None


class AssistantOut(BaseModel):
    id: int
    uuid: str
    company_uuid: str
    name: str
    description: Optional[str] = None
    config: Optional[dict] = None
    guardrails: Optional[list] = None
    response_guidelines: Optional[list] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}

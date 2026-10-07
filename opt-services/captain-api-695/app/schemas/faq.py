from pydantic import BaseModel
from typing import Optional
from datetime import datetime


class FAQCreate(BaseModel):
    assistant_id: int
    question: str
    answer: str
    status: Optional[str] = "approved"


class FAQUpdate(BaseModel):
    question: Optional[str] = None
    answer: Optional[str] = None
    status: Optional[str] = None


class FAQOut(BaseModel):
    id: int
    company_uuid: str
    assistant_id: int
    question: str
    answer: str
    status: str
    edited: bool
    documentable_id: Optional[int] = None
    documentable_type: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}

    @classmethod
    def model_validate(cls, obj, **kwargs):
        return cls(
            id=obj.id,
            company_uuid=obj.company_uuid,
            assistant_id=obj.assistant_id,
            question=obj.question,
            answer=obj.answer,
            status=obj.status_label,
            edited=obj.edited,
            documentable_id=obj.documentable_id,
            documentable_type=obj.documentable_type,
            created_at=obj.created_at,
            updated_at=obj.updated_at,
        )

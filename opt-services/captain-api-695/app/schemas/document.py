from pydantic import BaseModel
from typing import Optional
from datetime import datetime


class DocumentOut(BaseModel):
    id: int
    company_uuid: str
    assistant_id: int
    name: Optional[str] = None
    external_link: str
    status: str
    sync_status: Optional[str] = None
    last_synced_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}

    @classmethod
    def model_validate(cls, obj, **kwargs):
        data = {
            "id": obj.id,
            "company_uuid": obj.company_uuid,
            "assistant_id": obj.assistant_id,
            "name": obj.name,
            "external_link": obj.external_link,
            "status": obj.status_label,
            "sync_status": obj.sync_status_label,
            "last_synced_at": obj.last_synced_at,
            "created_at": obj.created_at,
            "updated_at": obj.updated_at,
        }
        return cls(**data)

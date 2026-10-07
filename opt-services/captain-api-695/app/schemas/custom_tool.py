from pydantic import BaseModel
from typing import Optional, List, Any
from datetime import datetime

from app.models.custom_tool import mask_auth_config


class ParamSchema(BaseModel):
    name: str
    type: str = "string"
    description: str = ""
    required: bool = False


class CustomToolCreate(BaseModel):
    # Optional — the server generates one from the title when omitted.
    slug: Optional[str] = None
    title: str
    description: Optional[str] = None
    kind: str = "http"
    http_method: str = "GET"
    endpoint_url: Optional[str] = ""
    request_template: Optional[str] = None
    response_template: Optional[str] = None
    auth_type: str = "none"
    auth_config: Optional[dict] = None
    param_schema: Optional[List[dict]] = None
    output_schema: Optional[dict] = None
    config: Optional[dict] = None
    operation_type: Optional[int] = 0
    customer_facing: bool = False
    enabled: bool = True


class CustomToolUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    kind: Optional[str] = None
    http_method: Optional[str] = None
    endpoint_url: Optional[str] = None
    request_template: Optional[str] = None
    response_template: Optional[str] = None
    auth_type: Optional[str] = None
    auth_config: Optional[dict] = None
    param_schema: Optional[List[dict]] = None
    output_schema: Optional[dict] = None
    config: Optional[dict] = None
    operation_type: Optional[int] = None
    customer_facing: Optional[bool] = None
    enabled: Optional[bool] = None


class CustomToolOut(BaseModel):
    id: int
    company_uuid: str
    assistant_id: Optional[int] = None
    slug: str
    title: str
    description: Optional[str] = None
    kind: str
    http_method: str
    endpoint_url: Optional[str] = None
    request_template: Optional[str] = None
    response_template: Optional[str] = None
    auth_type: str
    auth_config: Optional[dict] = None
    param_schema: Optional[List[Any]] = None
    output_schema: Optional[dict] = None
    config: Optional[dict] = None
    operation_type: int
    customer_facing: bool
    enabled: bool
    tool_id: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}

    @classmethod
    def model_validate(cls, obj, **kwargs):
        return cls(
            id=obj.id,
            company_uuid=obj.company_uuid,
            assistant_id=obj.assistant_id,
            slug=obj.slug,
            title=obj.title,
            description=obj.description,
            kind=obj.kind,
            http_method=obj.http_method,
            endpoint_url=obj.endpoint_url,
            request_template=obj.request_template,
            response_template=obj.response_template,
            auth_type=obj.auth_type,
            # Secret is write-only over the API — reads get a masked copy.
            auth_config=mask_auth_config(obj.auth_type, obj.auth_config),
            param_schema=obj.param_schema,
            output_schema=obj.output_schema,
            config=obj.config,
            operation_type=obj.operation_type,
            customer_facing=obj.customer_facing,
            enabled=obj.enabled,
            tool_id=obj.tool_id,
            created_at=obj.created_at,
            updated_at=obj.updated_at,
        )

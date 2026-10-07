from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import Column, BigInteger, String, Boolean, Float, DateTime, Text
from sqlalchemy.orm import Session
from sqlalchemy.sql import func
from app.config.database import Base, get_db
from app.middlewares.auth import get_current_user, get_company_uuid
from app.config.settings import settings as app_settings

router = APIRouter(tags=["settings"])

AVAILABLE_MODELS = ["gpt-5.4", "gpt-5.4-mini", "gpt-4.1", "gpt-4.1-mini"]
DEFAULT_TEMPERATURE = 0.3


class CaptainEngineSettings(Base):
    __tablename__ = "captain_engine_settings"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False, unique=True, index=True)
    is_enabled = Column(Boolean, nullable=False, default=True)
    default_model_name = Column(String(100), nullable=True)
    default_temperature = Column(Float, nullable=True)
    # Platform-level switch owned by the Captain admin console; overrides is_enabled.
    admin_suspended = Column(Boolean, nullable=False, default=False, server_default="false")
    admin_suspended_reason = Column(Text, nullable=True)
    admin_suspended_at = Column(DateTime(timezone=True), nullable=True)
    admin_label = Column(String(255), nullable=True)
    admin_notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


def _get_or_create(db: Session, company_uuid: str) -> CaptainEngineSettings:
    row = db.query(CaptainEngineSettings).filter_by(company_uuid=company_uuid).first()
    if not row:
        row = CaptainEngineSettings(
            company_uuid=company_uuid,
            is_enabled=True,
            default_model_name=app_settings.openai_chat_model,
            default_temperature=DEFAULT_TEMPERATURE,
        )
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def _row_to_dict(row: CaptainEngineSettings) -> dict:
    return {
        "is_enabled": row.is_enabled,
        "default_model_name": row.default_model_name or app_settings.openai_chat_model,
        "default_temperature": row.default_temperature if row.default_temperature is not None else DEFAULT_TEMPERATURE,
        "available_models": AVAILABLE_MODELS,
        "admin_suspended": bool(row.admin_suspended),
        "admin_suspended_reason": row.admin_suspended_reason if row.admin_suspended else None,
    }


def get_engine_defaults(db: Session, company_uuid: str) -> dict:
    """The account's configured chat model and temperature.

    The Settings screen has written default_model_name and default_temperature
    all along, but nothing ever read them back, so both controls were inert —
    changing the model there did nothing at all. This is the read side.

    A stored model is honoured only if it is still one we offer: the field was
    never validated on write until now, so existing rows can hold anything, and
    an unknown model name would fail every completion for that company.
    """
    row = db.query(CaptainEngineSettings).filter_by(company_uuid=company_uuid).first()
    model = app_settings.openai_chat_model
    temperature = DEFAULT_TEMPERATURE
    if row:
        if row.default_model_name in AVAILABLE_MODELS:
            model = row.default_model_name
        if row.default_temperature is not None:
            temperature = float(row.default_temperature)
    return {"model": model, "temperature": temperature}


def is_captain_enabled(company_uuid: str) -> bool:
    """Fast check used by playground and widget endpoints."""
    from app.config.database import SessionLocal
    db = SessionLocal()
    try:
        row = db.query(CaptainEngineSettings).filter_by(company_uuid=company_uuid).first()
        return bool(row.is_enabled and not row.admin_suspended) if row else True
    except Exception:
        return True
    finally:
        db.close()


def is_company_suspended(company_uuid: str) -> bool:
    """Only the admin console's suspension, ignoring the tenant's own on/off switch."""
    from app.config.database import SessionLocal
    db = SessionLocal()
    try:
        row = db.query(CaptainEngineSettings.admin_suspended).filter_by(company_uuid=company_uuid).first()
        return bool(row and row[0])
    except Exception:
        return False
    finally:
        db.close()


def is_assistant_active(assistant_id) -> bool:
    """False when the admin console has suspended this assistant."""
    from app.config.database import SessionLocal
    from app.models.assistant import Assistant
    if not assistant_id:
        return True
    db = SessionLocal()
    try:
        row = db.query(Assistant.admin_suspended).filter(Assistant.id == assistant_id).first()
        return not (row and row[0])
    except Exception:
        return True
    finally:
        db.close()


@router.get("/settings")
async def get_settings(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    row = _get_or_create(db, company_uuid)
    return _row_to_dict(row)


@router.put("/settings")
async def update_settings(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    body = await request.json()
    row = _get_or_create(db, company_uuid)

    if "is_enabled" in body:
        row.is_enabled = bool(body["is_enabled"])
    # Validated because these are live now. While nothing read them back an
    # unusable value was harmless; today it would fail every completion for the
    # company, and the Settings screen is the only thing that writes them.
    if "default_model_name" in body:
        name = str(body["default_model_name"])
        if name not in AVAILABLE_MODELS:
            raise HTTPException(400, f"Unsupported model. Choose one of: {', '.join(AVAILABLE_MODELS)}")
        row.default_model_name = name
    if "default_temperature" in body:
        try:
            temp = float(body["default_temperature"])
        except (TypeError, ValueError):
            raise HTTPException(400, "default_temperature must be a number between 0 and 2")
        if not 0 <= temp <= 2:
            raise HTTPException(400, "default_temperature must be between 0 and 2")
        row.default_temperature = temp

    db.commit()
    db.refresh(row)
    return _row_to_dict(row)

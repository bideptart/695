import logging
import httpx
from app.workers.celery_app import celery_app
from app.config.database import SessionLocal
from app.config.settings import settings
from app.models.assistant import Assistant
from app.models.custom_tool import CustomTool

logger = logging.getLogger(__name__)

COMPOSIO_SERVICE_URL = settings.composio_service_url
INTERNAL_SECRET = settings.internal_service_secret
EXECUTE_URL = f"{COMPOSIO_SERVICE_URL}/actions/execute"


@celery_app.task(name="app.workers.composio_seed_worker.seed_composio_tools", bind=True, max_retries=2)
def seed_composio_tools(self, assistant_id: int, company_uuid: str):
    """
    Fetch Composio tool definitions for this assistant's active OAuth connections
    and create/update captain_custom_tools rows with slug composio_dynamic_*.
    Mirrors Floatchat's ComposioService::DynamicToolSeederService#seed!
    """
    db = SessionLocal()
    try:
        assistant = db.query(Assistant).filter_by(id=assistant_id, company_uuid=company_uuid).first()
        if not assistant:
            logger.warning(f"ComposioSeed: assistant {assistant_id} not found")
            return

        entity_id = assistant.composio_entity_id
        tools_data = _fetch_connected_tools(entity_id)

        if not tools_data:
            logger.info(f"ComposioSeed: no tools found for entity {entity_id}")
            return

        count = _upsert_tools(db, assistant, tools_data)
        _cleanup_stale_tools(db, assistant, tools_data)
        db.commit()

        from app.services.composio.assistant_tool_enabler import enable_all
        enable_all(assistant, db)

        _enqueue_verification_tool_selection(company_uuid, tools_data)

        logger.info(f"ComposioSeed: seeded {count} tools for assistant {assistant_id}")

    except Exception as e:
        db.rollback()
        logger.error(f"ComposioSeed failed for assistant {assistant_id}: {e}")
        raise self.retry(exc=e, countdown=60)
    finally:
        db.close()


@celery_app.task(name="app.workers.composio_seed_worker.seed_composio_toolkit", bind=True, max_retries=2)
def seed_composio_toolkit(self, assistant_id: int, company_uuid: str, toolkit_slug: str):
    """
    Seed tools for a single NO_AUTH toolkit (no OAuth connection required).
    Mirrors Floatchat's ComposioService::DynamicToolSeederService#seed_toolkit!
    """
    db = SessionLocal()
    try:
        assistant = db.query(Assistant).filter_by(id=assistant_id, company_uuid=company_uuid).first()
        if not assistant:
            logger.warning(f"ComposioSeedToolkit: assistant {assistant_id} not found")
            return

        tools_data = _fetch_toolkit_tools(toolkit_slug)
        if not tools_data:
            logger.info(f"ComposioSeedToolkit: no tools for toolkit {toolkit_slug}")
            return

        count = _upsert_tools(db, assistant, tools_data)
        db.commit()

        from app.services.composio.assistant_tool_enabler import enable_all
        enable_all(assistant, db)

        _enqueue_verification_tool_selection(company_uuid, tools_data)

        logger.info(f"ComposioSeedToolkit: seeded {count} tools for {toolkit_slug} on assistant {assistant_id}")

    except Exception as e:
        db.rollback()
        logger.error(f"ComposioSeedToolkit failed for {toolkit_slug}: {e}")
        raise self.retry(exc=e, countdown=60)
    finally:
        db.close()


def _fetch_connected_tools(entity_id: str) -> list:
    try:
        resp = httpx.get(
            f"{COMPOSIO_SERVICE_URL}/tools/connected",
            headers={"X-Internal-Secret": INTERNAL_SECRET},
            params={"entity_id": entity_id},
            timeout=30,
        )
        if resp.is_success:
            return resp.json() or []
        logger.warning(f"ComposioSeed fetch failed: {resp.status_code}")
        return []
    except Exception as e:
        logger.error(f"ComposioSeed fetch error: {e}")
        return []


def _fetch_toolkit_tools(toolkit_slug: str) -> list:
    try:
        resp = httpx.get(
            f"{COMPOSIO_SERVICE_URL}/tools/by-toolkit",
            headers={"X-Internal-Secret": INTERNAL_SECRET},
            params={"toolkit_slug": toolkit_slug},
            timeout=30,
        )
        if resp.is_success:
            return resp.json() or []
        logger.warning(f"ComposioSeedToolkit fetch failed: {resp.status_code} for {toolkit_slug}")
        return []
    except Exception as e:
        logger.error(f"ComposioSeedToolkit fetch error for {toolkit_slug}: {e}")
        return []


def _upsert_tools(db, assistant: Assistant, tools_data: list) -> int:
    count = 0
    for defn in tools_data:
        slug = f"composio_dynamic_{defn.get('slug', '').lower()}"
        if not slug or slug == "composio_dynamic_":
            continue

        ct = db.query(CustomTool).filter_by(assistant_id=assistant.id, slug=slug).first()
        if not ct:
            ct = CustomTool(company_uuid=assistant.company_uuid, assistant_id=assistant.id, slug=slug)
            db.add(ct)

        app_slug = defn.get("app_slug", "").lower()
        ct.assistant_id = assistant.id
        ct.title = f"{app_slug.capitalize()}: {defn.get('name', slug)}"
        ct.description = defn.get("description") or ""
        ct.kind = "composio"
        ct.http_method = "POST"
        ct.endpoint_url = EXECUTE_URL
        ct.request_template = _build_request_template(defn)
        # composio-service returns params as [{name, type, description, required}] directly
        ct.param_schema = defn.get("params", [])
        ct.output_schema = defn.get("output_schema") or {}
        ct.auth_type = "header"
        ct.auth_config = {"header_name": "X-Internal-Secret", "header_value": INTERNAL_SECRET}
        ct.enabled = True
        ct.operation_type = _classify_operation(defn.get("name", ""))
        ct.config = {}
        count += 1

    return count


def _cleanup_stale_tools(db, assistant: Assistant, tools_data: list):
    """Remove composio_dynamic_ tools for apps no longer connected."""
    active_slugs = {f"composio_dynamic_{d.get('slug', '').lower()}" for d in tools_data}
    stale = (
        db.query(CustomTool)
        .filter_by(assistant_id=assistant.id)
        .filter(CustomTool.slug.like("composio_dynamic_%"))
        .filter(CustomTool.slug.notin_(active_slugs))
        .all()
    )
    for tool in stale:
        db.delete(tool)


def _build_request_template(defn: dict) -> str:
    import json
    return json.dumps({
        "action": defn.get("slug", ""),
        "entity_id": "{{entity_id}}",
        "params": "{{params}}",
    })


# Simple classification — read operations don't mutate data.
READ_VERBS = {"get", "fetch", "list", "search", "find", "read", "retrieve", "show", "view"}

def _classify_operation(title: str) -> int:
    first_word = title.lower().split("_")[0] if "_" in title else title.lower().split()[0] if title else ""
    return 1 if first_word in READ_VERBS else 0  # 1=read, 0=write


def _enqueue_verification_tool_selection(company_uuid: str, tools_data: list):
    """Picking a verification-source tool involves an LLM call, so it must never
    run inline with seeding — seeding is awaited synchronously by the connect
    UI's "finishing setup" spinner. Mirrors Chatwoot's
    DynamicToolSeederService#enqueue_verification_tool_selection."""
    app_names = list({d.get("app_slug", "").lower() for d in tools_data if d.get("app_slug")})
    if not app_names:
        return
    select_verification_tool.delay(company_uuid, app_names)


@celery_app.task(name="app.workers.composio_seed_worker.select_verification_tool", bind=True, max_retries=1)
def select_verification_tool(self, company_uuid: str, app_names: list):
    """For each newly-seeded app with no verification tool picked yet, ask the LLM
    (or auto-pick if there's only one candidate) which of that app's seeded actions
    can look up a single record's own contact details from just an ID — used by
    orchestrator.py to verify a Standard/Secure tier record that has no email/phone
    of its own. Mirrors Chatwoot's Captain::VerificationToolSelectionJob."""
    from app.models.composio_app_verification_tool import ComposioAppVerificationTool
    from app.services.llm.verification_tool_selector_service import VerificationToolSelectorService

    db = SessionLocal()
    try:
        for app_name in set(app_names):
            if db.query(ComposioAppVerificationTool).filter_by(app_name=app_name).first():
                continue

            tool_defs = _composio_defs_for(db, company_uuid, app_name)
            if not tool_defs:
                continue

            slug = VerificationToolSelectorService(app_name, tool_defs).select()
            if not slug:
                continue

            db.add(ComposioAppVerificationTool(app_name=app_name, tool_slug=f"composio_dynamic_{slug.lower()}"))
            try:
                db.commit()
            except Exception:
                db.rollback()  # another worker picked this app's tool concurrently
    except Exception as e:
        logger.error(f"VerificationToolSelection failed: {e}")
    finally:
        db.close()


def _composio_defs_for(db, company_uuid: str, app_name: str) -> list:
    prefix = f"composio_dynamic_{app_name}"
    rows = (
        db.query(CustomTool)
        .filter(CustomTool.company_uuid == company_uuid)
        .filter((CustomTool.slug == prefix) | (CustomTool.slug.like(f"{prefix}_%")))
        .all()
    )
    return [
        {
            "slug": t.slug.replace("composio_dynamic_", "", 1),
            "name": t.title,
            "description": t.description,
            # composio-service doesn't currently return per-field output schemas,
            # so this is usually empty — the selector still works off name/description.
            "output_params": t.output_schema if isinstance(t.output_schema, list) else [],
        }
        for t in rows
    ]

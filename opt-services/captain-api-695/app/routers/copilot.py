from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from app.config.database import get_db
from app.middlewares.auth import get_current_user, get_company_uuid
from app.models.assistant import Assistant

router = APIRouter(tags=["copilot"])

# Copilot threads stored in-process dict for now; replace with DB model in production
_threads: dict = {}
_messages: dict = {}
_counter = [0]


def _new_id():
    _counter[0] += 1
    return _counter[0]


@router.get("/copilot/threads")
async def list_threads(
    request: Request,
    page: int = 1,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    user_id = getattr(request.state, "user_id", None)
    threads = [t for t in _threads.values() if t["company_uuid"] == company_uuid and t["user_id"] == str(user_id)]
    threads = sorted(threads, key=lambda t: t["created_at"], reverse=True)
    per_page = 5
    start = (page - 1) * per_page
    return {"data": threads[start:start + per_page], "meta": {"total_count": len(threads), "page": page}}


@router.post("/copilot/threads", status_code=201)
async def create_thread(
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    user_id = str(getattr(request.state, "user_id", ""))
    body = await request.json()
    message = body.get("message", "")
    assistant_id = body.get("assistant_id")
    conversation_id = body.get("conversation_id")

    if not message:
        raise HTTPException(400, "message required")
    if not assistant_id:
        raise HTTPException(400, "assistant_id required")

    assistant = db.query(Assistant).filter_by(id=assistant_id, company_uuid=company_uuid).first()
    if not assistant:
        raise HTTPException(404, "Assistant not found")

    from datetime import datetime
    thread_id = _new_id()
    thread = {
        "id": thread_id, "title": message[:100],
        "company_uuid": company_uuid, "user_id": user_id,
        "assistant_id": assistant_id, "created_at": datetime.utcnow().isoformat(),
    }
    _threads[thread_id] = thread
    _messages[thread_id] = [{"id": _new_id(), "role": "user", "content": message, "created_at": datetime.utcnow().isoformat()}]

    # Trigger async AI response
    from app.services.agent.orchestrator import AgentOrchestrator
    import asyncio
    async def _respond():
        orch = AgentOrchestrator(assistant_id=assistant_id, company_uuid=company_uuid, db=db)
        result = await orch.generate_response(message_history=[{"role": "user", "content": message}])
        _messages[thread_id].append({
            "id": _new_id(), "role": "assistant",
            "content": result.get("response", ""),
            "created_at": datetime.utcnow().isoformat(),
        })
    asyncio.create_task(_respond())

    return thread


@router.get("/copilot/threads/{thread_id}/messages")
async def list_messages(
    thread_id: int,
    request: Request,
    page: int = 1,
    _=Depends(get_current_user),
):
    msgs = _messages.get(thread_id, [])
    return {"data": msgs, "meta": {"total_count": len(msgs), "page": page}}


@router.post("/copilot/threads/{thread_id}/messages", status_code=201)
async def add_message(
    thread_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    company_uuid = get_company_uuid(request)
    body = await request.json()
    message = body.get("message", "")
    if not message:
        raise HTTPException(400, "message required")

    thread = _threads.get(thread_id)
    if not thread or thread["company_uuid"] != company_uuid:
        raise HTTPException(404, "Thread not found")

    from datetime import datetime
    user_msg = {"id": _new_id(), "role": "user", "content": message, "created_at": datetime.utcnow().isoformat()}
    _messages[thread_id].append(user_msg)

    history = [{"role": m["role"], "content": m["content"]} for m in _messages[thread_id]]
    from app.services.agent.orchestrator import AgentOrchestrator
    import asyncio
    async def _respond():
        orch = AgentOrchestrator(assistant_id=thread["assistant_id"], company_uuid=company_uuid, db=db)
        result = await orch.generate_response(message_history=history)
        _messages[thread_id].append({
            "id": _new_id(), "role": "assistant",
            "content": result.get("response", ""),
            "created_at": datetime.utcnow().isoformat(),
        })
    asyncio.create_task(_respond())
    return user_msg

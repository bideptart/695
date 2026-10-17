import logging
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.base import BaseHTTPMiddleware

from app.middlewares.logger import log_requests
from app.routers import (
    assistants,
    documents,
    faqs,
    scenarios,
    custom_tools,
    template_submissions,
    composio_actions,
    inboxes,
    copilot,
    copilot_assist,
    voice,
    voice_internal,
    health,
    settings,
    compat,
    conversation_assist,
    widget_public,
    admin,
    analytics_reports,
)
from app.middlewares.copilot_usage import CopilotUsageMiddleware

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s — %(message)s",
)

app = FastAPI(
    title="Captain AI Service",
    description="Captain AI backend for UCAAS platform.",
    version="1.0.0",
    docs_url="/docs",
    redoc_url=None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(BaseHTTPMiddleware, dispatch=log_requests)
# Counts Copilot requests after they are answered (analytics); never changes them.
app.add_middleware(CopilotUsageMiddleware)

PREFIX = "/api/captain"

app.include_router(health.router)
app.include_router(widget_public.router)
app.include_router(widget_public.root_router)
app.include_router(assistants.router,           prefix=PREFIX)
app.include_router(documents.router,            prefix=PREFIX)
app.include_router(faqs.router,                 prefix=PREFIX)
app.include_router(scenarios.router,            prefix=PREFIX)
app.include_router(custom_tools.router,         prefix=PREFIX)
app.include_router(template_submissions.router, prefix=PREFIX)
app.include_router(composio_actions.router,     prefix=PREFIX)
app.include_router(inboxes.router,              prefix=PREFIX)
app.include_router(copilot.router,              prefix=PREFIX)
app.include_router(voice.router,                prefix=PREFIX)
app.include_router(voice_internal.router,       prefix="/internal/captain")
app.include_router(settings.router,             prefix=PREFIX)
app.include_router(copilot_assist.router,       prefix=PREFIX)
app.include_router(conversation_assist.router,  prefix=PREFIX)
app.include_router(compat.router,               prefix=PREFIX)
app.include_router(admin.router,                prefix=PREFIX)
app.include_router(analytics_reports.router,    prefix=PREFIX)

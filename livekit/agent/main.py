"""
LiveKit voice agent health service.
Runs as a separate FastAPI process alongside the LiveKit worker (agent.py).
"""
import uvicorn
from fastapi import FastAPI

from config import settings
from core.auth import InternalAuthMiddleware
from core.errors import LiveKitServiceError, generic_error_handler, service_error_handler
from api.health import router as health_router
from api.test_session import router as test_session_router

app = FastAPI(
    title="FloatChat LiveKit Voice Service",
    description="Health and management API for the Captain voice agent worker.",
    version="1.0.0",
    docs_url="/docs",
    redoc_url=None,
)

app.add_middleware(InternalAuthMiddleware)
app.add_exception_handler(LiveKitServiceError, service_error_handler)
app.add_exception_handler(Exception, generic_error_handler)

app.include_router(health_router)
app.include_router(test_session_router)

if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host=settings.host,
        port=settings.port,
        reload=True,
    )

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from config import settings

PUBLIC_PATHS = {"/health"}


class InternalAuthMiddleware(BaseHTTPMiddleware):
    """Validates X-Internal-Secret header on all routes except PUBLIC_PATHS."""

    async def dispatch(self, request: Request, call_next):
        if request.url.path in PUBLIC_PATHS:
            return await call_next(request)

        provided = request.headers.get("x-internal-secret", "")
        if not provided or provided != settings.internal_service_secret:
            return JSONResponse(status_code=401, content={"error": "Unauthorized"})

        return await call_next(request)

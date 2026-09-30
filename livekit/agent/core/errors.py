from fastapi import Request
from fastapi.responses import JSONResponse


class LiveKitServiceError(Exception):
    def __init__(self, message: str, status_code: int = 500):
        self.message = message
        self.status_code = status_code
        super().__init__(message)


class CaptainContextError(LiveKitServiceError):
    def __init__(self, message: str = "Failed to fetch Captain context from Rails"):
        super().__init__(message, status_code=502)


class ComposioToolError(LiveKitServiceError):
    def __init__(self, message: str = "Composio tool call failed"):
        super().__init__(message, status_code=502)


class TTSProviderError(LiveKitServiceError):
    def __init__(self, message: str = "TTS provider unavailable"):
        super().__init__(message, status_code=503)


async def service_error_handler(request: Request, exc: LiveKitServiceError) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"error": exc.message})


async def generic_error_handler(request: Request, exc: Exception) -> JSONResponse:
    return JSONResponse(status_code=500, content={"error": "An unexpected error occurred"})

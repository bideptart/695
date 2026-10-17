"""Counts Copilot use without touching the Copilot endpoints themselves.

A plain ASGI wrapper: it lets the request run exactly as before, notes the
status code on the way out, and only after the response has been sent writes
one row to captain_copilot_usage_logs (in a worker thread, so the event loop
is never held). The company and the person come from what the endpoint's own
auth dependency resolved (`request.state`), never from anything the caller
sends, so a request that was not attributed to a company is not counted.
"""
from __future__ import annotations

import re
import time

import anyio

from app.services.analytics.usage_log import record_copilot

PREFIX = "/api/captain"

# (pattern, action, surface). Only POSTs are counted: each is one request a
# person made of Copilot. Paths the console calls but captain-api does not
# serve yet (rewrite, suggest-replies, chat-ask) are listed so that they are
# counted from the day they exist; until then they 404 before any company is
# resolved and nothing is written.
ROUTES = [
    (re.compile(r"^/widget-conversations/[^/]+/assist/suggest-reply$"), "suggest_reply", "inbox"),
    (re.compile(r"^/widget-conversations/[^/]+/assist/summary$"), "summary", "inbox"),
    (re.compile(r"^/copilot/ask$"), "ask", "phone"),
    (re.compile(r"^/copilot/recap$"), "recap", "phone"),
    (re.compile(r"^/copilot/threads$"), "chat", "admin"),
    (re.compile(r"^/copilot/threads/[^/]+/messages$"), "chat", "admin"),
    (re.compile(r"^/copilot/rewrite$"), "rewrite", "inbox"),
    (re.compile(r"^/copilot/suggest-replies$"), "suggest_replies", "inbox"),
    (re.compile(r"^/copilot/chat-ask$"), "chat_ask", "inbox"),
]


def _match(path: str):
    if not path.startswith(PREFIX):
        return None
    rest = path[len(PREFIX):]
    for pattern, action, surface in ROUTES:
        if pattern.match(rest):
            return action, surface
    return None


class CopilotUsageMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http" or scope.get("method") != "POST":
            await self.app(scope, receive, send)
            return
        hit = _match(scope.get("path") or "")
        if not hit:
            await self.app(scope, receive, send)
            return

        started = time.monotonic()
        status = {"code": 500}

        async def send_wrapper(message):
            if message.get("type") == "http.response.start":
                status["code"] = int(message.get("status") or 500)
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            try:
                state = scope.get("state") or {}
                company_uuid = state.get("company_uuid")
                if company_uuid:
                    await anyio.to_thread.run_sync(
                        record_copilot,
                        company_uuid,
                        state.get("user_id"),
                        hit[0],
                        hit[1],
                        status["code"],
                        int((time.monotonic() - started) * 1000),
                    )
            except Exception:  # noqa: BLE001
                pass

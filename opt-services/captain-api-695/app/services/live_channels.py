"""Live delivery to open sockets — the widget's visitor and the agent console.

Both sides used to learn about a new message by asking for it: the widget ran a
`GET /messages` every four seconds per open chat, the console a list poll every
eight seconds per open browser tab, whether or not anything had happened. This
holds those sockets instead and pushes.

A *channel* is just a string naming who should hear an event:

    conversation:<id>   the visitor(s) on one widget chat
    company:<uuid>      the agents signed in to one company's console

Sockets carry metadata (`meta`) recorded at registration, and `push` takes an
optional predicate over it. That is what lets the console channel stay
company-wide while still honouring per-inbox collaborator lists: the caller
passes the same `_visible_to_agent` rule the HTTP list endpoint applies, so a
push can never reveal a conversation the agent could not have fetched.

SCOPE — read this before adding a second captain-api instance.

The registry below is in-process. captain-api runs as a single pm2 fork today,
so every socket and every reply are handled by the same process and a direct
push is correct. Run two instances and it silently half-works: a reply handled
by instance A never reaches someone holding a socket on instance B. The fix at
that point is to publish on NATS (the bus is already here — see
copilot/suggestion_publisher.py) and have each instance push to its own
sockets. Until then this is deliberately the simpler thing.

Both clients keep their poll as a fallback, so a dropped push costs latency,
not the message.
"""
from __future__ import annotations

import asyncio
import logging
from collections import defaultdict
from typing import Any, Callable, Optional

logger = logging.getLogger(__name__)

# channel -> {socket: meta}. A channel legitimately holds more than one socket:
# a visitor with two tabs open, or every agent signed in to a company.
_channels: dict[str, dict[Any, dict]] = defaultdict(dict)
_lock = asyncio.Lock()


def conversation_channel(conversation_id: Any) -> str:
    """The visitor(s) watching one widget chat."""
    return f"conversation:{conversation_id}"


def company_channel(company_uuid: Any) -> str:
    """The agents watching one company's console."""
    return f"company:{company_uuid}"


async def register(channel: str, ws: Any, meta: Optional[dict] = None) -> None:
    async with _lock:
        _channels[channel][ws] = dict(meta or {})


async def unregister(channel: str, ws: Any) -> None:
    async with _lock:
        room = _channels.get(channel)
        if not room:
            return
        room.pop(ws, None)
        if not room:
            _channels.pop(channel, None)


async def push(
    channel: str,
    event: dict,
    predicate: Optional[Callable[[dict], bool]] = None,
) -> int:
    """Send one event to every socket on `channel`. Returns how many got it.

    `predicate` is called with each socket's `meta` and decides whether that
    socket may see this event. It is the caller's job to pass the same rule the
    equivalent HTTP endpoint enforces — a channel is a delivery address, not a
    permission.

    Never raises: the caller has already committed the thing being announced, so
    a delivery failure must not turn a stored message into a failed request. A
    socket that errors is dropped — the client reconnects, and the poll covers
    the gap in the meantime.
    """
    async with _lock:
        targets = list(_channels.get(channel, {}).items())
    if not targets:
        return 0

    sent = 0
    dead = []
    for ws, meta in targets:
        if predicate is not None:
            try:
                if not predicate(meta):
                    continue
            except Exception:
                # A rule that cannot be evaluated withholds the event. Failing
                # open here would be a disclosure, not a dropped notification.
                logger.exception("live_channels: visibility rule failed on %s", channel)
                continue
        try:
            await ws.send_json(event)
            sent += 1
        except Exception:
            dead.append(ws)

    for ws in dead:
        await unregister(channel, ws)
    if dead:
        logger.info("live_channels: dropped %s dead socket(s) on %s", len(dead), channel)
    return sent


async def safe_close(ws: Any, code: int, reason: str = "") -> None:
    """Close a socket that may already be gone.

    Refusing a connection and the client giving up on it are the same moment
    often enough that this must not raise. Closing an already-closed socket
    throws, and an exception escaping a websocket handler is an error in the
    log for something entirely normal — a visitor who closed the tab while the
    handshake was still being checked.
    """
    try:
        await ws.close(code=code, reason=reason)
    except Exception:
        logger.debug("live_channels: close on an already-closed socket", exc_info=True)


def connection_count(channel: Optional[str] = None) -> int:
    """Open sockets overall, or on one channel. For logging and health checks."""
    if channel is not None:
        return len(_channels.get(channel, {}))
    return sum(len(v) for v in _channels.values())

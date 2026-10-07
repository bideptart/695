"""Copilot worker — follows a live call and coaches the agent on it.

    esl-manager  --(NATS socket.emitRoom, emitter="transcript")-->  [this]
                                     |                                |
                                     |                                v
                                     |                        store the turn,
                                     |                        then think about
                                     |                        the call so far
                                     |                                |
                                     |          (emitter="copilot.suggestion")
                                     |                                |
                                     +----------------------------> socket-api --> browser
                                                                      ^            (cards)
                                                                      |
                                                     the live transcript itself

Both jobs live in one process deliberately. The brain is triggered by a turn
that has just been committed, not by its own subscription: it therefore never
reasons about a line that failed to store, and there is no second queue group
to get wrong — sharing this one would make NATS split the transcript between
the two jobs, each seeing about half of the conversation.

socket-api subscribes to `socket.>` with no queue group, so subscribing here
takes nothing away from it: both receive every message. This worker uses its
own queue group, which also means several replicas share the load rather than
each doing the same work.

esl-manager publishes with `nc.request()` (request/reply, 2s timeout) and takes
the first reply it gets. We deliberately do NOT reply — socket-api's reply is
the one that matters, and answering first would only rob it of that.

Run it with:

    python -m app.workers.copilot_transcript_worker
"""
from __future__ import annotations

import asyncio
import json
import logging
import signal
import time
from dataclasses import dataclass, field

from nats.aio.client import Client as NATS

from app.config.database import SessionLocal
from app.config.settings import settings
from app.models import CopilotCall
from app.services.identity_service import company_uuid_for_domain
from app.services.copilot.suggestion_publisher import publish_suggestions
from app.services.copilot.suggestion_service import (
    MIN_TURNS_FOR_SUGGESTIONS,
    build_suggestions,
    to_socket_payload,
)
from app.services.copilot.transcript_ingest_service import (
    ingest_transcript_event,
    is_transcript_event,
    latest_seq,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s — %(message)s",
)
logger = logging.getLogger("copilot.transcript_worker")

_shutdown = asyncio.Event()


@dataclass
class _CallPace:
    """How recently the copilot thought about one call, so it does not spiral.

    A transcript line arrives every few seconds. Thinking on each one would
    mean dozens of model calls per call, for a panel the agent glances at
    between sentences — so a run has to earn its place by both a quiet period
    and some new conversation.
    """

    last_run_at: float = 0.0
    seq_at_last_run: int = -1
    running: bool = False
    last_seen_at: float = field(default_factory=time.monotonic)


_pace: dict[str, _CallPace] = {}

# Thinking runs as a detached task, and the event loop keeps only a weak
# reference to one — so without a strong reference of our own a task can be
# garbage collected part-way through, losing a card with no error anywhere.
# Also lets shutdown wait for work already in flight.
_thinking: set[asyncio.Task] = set()

# Calls end but their pacing entries would not, so the map is trimmed rather
# than left to grow for the life of the process.
_PACE_MAX = 2000
_PACE_IDLE_SECONDS = 3600


def _trim_pace(now: float) -> None:
    if len(_pace) <= _PACE_MAX:
        return
    stale = [
        k for k, v in _pace.items()
        if not v.running and now - v.last_seen_at > _PACE_IDLE_SECONDS
    ]
    for k in stale:
        _pace.pop(k, None)
    if stale:
        logger.info("dropped %s idle pacing entries", len(stale))


def _company_for(event: dict) -> str | None:
    """Which company this transcript belongs to, from the domain on the event.

    A transcript event names the FreeSWITCH domain the call ran on and nothing
    else about the tenant, so this is the only attribution available — and
    without it a line cannot be filed. Resolution is cached, and the call row is
    created once, so this is not a lookup per line in practice.
    """
    domain = str((event.get("payload") or {}).get("domain") or "").strip()
    if not domain:
        return None
    return company_uuid_for_domain(domain)


def _handle_event(event: dict) -> tuple[str, int, str] | None:
    """Persist one event on its own session.

    Returns (sip_call_id, highest seq on the call, company) for a stored turn
    so the caller can decide whether to think about the call, or None if
    nothing was stored.

    The call's highest seq, not the seq of the turn just written: a re-sent
    line updates its original row in place and hands back that row's old seq.
    See `latest_seq`.

    A bad line must never take the subscriber down, so failures are logged and
    swallowed — the next transcript line still gets through.
    """
    company_uuid = _company_for(event)
    if not company_uuid:
        # Refused rather than filed under a guess: an unattributable line in a
        # shared store is how one tenant ends up reading another's calls.
        logger.warning(
            "dropping transcript for unresolvable domain=%r",
            (event.get("payload") or {}).get("domain"),
        )
        return None

    db = SessionLocal()
    try:
        turn = ingest_transcript_event(db, event, company_uuid)
        if turn is None:
            return None
        logger.info(
            "stored turn call=%s seq=%s speaker=%s chars=%s",
            turn.sip_call_id, turn.seq, turn.speaker, len(turn.text or ""),
        )
        return turn.sip_call_id, latest_seq(db, turn.sip_call_id), company_uuid
    except Exception:
        db.rollback()
        logger.exception("failed to ingest transcript event")
        return None
    finally:
        db.close()


def _think(sip_call_id: str, company_uuid: str) -> tuple[bool, str, list[dict]]:
    """Run the brain for one call on its own session.

    Returns (consulted, socket_id, payloads). Everything is read out of the
    ORM here, while the session is open, because the push happens back on the
    event loop after this returns.
    """
    db = SessionLocal()
    try:
        consulted, rows = build_suggestions(db, sip_call_id, company_uuid)
        if not rows:
            return consulted, "", []
        payloads = [to_socket_payload(r) for r in rows]
        call = (
            db.query(CopilotCall)
            .filter(
                CopilotCall.sip_call_id == sip_call_id,
                CopilotCall.company_uuid == company_uuid,
            )
            .first()
        )
        return consulted, (call.socket_id or "" if call else ""), payloads
    except Exception:
        db.rollback()
        logger.exception("copilot brain failed for %s", sip_call_id)
        return True, "", []
    finally:
        db.close()


async def _maybe_think(
    nc: NATS, sip_call_id: str, seq: int, company_uuid: str
) -> None:
    """Think about this call, if it is due.

    Skipping is the normal outcome and is not logged at info: most transcript
    lines arrive inside the quiet period of the line before them.
    """
    now = time.monotonic()
    pace = _pace.get(sip_call_id)
    if pace is None:
        pace = _pace[sip_call_id] = _CallPace()
        _trim_pace(now)
    pace.last_seen_at = now

    if pace.running:
        return
    # seq is 0-based, so this is the turn count. Checked before the cooldown
    # is spent: an attempt made too early in the call would otherwise consume
    # the window and leave the rest of the call unexamined.
    if seq + 1 < MIN_TURNS_FOR_SUGGESTIONS:
        return
    if seq - pace.seq_at_last_run < settings.copilot_suggest_min_new_turns:
        return
    if pace.last_run_at and now - pace.last_run_at < settings.copilot_suggest_min_seconds:
        return

    pace.running = True
    consulted = False
    try:
        consulted, socket_id, payloads = await asyncio.to_thread(
            _think, sip_call_id, company_uuid
        )
        if payloads:
            await publish_suggestions(nc, sip_call_id, socket_id, payloads)
    finally:
        pace.running = False
        if consulted:
            # A real attempt, including one the model answered with silence:
            # a call it has no opinion about must not be re-put to it on every
            # line. A run that stopped before asking anything is not recorded,
            # so the next line can try again.
            pace.last_run_at = time.monotonic()
            pace.seq_at_last_run = seq


async def run() -> None:
    nc = NATS()

    async def on_error(e):
        logger.warning("nats error: %s", e)

    await nc.connect(
        servers=[settings.nats_url],
        name="captain-copilot-transcript",
        error_cb=on_error,
        max_reconnect_attempts=-1,   # keep trying; the bus may restart
        reconnect_time_wait=2,
    )
    logger.info("connected to %s", settings.nats_url)

    async def on_message(msg):
        try:
            event = json.loads(msg.data.decode())
        except Exception:
            logger.warning("undecodable message on %s", msg.subject)
            return

        # Cheap filter first: most traffic on this subject is not transcripts.
        # This is also what stops the worker from reading its own suggestions:
        # they go out on the same subject, and are rejected here because their
        # emitter is `copilot.suggestion` rather than `transcript`.
        if not is_transcript_event(event):
            return

        # The DB call is blocking, so keep it off the event loop.
        stored = await asyncio.to_thread(_handle_event, event)
        if stored is None:
            return

        sip_call_id, seq, company_uuid = stored
        # Not awaited: thinking takes seconds, and holding the subscriber
        # callback that long would back up the transcript behind it. The task
        # is kept in a set until it finishes — see `_thinking`.
        task = asyncio.create_task(_maybe_think(nc, sip_call_id, seq, company_uuid))
        _thinking.add(task)
        task.add_done_callback(_thinking.discard)

    await nc.subscribe(
        settings.nats_socket_subject,
        queue=settings.nats_queue_group,
        cb=on_message,
    )
    logger.info(
        "subscribed subject=%s queue=%s",
        settings.nats_socket_subject, settings.nats_queue_group,
    )

    logger.info(
        "brain paced at >=%ss and >=%s new turns per call",
        settings.copilot_suggest_min_seconds,
        settings.copilot_suggest_min_new_turns,
    )

    await _shutdown.wait()

    # Let a card that is mid-flight finish rather than dropping it on the way
    # out. Bounded, because publishing already has its own 2s timeout.
    if _thinking:
        logger.info("waiting for %s in-flight suggestion run(s)", len(_thinking))
        await asyncio.wait(set(_thinking), timeout=10)

    await nc.drain()
    logger.info("shut down cleanly")


def main() -> None:
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, _shutdown.set)
        except NotImplementedError:
            pass

    try:
        loop.run_until_complete(run())
    finally:
        loop.close()


if __name__ == "__main__":
    main()

"""Getting a finished card onto the agent's screen.

    [brain] --(NATS socket.emitRoom, emitter="copilot.suggestion")--> socket-api
                                                                          |
                                                                          v
                                                                       browser

socket-api subscribes to `socket.>` and relays blindly: it reads
`{ socketId, room, emitter, payload }` and does `io.to(room || socketId).emit(
emitter, payload)` (src/controllers/NatsController.ts). So a card reaches the
console with no change to socket-api and no new endpoint — we borrow the exact
route the live transcript already travels.

`socketId` is echoed from the call row rather than rebuilt, because it was
recorded from the transcript events for this very call. Rebuilding it here
would mean re-deriving the room-naming rule of another service and being
silently wrong the day it changes.

WHICH SOCKET: the console currently listens for `copilot.suggestion` on
`dialpadAiSocket` (the external AI service, VITE_AI_SOCKET_URL), not on the
notification socket this publishes to. That choice is still open with the
team, which is why every transport detail is confined to this one function:
switching to the other socket changes this file and the listener in
copilot-client.ts, and nothing else. Publishing here is the recommendation
because the transcript this reasons about already arrives this way, so there
is one less service to run and one less place for the two to disagree.
"""
from __future__ import annotations

import json
import logging

from nats.aio.client import Client as NATS

from app.config.settings import settings

logger = logging.getLogger(__name__)

SUGGESTION_EMITTER = "copilot.suggestion"


async def publish_suggestions(
    nc: NATS, sip_call_id: str, socket_id: str, payloads: list[dict]
) -> int:
    """Push each card to the agent on this call. Returns how many were sent.

    Takes finished payloads rather than model rows on purpose: the brain runs
    on a worker thread and its database session is closed before the push
    happens, so anything still attached to that session would raise here.

    A card is stored before it gets here, so a failure to publish costs the
    live nudge, not the record — hence a warning rather than a raise. There is
    no retry: by the time one landed the conversation would have moved on.
    """
    if not payloads:
        return 0

    if not socket_id:
        # No socket means no transcript event ever carried one, which in turn
        # means this call is not on anybody's screen.
        logger.warning(
            "copilot: %s card(s) stored for %s but no socket_id to push to",
            len(payloads), sip_call_id,
        )
        return 0

    sent = 0
    for payload in payloads:
        event = {
            "socketId": socket_id,
            "room": None,
            "emitter": SUGGESTION_EMITTER,
            "payload": payload,
        }
        try:
            # request/reply, like esl-manager: socket-api answers "Handled",
            # so a timeout is real evidence that nothing relayed the card.
            await nc.request(
                settings.nats_socket_subject,
                json.dumps(event).encode(),
                timeout=2,
            )
            sent += 1
        except Exception as exc:
            logger.warning(
                "copilot: card %s for %s was not relayed (%s: %s)",
                payload.get("id"), sip_call_id, type(exc).__name__, exc,
            )

    if sent:
        logger.info(
            "copilot: pushed %s card(s) for %s to socket=%s",
            sent, sip_call_id, socket_id,
        )
    return sent

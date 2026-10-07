"""Joins this box's NATS to the fleet's, for the two transcript subjects only.

socket-api is configured against the fleet bus, esl-manager against this box's
local one, so the two halves of the transcript pipeline never meet:

    browser --> socket-api --(fleet bus)--> transcript.request --> nobody
    esl-manager listens for transcript.request on the local bus --> nothing ever arrives

Pointing esl-manager at the fleet bus would fix that and break more: it uses a
single connection for every subject, and its `callfsevents` handler runs
hangup / transfer / merge against whatever uuid a message carries, with no
check that the channel belongs to this box. On the fleet bus it would act on
the whole fleet's call events.

So this bridge carries exactly two subjects, one each way, and nothing else:

    fleet   transcript.request  --> local    (esl-manager starts transcribing)
    local   socket.emitRoom     --> fleet    (socket-api pushes lines and
                                              copilot cards to the browser)

Transcript requests for calls on other boxes still arrive here, and all three
types are harmless. `startTrans` and `restartTrans` both look the call up in
this box's own store and give up when it is not there. `stopTrans` does not:
it sends `uuid_audio_stream <uuid> pause` for whatever uuid the message names.
That uuid is a FreeSWITCH v4 uuid, so it cannot name a local channel belonging
to a different call — FreeSWITCH answers `-ERR No such channel` and nothing
local is touched.

`socket.emitRoom` is request/reply — esl-manager waits 2s for socket-api's
answer — so the outbound leg forwards the request and passes the real reply
back, rather than publishing and leaving the caller to time out.

Set `nats_bridge_remote_url` to enable. Run it with:

    python -m app.workers.nats_bridge_worker
"""
from __future__ import annotations

import asyncio
import logging
import signal

from nats.aio.client import Client as NATS

from app.config.settings import settings

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s — %(message)s",
)
logger = logging.getLogger("copilot.nats_bridge")

_shutdown = asyncio.Event()

# Mirrors what socket-api answers a socket.emitRoom request with, so that a
# caller cannot tell a bridge failure from a socket-api failure.
_FAILED_REPLY = b'{"error":true,"message":"Bridge to fleet bus failed"}'


async def _connect(url: str, name: str):
    """Connect, or return None if shutdown is asked for first.

    nats-py retries the initial connection itself, which is what we want: a
    deploy must not depend on either bus being up at that instant. But it
    retries with the event loop parked inside `connect()`, where a SIGTERM
    would go unnoticed until the bus came back — so race the two and let the
    signal win, rather than leaving pm2 to SIGKILL us on every restart that
    lands during an outage.
    """
    nc = NATS()

    async def on_error(e):
        logger.warning("%s: nats error: %s", name, e)

    connecting = asyncio.ensure_future(
        nc.connect(
            servers=[url],
            name=name,
            error_cb=on_error,
            max_reconnect_attempts=-1,   # keep trying; either bus may restart
            reconnect_time_wait=2,
        )
    )
    stopping = asyncio.ensure_future(_shutdown.wait())
    await asyncio.wait({connecting, stopping}, return_when=asyncio.FIRST_COMPLETED)

    if connecting.done():
        stopping.cancel()
        await connecting          # surface a genuine failure rather than hide it
        logger.info("%s: connected to %s", name, url)
        return nc

    connecting.cancel()
    logger.info("%s: shutting down before %s came up", name, url)
    return None


async def run() -> None:
    remote_url = (settings.nats_bridge_remote_url or "").strip()
    if not remote_url:
        # Park rather than return. deploy.sh starts this under pm2
        # unconditionally, and pm2 restarts a process that exits cleanly just
        # as it does one that crashes — returning here would turn "disabled"
        # into a restart loop on any box that has not set the variable.
        logger.info("nats_bridge_remote_url is unset; bridge disabled, idling")
        await _shutdown.wait()
        return

    local = await _connect(settings.nats_url, "captain-bridge-local")
    if local is None:
        return
    remote = await _connect(remote_url, "captain-bridge-fleet")
    if remote is None:
        await local.close()
        return

    async def inbound(msg):
        """Fleet transcript.request -> local, so esl-manager sees it."""
        try:
            await local.publish(settings.nats_bridge_request_subject, msg.data)
        except Exception as exc:
            logger.warning("inbound forward failed: %s", exc)

    async def outbound(msg):
        """Local socket.emitRoom -> fleet, carrying socket-api's reply back."""
        reply = _FAILED_REPLY
        try:
            answer = await remote.request(
                settings.nats_socket_subject,
                msg.data,
                timeout=settings.nats_bridge_timeout_seconds,
            )
            reply = answer.data
        except Exception as exc:
            # The line is already stored by the copilot worker; losing the
            # push to the browser costs a live update, not the transcript.
            logger.warning("outbound forward failed: %s", exc)

        if msg.reply:
            try:
                await local.publish(msg.reply, reply)
            except Exception as exc:
                logger.warning("outbound reply failed: %s", exc)

    # Deliberately no queue group inbound, unlike outbound below. Both legs of
    # a second box's bridge would join this same fleet bus, and a shared group
    # there would hand each transcript.request to only one of them — so the
    # other box would never hear about its own call. Outbound is queued because
    # each bridge has its own local bus, where replicas genuinely should share.
    await remote.subscribe(
        settings.nats_bridge_request_subject,
        cb=inbound,
    )
    # Queued: a second copy on this same local bus shares the traffic instead of
    # sending every message to the fleet twice. The copilot worker's own group
    # is separate, so both still see every line.
    await local.subscribe(
        settings.nats_socket_subject,
        queue=settings.nats_bridge_queue_group,
        cb=outbound,
    )
    logger.info(
        "bridging fleet:%s -> local, and local:%s -> fleet (queue=%s)",
        settings.nats_bridge_request_subject,
        settings.nats_socket_subject,
        settings.nats_bridge_queue_group,
    )

    await _shutdown.wait()
    await local.drain()
    await remote.drain()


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

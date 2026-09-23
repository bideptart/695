"""Handoff behaviour: a caller is never left in silence waiting for a transfer that is not coming."""
import asyncio
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import agent  # noqa: E402

agent.SIP_BYE_TIMEOUT = 0.5


class Handle:
    def __init__(self, text, log):
        self.text, self.log = text, log

    def interrupt(self, force=False):
        self.log.append(("interrupt", self.text))

    def __await__(self):
        async def done():
            return self
        return done().__await__()


class Session:
    def __init__(self):
        self.log = []

    def interrupt(self):
        self.log.append(("interrupt-ai",))

    def say(self, text, **kw):
        self.log.append(("say", text))
        return Handle(text, self.log)


class Room:
    name = "room-1"

    def __init__(self):
        self.disconnected = False

    async def disconnect(self):
        self.disconnected = True


class Captain:
    def __init__(self, result):
        self.result, self.calls = result, 0

    async def freeswitch_transfer(self, **kw):
        self.calls += 1
        if isinstance(self.result, Exception):
            raise self.result
        return self.result


def run(*, transfer_number, freeswitch_uuid, result=True, bye=False):
    session, room, captain, sip = Session(), Room(), Captain(result), asyncio.Event()
    if bye:
        sip.set()
    t = time.monotonic()
    asyncio.run(agent._hand_over(session=session, captain=captain, room=room, sip_disconnected=sip,
                                 freeswitch_uuid=freeswitch_uuid, transfer_number=transfer_number,
                                 conversation_id=7, company_uuid="c"))
    said = [e[1] for e in session.log if e[0] == "say"]
    return said, room.disconnected, captain.calls, time.monotonic() - t


HOLD = "Your call is being connected, please hold."


def test_no_transfer_number_apologises_without_hold_or_wait():
    said, hung_up, calls, took = run(transfer_number="", freeswitch_uuid="fs-1")
    assert said == [agent.SORRY_NO_TRANSFER] and hung_up and calls == 0 and took < 0.2


def test_no_freeswitch_uuid_apologises_without_hold_or_wait():
    said, hung_up, calls, took = run(transfer_number="+15550100", freeswitch_uuid="")
    assert said == [agent.SORRY_NO_TRANSFER] and hung_up and calls == 0 and took < 0.2


def test_failed_transfer_stops_hold_and_apologises_without_wait():
    said, hung_up, calls, took = run(transfer_number="+15550100", freeswitch_uuid="fs-1", result=False)
    assert said == [HOLD, agent.SORRY_NO_TRANSFER] and hung_up and calls == 1 and took < 0.2


def test_transfer_exception_apologises_without_wait():
    said, hung_up, calls, took = run(transfer_number="+15550100", freeswitch_uuid="fs-1", result=RuntimeError("esl down"))
    assert said == [HOLD, agent.SORRY_NO_TRANSFER] and hung_up and calls == 1 and took < 0.2


def test_successful_transfer_holds_and_waits_for_bye():
    said, hung_up, calls, took = run(transfer_number="+15550100", freeswitch_uuid="fs-1", bye=True)
    assert said == [HOLD] and hung_up and calls == 1 and took < 0.2


def test_successful_transfer_without_bye_waits_for_the_safety_timeout():
    said, hung_up, calls, took = run(transfer_number="+15550100", freeswitch_uuid="fs-1")
    assert said == [HOLD] and hung_up and calls == 1 and took >= 0.5

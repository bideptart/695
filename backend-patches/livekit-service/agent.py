"""
Captain Voice Agent — LiveKit worker.

Pipeline per call:
  FreeSWITCH SIP → LiveKit Cloud SIP trunk → Silero VAD → Deepgram STT → OpenAI LLM → Cartesia TTS
                                                                          ↓
                                                          Captain KB (faq_lookup via captain-api)
                                                          Composio tools (via Composio sidecar)
                                                          Human handoff (via FreeSWITCH ESL uuid_transfer)

Run in dev:    python agent.py dev
Run in prod:   python agent.py start
"""
import asyncio
import json
import logging
import time
from typing import Annotated

from livekit import api as lk_api
from livekit.protocol import egress as egress_proto
from livekit.agents import (
    Agent,
    AgentSession,
    JobContext,
    JobProcess,
    WorkerOptions,
    cli,
    function_tool,
    inference,
)
from livekit.plugins import silero
from config import settings
from services.captain_client import CaptainClient

logger = logging.getLogger(__name__)


class CaptainVoiceAgent(Agent):
    """
    Voice agent wired to Captain's knowledge base, Composio tool suite,
    and the human handoff system.

    One instance is created per phone call (LiveKit job dispatch).
    The entrypoint passes a handoff_event; setting it causes the entrypoint
    to disconnect the agent from the room so Twilio routes the caller to a human.
    """

    def __init__(
        self,
        *,
        instructions: str,
        assistant_id: int,
        company_uuid: str,
        conversation_id: int,
        captain: CaptainClient,
        handoff_event: asyncio.Event,
        end_call_event: asyncio.Event,
    ):
        super().__init__(instructions=instructions)
        self._assistant_id   = assistant_id
        self._company_uuid     = company_uuid
        self._conversation_id = conversation_id
        self._captain         = captain
        self._handoff_event   = handoff_event
        self._end_call_event  = end_call_event

    # ------------------------------------------------------------------
    # Knowledge base
    # ------------------------------------------------------------------

    @function_tool
    async def faq_lookup(
        self,
        query: Annotated[str, "The caller's question or topic to search in the knowledge base"],
    ) -> str:
        """
        Search the knowledge base for answers to the caller's question.
        Always call this before answering product, policy, pricing, or support questions.
        """
        await self.session.say("Let me check that for you.", add_to_chat_ctx=False)
        return await self._captain.faq_search(
            query=query,
            assistant_id=self._assistant_id,
            company_uuid=self._company_uuid,
            conversation_id=self._conversation_id,
        )

    # ------------------------------------------------------------------
    # Composio business data
    # ------------------------------------------------------------------

    @function_tool
    async def fetch_business_data(
        self,
        action: Annotated[
            str,
            "The Composio action slug, e.g. HUBSPOT_GET_CONTACT, GMAIL_FETCH_EMAILS",
        ],
        params_json: Annotated[
            str,
            "JSON-encoded parameters for the action, e.g. '{\"email\": \"user@example.com\"}'",
        ],
    ) -> str:
        """
        Fetch real-time data from a connected business app (CRM, email, calendar, accounting).
        Use this when the caller asks about their account details, orders, invoices, or any live data.
        """
        await self.session.say("Looking that up for you now.", add_to_chat_ctx=False)
        try:
            params = json.loads(params_json) if params_json else {}
        except json.JSONDecodeError:
            return "Could not parse the parameters — please try again."

        try:
            result = await self._captain.execute_tool(
                action_slug=action,
                tool_params=params,
                assistant_id=self._assistant_id,
                company_uuid=self._company_uuid,
                conversation_id=self._conversation_id,
            )
        except RuntimeError:
            # Captain client was closed (call ended while this tool was in-flight).
            return "Sorry, the request could not be completed."
        return json.dumps(result)

    # ------------------------------------------------------------------
    # Security / OTP tools (called when fetch_business_data returns otp_required
    # or verification_required)
    # ------------------------------------------------------------------

    @function_tool
    async def send_otp(self) -> str:
        """
        Send a 6-digit OTP SMS to the caller's registered phone number.
        Call this when fetch_business_data returns status "otp_required".
        After calling, ask the caller to tell you the code they received.
        """
        result = await self._captain.send_otp(
            assistant_id=self._assistant_id,
            company_uuid=self._company_uuid,
            conversation_id=self._conversation_id,
        )
        return result.get('message', 'Verification code sent.')

    @function_tool
    async def verify_otp(
        self,
        otp_code: Annotated[str, "The 6-digit code the caller spoke"],
    ) -> str:
        """
        Verify the OTP code spoken by the caller.
        Call this after send_otp once the caller tells you their code.
        On success, retry fetch_business_data to complete the original request.
        """
        result = await self._captain.verify_otp(
            otp_code=otp_code,
            assistant_id=self._assistant_id,
            company_uuid=self._company_uuid,
            conversation_id=self._conversation_id,
        )
        return result.get('message', result.get('status', 'Verification failed.'))

    @function_tool
    async def verify_field(
        self,
        field: Annotated[str, "The field to verify: 'email' or 'phone'"],
        stated_value: Annotated[str, "The value the caller spoke"],
    ) -> str:
        """
        Verify a field (email or phone) the caller spoke against the fetched record.
        Call this when fetch_business_data returns status "verification_required".
        On success (status "verified"), retry fetch_business_data.
        """
        result = await self._captain.verify_field(
            field=field,
            stated_value=stated_value,
            assistant_id=self._assistant_id,
            company_uuid=self._company_uuid,
            conversation_id=self._conversation_id,
        )
        return result.get('message', result.get('status', 'Verification failed.'))

    # ------------------------------------------------------------------
    # Human handoff
    # ------------------------------------------------------------------

    @function_tool
    async def transfer_to_human(
        self,
        reason: Annotated[str, "Brief reason for the transfer, e.g. 'billing dispute'"],
    ) -> str:
        """
        Transfer the caller to a human agent.
        Call this immediately when:
        - The caller explicitly asks for a human or live agent
        - The issue requires human judgement or account access you cannot provide
        - You have tried twice and still cannot resolve the caller's issue
        """
        await self.session.say(
            "I'll transfer you to one of our team members right away. Please hold.",
            add_to_chat_ctx=False,
        )

        success = await self._captain.request_handoff(
            conversation_id=self._conversation_id,
            company_uuid=self._company_uuid,
            reason=reason,
        )

        if not success:
            return (
                "I wasn't able to connect you to a human agent right now. "
                "Please call back or try again in a moment."
            )

        # Signal the entrypoint to disconnect the agent from the LiveKit room.
        # Twilio will redirect the caller to the human conference via the webhook.
        self._handoff_event.set()
        return "Transferring to human agent."

    @function_tool
    async def end_call(self) -> str:
        """
        End the current call and hang up.
        ONLY call this when the caller uses an explicit farewell — "goodbye", "bye",
        "thanks, bye", "that's all, thanks", "I'm done", or similar clear sign-off.
        Do NOT call this for:
        - Short acknowledgements like "okay", "got it", "I see", "alright", "sure"
        - Pauses or silences between questions
        - A single word like "okay" or "thanks" mid-conversation
        If unsure, wait for the caller's next message instead of hanging up.
        """
        await self.session.say(
            "Thank you for calling. Goodbye!",
            add_to_chat_ctx=False,
        )
        self._end_call_event.set()
        return "Call ended."


# ------------------------------------------------------------------
# Recording helpers
# ------------------------------------------------------------------

async def _start_recording(room_name: str) -> str | None:
    if not settings.recording_enabled or not settings.recording_s3_bucket:
        return None
    try:
        client = lk_api.LiveKitAPI(
            url=settings.livekit_url,
            api_key=settings.livekit_api_key,
            api_secret=settings.livekit_api_secret,
        )
        info = await client.egress.start_room_composite_egress(
            egress_proto.RoomCompositeEgressRequest(
                room_name=room_name,
                audio_only=True,
                file=egress_proto.EncodedFileOutput(
                    file_type=egress_proto.OGG,
                    filepath=f"{settings.recording_s3_prefix}{room_name}.ogg",
                    s3=egress_proto.S3Upload(
                        access_key=settings.recording_s3_access_key,
                        secret=settings.recording_s3_secret_key,
                        region=settings.recording_s3_region,
                        bucket=settings.recording_s3_bucket,
                    ),
                ),
            )
        )
        await client.aclose()
        logger.info("Recording started: egress_id=%s room=%s", info.egress_id, room_name)
        return info.egress_id
    except Exception as exc:
        logger.error("Failed to start recording for room %s: %s", room_name, exc)
        return None


async def _stop_recording(egress_id: str) -> tuple[str | None, int]:
    """Returns (location_url, duration_seconds)."""
    try:
        client = lk_api.LiveKitAPI(
            url=settings.livekit_url,
            api_key=settings.livekit_api_key,
            api_secret=settings.livekit_api_secret,
        )
        info = await client.egress.stop_egress(
            egress_proto.StopEgressRequest(egress_id=egress_id)
        )
        await client.aclose()
        file_info = info.file or (info.file_results[0] if info.file_results else None)
        if file_info:
            logger.info("Recording saved: location=%s duration=%ds", file_info.location, file_info.duration)
            return file_info.location, file_info.duration
    except Exception as exc:
        logger.error("Failed to stop recording %s: %s", egress_id, exc)
    return None, 0


# ------------------------------------------------------------------
# Helpers
# ------------------------------------------------------------------

async def _wait_for_sip_participant(room, timeout: float = 30.0):
    """Wait up to `timeout` seconds for a SIP participant to join the room."""
    from livekit import rtc
    # A Playground browser tester counts as the caller.
    def is_caller(participant):
        return participant.kind == rtc.ParticipantKind.PARTICIPANT_KIND_SIP or bool(
            participant.attributes.get("captain.test_to_number")
        )

    for participant in room.remote_participants.values():
        if is_caller(participant):
            return participant

    result: list = []
    event = asyncio.Event()

    def on_participant(participant):
        if is_caller(participant):
            result.append(participant)
            event.set()

    room.on("participant_connected", on_participant)
    try:
        await asyncio.wait_for(event.wait(), timeout=timeout)
    except asyncio.TimeoutError:
        return None
    finally:
        room.off("participant_connected", on_participant)

    return result[0] if result else None


# ------------------------------------------------------------------
# Worker entrypoint — one call per dispatched LiveKit job
# ------------------------------------------------------------------


async def entrypoint(ctx: JobContext):
    logger.info("Voice job started: room=%s", ctx.room.name)

    await ctx.connect()

    captain = CaptainClient()
    try:
        await _run_call(ctx, captain)
    finally:
        await captain.aclose()


async def _run_call(ctx: JobContext, captain: CaptainClient):

    # Wait for the SIP participant to join so we can read their phone number and call SID.
    sip_participant = await _wait_for_sip_participant(ctx.room)
    if sip_participant is None:
        logger.error("No SIP participant joined, aborting: room=%s", ctx.room.name)
        return

    # Track SIP participant disconnect early so we don't miss it during session startup.
    # Fires when Twilio sends a SIP BYE — either on natural hangup or after a call redirect.
    sip_disconnected = asyncio.Event()
    room_closed = asyncio.Event()

    def _on_participant_disconnected(p):
        from livekit import rtc as _rtc
        # Check by kind, not SID — the SDK may not preserve the exact SID object
        # across reconnection cycles, causing a silent SID mismatch at disconnect time.
        is_sip = (
            getattr(p, 'kind', None) == _rtc.ParticipantKind.PARTICIPANT_KIND_SIP
            or p.sid == sip_participant.sid  # fallback SID check
        )
        if is_sip:
            logger.info("SIP participant disconnected: room=%s", ctx.room.name)
            sip_disconnected.set()
            room_closed.set()

    ctx.room.on("participant_disconnected", _on_participant_disconnected)
    ctx.room.on("disconnected", lambda *_: room_closed.set())

    attrs       = dict(sip_participant.attributes)
    test_number = attrs.get("captain.test_to_number", "")
    to_number   = attrs.get("sip.trunkPhoneNumber", "") or test_number
    from_number = attrs.get("sip.phoneNumber", "") or ("playground" if test_number else "")
    call_sid    = attrs.get("sip.twilio.callSid", "") or (f"test-{ctx.room.name}" if test_number else "")

    # FreeSWITCH exports the channel UUID as X-AiSessionId (set in aiXML.go).
    # LiveKit surfaces inbound SIP X-headers under several possible keys depending
    # on the version — try them all so we get the UUID regardless.
    freeswitch_uuid = (
        attrs.get("sip.h.X-AiSessionId")
        or attrs.get("sip.h.x-aisessionid")
        or attrs.get("X-AiSessionId")
        or attrs.get("sip.h.X-cid")
        or attrs.get("sip.h.x-cid")
        or attrs.get("X-cid")
        or ""
    )
    logger.info(
        "SIP participant: to=%s from=%s call_sid=%s fs_uuid=%s room=%s attrs_keys=%s",
        to_number, from_number, call_sid, freeswitch_uuid, ctx.room.name, sorted(attrs.keys()),
    )

    # Resolve assistant, account, and conversation from the called number + Twilio call SID.
    # from_number is forwarded so Rails can create the conversation on-demand if needed.
    try:
        context = await captain.resolve_voice_context(to_number=to_number, call_sid=call_sid, from_number=from_number)
    except Exception as exc:
        logger.error("Failed to resolve voice context to=%s call_sid=%s: %s", to_number, call_sid, exc)
        return

    if context.get("error"):
        logger.error("resolve_voice_context returned error for to=%s: %s", to_number, context["error"])
        return

    assistant_id:    int = int(context.get('assistant_id', 0))
    company_uuid:    str = str(context.get('company_uuid') or '')
    conversation_id: int = int(context.get('conversation_id', 0))
    system_prompt:   str = context.get("system_prompt", "You are a helpful voice assistant.")
    transfer_number: str = str(context.get('transfer_number') or '')
    logger.info(
        "Resolved: assistant=%s account=%s conversation=%s transfer_number=%s",
        assistant_id, company_uuid, conversation_id, transfer_number or "(none)",
    )

    if not assistant_id or not conversation_id:
        logger.error("Could not resolve assistant or conversation, aborting")
        return

    # Use per-assistant model/temperature from captain-api; fall back to service defaults.
    raw_model = context.get("model") or ""
    # LiveKit inference expects "provider/model-name" format (e.g. "openai/gpt-4o")
    llm_model = f"openai/{raw_model}" if raw_model and "/" not in raw_model else (raw_model or settings.llm_model)
    temperature = float(context.get("temperature") or 0.3)

    handoff_event  = asyncio.Event()
    end_call_event = asyncio.Event()

    agent = CaptainVoiceAgent(
        instructions=system_prompt,
        assistant_id=assistant_id,
        company_uuid=company_uuid,
        conversation_id=conversation_id,
        captain=captain,
        handoff_event=handoff_event,
        end_call_event=end_call_event,
    )

    session = AgentSession(
        stt=inference.STT(model=settings.stt_model),
        llm=inference.LLM(model=llm_model, extra_kwargs={"temperature": temperature}),
        tts=inference.TTS(model=settings.tts_model, voice=settings.tts_voice_id),
        vad=ctx.proc.userdata.get("vad"),
    )

    # Collect transcript turn-by-turn — try multiple text extraction methods
    transcript = []

    @session.on('conversation_item_added')
    def on_item(ev):
        try:
            from livekit.agents.llm.chat_context import ChatMessage
            item = ev.item
            if not isinstance(item, ChatMessage):
                return
            role = str(getattr(item, 'role', ''))
            if not role:
                return
            # Try raw_text_content first, then iterate content directly
            text = item.raw_text_content or ''
            if not text and hasattr(item, 'content'):
                for chunk in (item.content or []):
                    if isinstance(chunk, str) and chunk.strip():
                        text = chunk
                        break
            if text.strip():
                transcript.append({
                    'role': role,
                    'text': text.strip(),
                    'ts': int(time.time()),
                })
        except Exception as exc:
            logger.warning("Transcript capture error: %s", exc)

    await session.start(agent, room=ctx.room)
    call_started = time.monotonic()

    # Recording disabled for now
    egress_id = None
    # egress_id = await _start_recording(ctx.room.name)

    # Always let the LLM generate the opening greeting so the language rules
    # in the system prompt are respected (English first, then match the caller).
    # Using session.say(greeting) would bypass the LLM and speak whatever text
    # is in the config verbatim — including non-English text — regardless of
    # the caller's language. generate_reply() is the right path in both cases.
    await session.generate_reply()

    # Wait for: natural disconnect | human handoff | caller-requested end
    disconnect_task = asyncio.create_task(room_closed.wait())
    handoff_task    = asyncio.create_task(handoff_event.wait())
    end_call_task   = asyncio.create_task(end_call_event.wait())

    done, pending = await asyncio.wait(
        [disconnect_task, handoff_task, end_call_task],
        return_when=asyncio.FIRST_COMPLETED,
    )

    for task in pending:
        task.cancel()

    # The AI's part of the call ends here; the hold message, transfer and wait for the SIP BYE are not AI talk time.
    ai_ended = time.monotonic()

    if end_call_event.is_set():
        logger.info("End call requested, disconnecting: room=%s", ctx.room.name)
        await asyncio.sleep(1.5)  # Let the goodbye TTS finish
        await ctx.room.disconnect()

    elif handoff_event.is_set():
        logger.info("Human handoff triggered: room=%s fs_uuid=%s transfer_to=%s",
                    ctx.room.name, freeswitch_uuid or "(unknown)", transfer_number or "(none)")
        await _hand_over(
            session=session, captain=captain, room=ctx.room, sip_disconnected=sip_disconnected,
            freeswitch_uuid=freeswitch_uuid, transfer_number=transfer_number,
            conversation_id=conversation_id, company_uuid=company_uuid,
        )

    # Always save transcript + recording to Rails when conversation is known.
    if conversation_id:
        recording_url, duration = ('', 0)
        if egress_id:
            recording_url, duration = await _stop_recording(egress_id)
        await captain.save_recording(
            conversation_id=conversation_id,
            company_uuid=company_uuid,
            recording_url=recording_url or '',
            # Recording is off, so the AI session clock is the only duration there is.
            duration=duration or max(1, int(ai_ended - call_started)),
            transcript=transcript,
        )

    logger.info("Voice job ended: room=%s", ctx.room.name)


SORRY_NO_TRANSFER = (
    "I'm sorry, I'm unable to transfer your call at this time. "
    "Please call back and ask to speak with a team member."
)
SIP_BYE_TIMEOUT = 30.0


async def _hand_over(*, session, captain, room, sip_disconnected, freeswitch_uuid, transfer_number,
                     conversation_id, company_uuid) -> None:
    """Pass the caller to a human, or apologise and hang up when no transfer can happen."""
    session.interrupt()

    # Instruct FreeSWITCH (via esl-manager) to bridge the call leg to the
    # human transfer number. This triggers a uuid_transfer which causes
    # FreeSWITCH to send a SIP BYE to the LiveKit trunk leg.
    transferred = False
    if not transfer_number:
        logger.warning("No transfer_number configured for this voice channel — cannot transfer.")
    elif not freeswitch_uuid:
        logger.warning("No FreeSWITCH UUID in SIP attrs — cannot transfer. "
                       "Check that X-AiSessionId header reaches LiveKit.")
    else:
        hold_handle = session.say(
            "Your call is being connected, please hold.",
            add_to_chat_ctx=False,
            allow_interruptions=True,
        )
        try:
            transferred = await captain.freeswitch_transfer(
                freeswitch_uuid=freeswitch_uuid,
                transfer_number=transfer_number,
                conversation_id=conversation_id,
                company_uuid=company_uuid,
            )
            if transferred:
                logger.info("FreeSWITCH transfer issued: uuid=%s → %s", freeswitch_uuid, transfer_number)
            else:
                logger.warning("FreeSWITCH transfer call failed: room=%s", room.name)
        except Exception as exc:
            logger.error("FreeSWITCH transfer exception: %s", exc)
        if not transferred:
            hold_handle.interrupt(force=True)

    if transferred:
        try:
            # Wait for FreeSWITCH to send SIP BYE after the uuid_transfer.
            # Arrives within ~2 s normally; 30 s is a safety net.
            await asyncio.wait_for(sip_disconnected.wait(), timeout=SIP_BYE_TIMEOUT)
        except asyncio.TimeoutError:
            logger.warning("SIP participant still connected 30s after handoff, forcing disconnect: room=%s", room.name)
        finally:
            hold_handle.interrupt(force=True)
    else:
        # No transfer is coming, so apologise and hang up once it has been said.
        await session.say(
            SORRY_NO_TRANSFER,
            add_to_chat_ctx=False,
            allow_interruptions=False,
        )
    await room.disconnect()


def prewarm(proc: JobProcess):
    """Load Silero VAD once per worker process to eliminate cold-start latency on first call."""
    proc.userdata["vad"] = silero.VAD.load()


if __name__ == "__main__":
    cli.run_app(
        WorkerOptions(
            entrypoint_fnc=entrypoint,
            prewarm_fnc=prewarm,
            agent_name=settings.livekit_agent_name,
            port=settings.livekit_worker_port,
            # This box is shared and runs busy, so the default 0.75 load ceiling
            # trips constantly and the worker keeps marking itself unavailable.
            # Raise it (tunable by env) so it stays available for real calls.
            load_threshold=float(__import__("os").environ.get("LIVEKIT_LOAD_THRESHOLD", "0.9")),
        )
    )

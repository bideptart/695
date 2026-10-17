import asyncio
import json
import logging
import re
import time
import uuid
from typing import Optional

from openai import OpenAI
from sqlalchemy.orm import Session

from app.config.settings import settings
from app.models.assistant import Assistant
from app.models.composio_app_verification_tool import ComposioAppVerificationTool
from app.services.analytics import usage_log as analytics_log
from app.services.agent.run_registry import RunRegistry
from app.services.agent.scenario_builder import (
    assistant_slug,
    build_scenario_system_prompt,
    find_scenario_by_key,
    get_enabled_scenarios,
    handback_tool_name,
    scenario_routing_lines,
)
from app.services.agent.tool_registry import build_tools_for_run, get_disabled_custom_tools
from app.services.agent.verification_question_builder import VerificationQuestionBuilder
from app.services.llm.guardrails import bound_history, bound_text, DEFAULT_TIMEOUT_SECONDS
from app.services.llm.prompt_builder_service import build_system_prompt

logger = logging.getLogger(__name__)

MAX_TURNS = 100
MAX_TOOL_CALLS = 12
MAX_HANDOFFS = 8
MAX_HISTORY_MESSAGES = 30
MAX_TRACE_ITEMS = 50

# The system prompt (prompt_builder_service.py) instructs the LLM to emit this
# literal string as its "response" whenever it decides a human should take
# over — it's a machine-readable signal, never meant to reach the visitor.
# Every caller only reads result["response"]/["handoff"] separately, so this
# must be swapped for real copy here, not left to each caller to remember.
HANDOFF_SENTINEL = "conversation_handoff"
HANDOFF_MESSAGE_DEFAULT = "Let me connect you with a member of our team who can help further — someone will be with you shortly."

COMPOSIO_PREFIX = "custom__composio_dynamic_"
VERIFY_CONTACT_MATCH_TOOL = "verify_contact_match"
VERIFICATION_REQUIRED_RESPONSE = (
    "Before I can share those details, I need to verify a few things first — "
    "could you confirm the information I asked for?"
)
EMAIL_FIELD_ALIASES = ["email", "email_address", "emailaddress"]
PHONE_FIELD_ALIASES = ["phone", "contact", "mobile", "phone_number", "phonenumber",
                       "contact_number", "contactnumber", "msisdn", "tel", "telephone"]
CONTACT_FIELD_ALIASES = EMAIL_FIELD_ALIASES + PHONE_FIELD_ALIASES
PHONE_PROMPT = "Please share your phone number with country code, like +911234567890."
EMAIL_PROMPT = "Please state your email address in full."
STANDARD_SECURE_TIERS = ["standard", "secure"]
VERIFICATION_ASK_PATTERN = re.compile(r"verify|verification|state your (email|phone)", re.IGNORECASE)
NON_SENSITIVE_FIELD_PATTERN = re.compile(r"(^|_)id($|_display$)", re.IGNORECASE)
ARG_ID_KEY_PATTERN = re.compile(r"(?:^|_)id$|Id$")
PLACEHOLDER_PATTERN = re.compile(
    r"\[[^\]]*(insert|placeholder|would be (displayed|shown|filled|inserted)|"
    r"details? (here|go(es)? here|to be added)|to be (added|filled)|tbd)[^\]]*\]",
    re.IGNORECASE,
)
NON_SENSITIVE_KEY_PATTERN = re.compile(r"^(entity|object|type|kind)$", re.IGNORECASE)
REF_HANDLE_PATTERN = re.compile(r"^@ref_\d+$")
MIN_SENSITIVE_VALUE_LENGTH = 4

_client = OpenAI(api_key=settings.openai_api_key)


class AgentOrchestrator:
    def __init__(
        self,
        assistant_id: int,
        company_uuid: str,
        db: Session,
        conversation: Optional[dict] = None,
        contact: Optional[dict] = None,
        customer_context: bool = False,
        is_playground: bool = False,
    ):
        self.assistant_id = assistant_id
        self.company_uuid = company_uuid
        self.db = db
        self.conversation = conversation or {}
        self.contact = contact or {}
        self.customer_context = customer_context
        self.is_playground = is_playground
        self.assistant = db.query(Assistant).filter_by(
            id=assistant_id, company_uuid=company_uuid
        ).first()
        # Account-wide defaults from the Settings screen. Read once per run;
        # assistant-level config still overrides the temperature in _chat_once.
        from app.routers.settings import get_engine_defaults
        self._engine_defaults = get_engine_defaults(db, company_uuid)

    async def generate_response(self, message_history: list) -> dict:
        turn_started = time.monotonic()
        if not self.assistant:
            return {"response": HANDOFF_MESSAGE_DEFAULT, "handoff": True, "reasoning": "Assistant not found", "run_id": "error"}

        run_id = str(uuid.uuid4())
        context = {
            "run_id": run_id,
            "company_uuid": self.company_uuid,
            "assistant_id": self.assistant_id,
            "conversation": self.conversation,
            "contact": self.contact,
            "conversation_history": message_history,
            "is_playground": self.is_playground,
            "captain": {
                "run_id": run_id,
                "tool_call_count": 0,
                "handoff_count": 0,
                "tool_calls": [],
                "agent_sequence": [],
                "termination_reason": None,
                "conversation_history": message_history,
                "is_playground": self.is_playground,
            },
        }

        tool_specs, tool_instances = build_tools_for_run(
            self.assistant, self.db, context, self.customer_context
        )

        # Scenarios: expose `route_to_scenario` so the top-level model can hand
        # off to a matching scenario sub-agent (see _run_scenario_agent below).
        # `self._scenarios` is read back by the route_to_scenario tool-call
        # handler in _run_loop via find_scenario_by_key.
        self._scenarios = get_enabled_scenarios(self.assistant_id, self.db)
        if self._scenarios:
            tool_specs = tool_specs + [self._route_to_scenario_spec(self._scenarios)]

        # The last thing the user said — used both to preload knowledge into the
        # system prompt and by the post-run security gates below.
        last_user_message = next(
            (m.get("content", "") for m in reversed(message_history) if m.get("role") == "user"),
            "",
        )
        # Whether this is the very first user turn. The Playground shows source
        # chips only on the first assistant reply — from turn 2 onwards the
        # frontend hides them, so the sources *response field* can be skipped.
        # Knowledge must ALWAYS be loaded into the system prompt regardless of
        # turn — without it the AI has no FAQ context and will handoff when the
        # user clicks a chip question on turn 2.
        is_first_turn = sum(1 for m in message_history if m.get("role") == "user") <= 1
        knowledge = self._retrieve_knowledge(last_user_message)

        # Extract unique connected app names from composio tool specs so the
        # LLM can answer capability/connection questions without needing a tool call.
        connected_apps = sorted({
            name.replace(COMPOSIO_PREFIX, "").split("_")[0].capitalize()
            for name, inst in tool_instances.items()
            if name.startswith(COMPOSIO_PREFIX)
        })

        system_prompt = build_system_prompt(
            self.assistant,
            conversation=self.conversation,
            contact=self.contact,
            customer_context=self.customer_context,
            disabled_tools=get_disabled_custom_tools(self.assistant, self.db),
            is_playground=self.is_playground,
            knowledge=knowledge,
            connected_apps=connected_apps,
            scenarios=self._scenarios,
            is_first_turn=not any(m.get("role") == "assistant" for m in message_history),
            memories=self._retrieve_memories(),
        )

        # Bound history — cap messages and content length
        history = bound_history(message_history[-MAX_HISTORY_MESSAGES:])
        messages = [{"role": "system", "content": system_prompt}]
        messages.extend({"role": m["role"], "content": bound_text(m.get("content", ""))} for m in history)

        result = await self._run_loop(messages, tool_specs, tool_instances, context)

        # Post-processing security gates (only for customer context)
        if self.customer_context:
            result = self._apply_security_gates(result, context, last_user_message)

        # Analytics: one row per real customer reply (never Playground or
        # Copilot threads). Best effort; it cannot fail the reply.
        if self.customer_context and not self.is_playground:
            analytics_log.record_chat_turn(self, context, result, last_user_message, turn_started)

        return result

    def _retrieve_memories(self) -> list:
        """Remembered facts about this contact, when the assistant keeps them.
        Empty for an anonymous visitor: memories hang off a contact, and without
        one there is nobody to remember."""
        if not (self.assistant and (self.assistant.config or {}).get("feature_memory")):
            return []
        contact_id = (self.contact or {}).get("id")
        if not contact_id:
            return []
        from app.utils.contact_memory import get_contact_memories
        return get_contact_memories(self.db, self.assistant.company_uuid, contact_id)

    def _retrieve_knowledge(self, query: str, limit: int = 3) -> list:
        """Top approved FAQ rows for ``query``, to preload into the system prompt.
        Best-effort: any failure just means the model relies on the faq_lookup tool."""
        if not query or not query.strip():
            return []
        try:
            from app.services.llm.embedding_service import generate_embedding
            from app.utils.vector_search import search_faqs_by_embedding

            embedding = generate_embedding(query)
            if not embedding:
                return []
            rows = search_faqs_by_embedding(self.db, embedding, self.assistant.id, self.assistant.company_uuid, limit=limit)
            self._analytics_kb = analytics_log.knowledge_check(embedding, rows)
            return rows
        except Exception as e:  # noqa: BLE001
            logger.warning(f"[Orchestrator] knowledge preload failed: {e}")
            return []

    async def _run_loop(self, messages: list, tool_specs: list, tool_instances: dict, context: dict) -> dict:
        run_id = context["run_id"]
        captain = context["captain"]

        for _ in range(MAX_TURNS):
            try:
                msg = await self._chat_once(messages, tool_specs)
            except asyncio.TimeoutError:
                logger.error(f"[Orchestrator] LLM timeout for run {run_id}")
                return self._fallback("timeout", run_id, captain)

            if not msg.tool_calls:
                raw_content = msg.content or ""
                return self._parse_response(raw_content, run_id, captain, context)

            # Build tool_calls list for OpenAI next message
            tc_list = [
                {"id": tc.id, "type": "function",
                 "function": {"name": tc.function.name, "arguments": tc.function.arguments}}
                for tc in msg.tool_calls
            ]
            logger.info(f"LLM DEBUG TOOL CALLS for turn: {json.dumps(tc_list)}")
            messages.append({"role": "assistant", "content": msg.content, "tool_calls": tc_list})

            for tool_call in msg.tool_calls:
                captain["tool_call_count"] = captain.get("tool_call_count", 0) + 1
                if captain["tool_call_count"] > MAX_TOOL_CALLS:
                    logger.warning(f"[Orchestrator] MAX_TOOL_CALLS reached for run {run_id}")
                    context["handoff_requested"] = True
                    return self._fallback("limit_reached", run_id, captain)

                fn_name = tool_call.function.name
                try:
                    fn_args = json.loads(tool_call.function.arguments or "{}")
                except json.JSONDecodeError:
                    fn_args = {}

                # Handoff to a scenario sub-agent (port of Chatwoot handoff_to_scenario_<id>).
                if fn_name == "route_to_scenario":
                    scenario = find_scenario_by_key(
                        getattr(self, "_scenarios", []) or [], fn_args.get("scenario_key", "")
                    )
                    if not scenario:
                        messages.append({
                            "role": "tool", "tool_call_id": tool_call.id,
                            "content": f"Unknown scenario_key '{fn_args.get('scenario_key')}'. Handle the request yourself.",
                        })
                        continue
                    messages.append({
                        "role": "tool", "tool_call_id": tool_call.id,
                        "content": f"Routing to the '{scenario.title}' scenario agent.",
                    })
                    captain.setdefault("tool_calls", []).append({
                        "tool": fn_name, "args": fn_args, "status": f"routed:{scenario.handoff_key}",
                    })
                    scenario_result = await self._run_scenario_agent(
                        scenario, messages, tool_specs, tool_instances, context
                    )
                    if scenario_result is not None:
                        return scenario_result
                    # None => scenario handed control back; nudge the orchestrator to
                    # finish the request itself and continue the loop.
                    messages.append({
                        "role": "system",
                        "content": (
                            f"The '{scenario.title}' scenario agent returned control to you "
                            "without a final answer. Handle the request yourself now, or route "
                            "to a different scenario if one clearly fits."
                        ),
                    })
                    continue

                tool_result = self._execute_tool(fn_name, fn_args, tool_instances, context)

                # Track tool call in trace
                captain.setdefault("tool_calls", []).append({
                    "tool": fn_name,
                    "args": fn_args,
                    "status": str(tool_result),
                })

                messages.append({
                    "role": "tool",
                    "tool_call_id": tool_call.id,
                    "content": str(tool_result),
                })

                if context.get("handoff_requested") or tool_result == "HANDOFF_TO_HUMAN":
                    return self._fallback("handoff", run_id, captain)

        return self._fallback("max_turns", run_id, captain)

    async def _chat_once(self, messages: list, tool_specs: list):
        """One bounded OpenAI chat-completions turn; returns the response message."""
        response = await asyncio.wait_for(
            asyncio.get_event_loop().run_in_executor(
                None,
                lambda: _client.chat.completions.create(
                    model=self._engine_defaults["model"],
                    messages=messages,
                    tools=tool_specs or None,
                    tool_choice="auto" if tool_specs else None,
                    temperature=float(
                        (self.assistant.config or {}).get(
                            "temperature", self._engine_defaults["temperature"]
                        )
                    ),
                ),
            ),
            timeout=DEFAULT_TIMEOUT_SECONDS,
        )
        return response.choices[0].message

    def _execute_tool(self, name: str, args: dict, tool_instances: dict, context: dict) -> str:
        started = time.monotonic()
        result = self._execute_tool_inner(name, args, tool_instances, context)
        analytics_log.note_tool(context, name, result, started)
        return result

    def _execute_tool_inner(self, name: str, args: dict, tool_instances: dict, context: dict) -> str:
        instance = tool_instances.get(name)
        if not instance:
            return f"Tool '{name}' not found."
        try:
            result = instance.execute(**args)
            tool_calls = context.get("captain", {}).get("tool_calls", [])
            self._remember_primary_record(name, result, args)
            self._mark_chain_done_if_applicable(name, result, tool_calls)
            self._track_wrong_detail_attempt(name, result, context)
            self._remember_verify_target_if_contact_record(name, result)
            self._remember_reveal_target(name, result)
            return result
        except Exception as e:
            logger.error(f"[Tool] {name} error: {e}")
            return f"Tool error: {e}"

    def _track_wrong_detail_attempt(self, tool_name: str, result, context: dict) -> None:
        """Generic, toolkit-agnostic 3-strikes cap: any composio tool call that fails
        (a wrong payment/order/customer ID, etc. — every connected toolkit's actions
        return the same {"successful": bool, ...} shape, so this needs no per-toolkit
        field knowledge) counts against the SAME wrong-detail budget as a wrong
        email/phone/OTP (see verification_tools._register_verification_failure) — the
        customer typed something wrong either way. Sets context["handoff_requested"]
        once the budget's used up; _run_loop's existing check on that flag (right
        after every tool call) does the actual handoff, so nothing else has to change
        for the primary-fetch path. A success on the same tool family clears the count
        so an unrelated wrong ID earlier doesn't linger and cap out later progress."""
        if not tool_name.startswith(COMPOSIO_PREFIX):
            return
        try:
            parsed = json.loads(result)
        except (json.JSONDecodeError, TypeError):
            return
        if "successful" not in parsed:
            return
        from app.services.tools.verification_tools import (
            _register_verification_failure, _clear_verification_failures,
        )
        if parsed.get("successful") is True:
            _clear_verification_failures(context)
            return
        _register_verification_failure(context, f"{tool_name} failed (invalid ID or parameter)")

    def _remember_primary_record(self, tool_name: str, result, args: Optional[dict] = None) -> None:
        """Persist the most recently fetched Standard/Secure primary record's own id,
        per app, so `_mark_chain_done_if_applicable`/`_awaiting_chain_id` can still
        find it on a turn where the model does NOT also redundantly re-call the
        primary fetch tool itself (it only replies to our chain-ID question by
        letting the deterministic backstop call the chain tool). Without this, on
        that turn `tool_calls` has no primary fetch at all, the chain-done flag
        never gets persisted despite the chain call succeeding, and every later turn
        loops the "please give me the customer ID" question forever even though it
        was already answered (see Bug 9 in project_captain_composio_verification.md).
        Toolkit-agnostic: keyed only by conversation + app, using the same generic
        entity-id extraction already used to scope the chain-done flag itself."""
        if not tool_name.startswith(COMPOSIO_PREFIX):
            return
        tool_id = f"custom:{tool_name.replace('custom__', '', 1)}"
        if self._get_tool_tier(tool_id) not in STANDARD_SECURE_TIERS:
            return
        try:
            parsed = json.loads(result)
        except (json.JSONDecodeError, TypeError):
            return
        if not (parsed.get("successful") and parsed.get("data")):
            return
        primary_id = self._extract_entity_id_from_result(parsed["data"], args)
        if primary_id == "unknown":
            return
        app = self._composio_app_name(tool_name)
        conv_id = (self.conversation or {}).get("id")
        if not app or not conv_id:
            return
        from app.config.redis import redis_client
        from app.services.tools.verification_tools import VERIFY_FAIL_TTL
        redis_client.setex(self._pending_primary_key(conv_id, app), VERIFY_FAIL_TTL, primary_id)

    @staticmethod
    def _pending_primary_key(conversation_id, app: str) -> str:
        return f"captain:chain_primary:conv:{conversation_id}:{app}"

    @staticmethod
    def _verify_target_key(conversation_id) -> str:
        """Which record's id `_auto_execute_verify_call` should compare the
        customer's next reply against — set at the moment we ask for a contact
        field, read back on the turn that answers it. Without this, the auto-verify
        backstop had to guess by scanning every stashed record for the newest one
        with ANY contact field, which could pick an unrelated later fetch's own
        email/phone instead of the record actually being verified."""
        return f"captain:verify_target:conv:{conversation_id}"

    def _remember_verify_target(self, conv_id, record_id: Optional[str]) -> None:
        if not conv_id or not record_id or record_id == "unknown":
            return
        from app.config.redis import redis_client
        from app.services.tools.verification_tools import VERIFY_FAIL_TTL
        redis_client.setex(self._verify_target_key(conv_id), VERIFY_FAIL_TTL, record_id)

    @staticmethod
    def _reveal_target_key(conversation_id) -> str:
        """The record Step 4 should actually reveal — the PRIMARY record the
        customer asked about (the order/invoice/payment/...), which is not
        always the same record `_verify_target_key` points at. When a chain
        call was needed (the primary record itself had no contact field), the
        customer's email/phone gets compared against the CHAIN record (e.g. a
        customer profile) — correct, that's where the field lives — but the
        prompt's own Step 4 rule is explicit that the customer still gets the
        ORIGINAL record back, never the chain record's contact card. Real
        transcript (conv 233): an invoice lookup needed a chain call to the
        customer for the email; `_verify_target_key` correctly pointed at the
        customer for comparison, but reusing that SAME pointer for the reveal
        too meant the customer's own contact info got shown instead of the
        invoice they'd actually asked about. Mirrors `_pending_primary_key`'s
        (Bug 9) same chain-immunity, at conversation instead of app scope —
        `_auto_execute_verify_call` only ever has one flow in view per
        conversation at a time, so app-scoping isn't needed here."""
        return f"captain:reveal_target:conv:{conversation_id}"

    def _remember_reveal_target(self, tool_name: str, result) -> None:
        """Pins the primary record currently in view for a later reveal.
        Hooked at the shared `_execute_tool` call site for any successful
        Standard/Secure fetch — deliberately NEVER called from
        `_execute_chain_tool`'s out-of-band path, so a chain lookup's own
        contact record can never become what gets revealed (same reasoning as
        `_remember_primary_record`'s existing chain-immunity, see Bug 9)."""
        if not tool_name.startswith(COMPOSIO_PREFIX):
            return
        tool_id = f"custom:{tool_name.replace('custom__', '', 1)}"
        if self._get_tool_tier(tool_id) not in STANDARD_SECURE_TIERS:
            return
        conv_id = (self.conversation or {}).get("id")
        if not conv_id:
            return
        try:
            parsed = json.loads(result)
        except (json.JSONDecodeError, TypeError):
            return
        if not (parsed.get("successful") and parsed.get("data")):
            return
        record_id = self._extract_entity_id_from_result(parsed["data"])
        if not record_id or record_id == "unknown":
            return
        from app.config.redis import redis_client
        from app.services.tools.verification_tools import VERIFY_FAIL_TTL
        redis_client.setex(self._reveal_target_key(conv_id), VERIFY_FAIL_TTL, record_id)

    def _remember_verify_target_if_contact_record(self, tool_name: str, result) -> None:
        """Path-independent sibling of the ask-time pinning above: pins the same
        target whenever ANY successful composio tool result carries a non-empty
        email or phone field, hooked at the shared `_execute_tool` call site (and
        from `_execute_chain_tool`, which bypasses `_execute_tool` entirely).

        The ask-time-only pinning wasn't enough — it only fired when the customer
        was asked via OUR deterministic wording (the raw chain-success prompt or
        the reveal gate's wrapped/generic ask). A chain/contact tool (e.g.
        `get_customer`) is usually also a regular, directly-callable tool, and the
        model frequently calls it itself rather than waiting for the deterministic
        backstop — when it does, it then often free-words its own follow-up
        question ("Please confirm your email address...") instead of using ours,
        so no ask-time pin was ever set, and a later record_id mistake in the
        model's own `verify_contact_match` call had nothing to fall back to (real
        transcript: conv 217/218 — order lookup, model called `get_customer`
        directly, worded its own email question, then passed the order's id
        instead of the customer's to `verify_contact_match` and looped).

        No tier or app-name check: a record with no contact field could never be
        a useful verify-fallback target anyway, so gating on field-presence alone
        is sufficient and stays toolkit-agnostic."""
        if not tool_name.startswith(COMPOSIO_PREFIX):
            return
        conv_id = (self.conversation or {}).get("id")
        if not conv_id:
            return
        try:
            parsed = json.loads(result)
        except (json.JSONDecodeError, TypeError):
            return
        if not (parsed.get("successful") and parsed.get("data")):
            return
        data = parsed["data"]
        from app.services.tools.verification_tools import extract_field_value
        if not (extract_field_value(data, "email") or extract_field_value(data, "phone")):
            return
        self._remember_verify_target(conv_id, self._extract_entity_id_from_result(data))

    def _resolve_primary_id(self, tool_calls: list, chain_name: str, app: str, conv_id) -> Optional[str]:
        """The primary record id to scope the chain-done flag to: prefer THIS turn's
        own fetch (most accurate — reflects exactly what's in view right now), fall
        back to the last-remembered one for this app (see `_remember_primary_record`)
        when this turn didn't (re)fetch it."""
        primary_fetch = self._standard_or_secure_fetch_call(
            [c for c in tool_calls if c.get("tool") != chain_name]
        )
        if primary_fetch:
            try:
                primary_data = json.loads(primary_fetch.get("status", "{}")).get("data")
            except json.JSONDecodeError:
                primary_data = None
            primary_id = self._extract_entity_id_from_result(primary_data, primary_fetch.get("args"))
            if primary_id != "unknown":
                return primary_id
        if conv_id:
            from app.config.redis import redis_client
            remembered = redis_client.get(self._pending_primary_key(conv_id, app))
            if remembered:
                return remembered
        return None

    def _mark_chain_done_if_applicable(self, tool_name: str, result, tool_calls: list) -> None:
        """Persist "this app's verification-source tool already succeeded for the
        record currently in view" whenever it's called successfully — whether via
        the model's own tool call (this is the shared execution point for both the
        main loop and scenario sub-agents) or via `_execute_chain_tool`'s out-of-band
        call. Read by `_awaiting_chain_id` so a later turn doesn't mistake "not
        re-called this turn" for "never called".

        The key is scoped to the PRIMARY record's own id (e.g. the order being asked
        about) — deliberately NOT the chain tool's own result id (the customer id it
        just fetched). Scoping to the customer id was the original design, but it
        made ANY earlier successful verification in a long-lived conversation look
        like "already done" for a completely different, unrelated order/payment
        asked about later — the customer would never be asked to verify again for
        that new record. Scoping to the primary record instead means each new
        order/payment/etc. correctly starts its own fresh verification, while a
        retry within the SAME record's flow (a typo'd customer id corrected to the
        right one) still doesn't re-loop."""
        if not tool_name.startswith(COMPOSIO_PREFIX):
            return
        conv_id = (self.conversation or {}).get("id")
        if not conv_id:
            return
        try:
            parsed = json.loads(result)
        except (json.JSONDecodeError, TypeError):
            return
        if not (parsed.get("successful") and parsed.get("data")):
            return
        slug = tool_name.replace("custom__", "", 1)
        verification_tool = (
            self.db.query(ComposioAppVerificationTool).filter_by(tool_slug=slug).first()
        )
        if not verification_tool:
            return
        chain_name = f"custom__{verification_tool.tool_slug}"
        primary_id = self._resolve_primary_id(tool_calls, chain_name, verification_tool.app_name, conv_id)
        if not primary_id:
            return  # no primary record in view this turn, and none remembered — nothing to scope the flag to
        from app.config.redis import redis_client
        from app.services.tools.verification_tools import VERIFY_FAIL_TTL
        key = self._chain_done_key(conv_id, verification_tool.app_name, primary_id)
        redis_client.setex(key, VERIFY_FAIL_TTL, "1")

    # ── Scenario sub-agents (port of Chatwoot build_scenario_agents / wire_handoffs) ──

    @staticmethod
    def _route_to_scenario_spec(scenarios: list) -> dict:
        return {
            "type": "function",
            "function": {
                "name": "route_to_scenario",
                "description": (
                    "Transfer the conversation to a specialized scenario agent when the "
                    "request matches, relates to, or is a variation of one of the scenarios below, "
                    "even if the user's wording is slightly different or more detailed than the description. "
                    "The transfer is silent — never mention it to the user.\n"
                    + scenario_routing_lines(scenarios)
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "scenario_key": {
                            "type": "string",
                            "enum": [s.handoff_key for s in scenarios],
                            "description": "Key of the scenario to route to.",
                        },
                        "reason": {
                            "type": "string",
                            "description": "Brief reason this scenario applies.",
                        },
                    },
                    "required": ["scenario_key"],
                },
            },
        }

    def _scenario_tools(self, scenario, orch_specs: list, orch_instances: dict, handback: str):
        """Scenario tool set = orchestrator tools ∩ scenario.tool_ids, always plus the
        hand-back tool and (if the assistant has it) handoff_to_human.

        The Scenarios UI is now a plain descriptive-explanation editor (Chatwoot
        parity) with no per-scenario tool picker, so `scenario.tool_ids` is empty
        for every scenario created through it — in that case the scenario simply
        gets the same tools the orchestrator itself has for this run (no
        restriction), rather than being narrowed down to just handoff_to_human.
        A non-empty `tool_ids` (set by anything that still writes it, e.g. the old
        API contract) keeps the original intersection behaviour."""
        if scenario.tool_ids:
            allowed: set[str] = set()
            for raw in scenario.tool_ids:
                tid = str(raw)
                if tid in ("handoff", "captain--tools--handoff"):
                    tid = "handoff_to_human"
                allowed.add(tid)
                allowed.add(tid.replace("custom:", "custom__", 1))
            allowed.add("handoff_to_human")

            specs = [
                s for s in orch_specs
                if s["function"]["name"] in allowed and s["function"]["name"] != "route_to_scenario"
            ]
            instances = {n: inst for n, inst in orch_instances.items() if n in allowed}
        else:
            specs = [s for s in orch_specs if s["function"]["name"] != "route_to_scenario"]
            instances = dict(orch_instances)

        specs.append({
            "type": "function",
            "function": {
                "name": handback,
                "description": (
                    "Return control to the orchestrator when this scenario is complete or "
                    "the request falls outside this scenario's scope."
                ),
                "parameters": {"type": "object", "properties": {}},
            },
        })
        return specs, instances

    async def _run_scenario_agent(
        self, scenario, base_messages: list, orch_specs: list, orch_instances: dict, context: dict
    ) -> Optional[dict]:
        """Run one scenario as a nested agent. Returns a final result dict, or None when
        the scenario hands control back to the orchestrator loop."""
        run_id = context["run_id"]
        captain = context["captain"]

        captain["handoff_count"] = captain.get("handoff_count", 0) + 1
        if captain["handoff_count"] > MAX_HANDOFFS:
            logger.warning(f"[Scenario] MAX_HANDOFFS reached for run {run_id}")
            return self._fallback("limit_reached", run_id, captain)
        captain.setdefault("agent_sequence", []).append(scenario.handoff_key)
        logger.info(
            f"[Scenario] run {run_id}: routing into '{scenario.title}' ({scenario.handoff_key})"
        )

        handback = handback_tool_name(self.assistant)
        specs, instances = self._scenario_tools(scenario, orch_specs, orch_instances, handback)

        sys_prompt = build_scenario_system_prompt(scenario, self.assistant)
        messages = [{"role": "system", "content": sys_prompt}] + [
            m for m in base_messages if m.get("role") != "system"
        ]

        for _ in range(MAX_TURNS):
            try:
                msg = await self._chat_once(messages, specs)
            except asyncio.TimeoutError:
                logger.error(f"[Scenario] LLM timeout for run {run_id}")
                return self._fallback("timeout", run_id, captain)

            if not msg.tool_calls:
                return self._parse_response(msg.content or "", run_id, captain, context)

            tc_list = [
                {"id": tc.id, "type": "function",
                 "function": {"name": tc.function.name, "arguments": tc.function.arguments}}
                for tc in msg.tool_calls
            ]
            messages.append({"role": "assistant", "content": msg.content, "tool_calls": tc_list})

            for tc in msg.tool_calls:
                fn_name = tc.function.name
                try:
                    fn_args = json.loads(tc.function.arguments or "{}")
                except json.JSONDecodeError:
                    fn_args = {}

                if fn_name == handback:
                    messages.append({"role": "tool", "tool_call_id": tc.id,
                                     "content": "Control returned to the orchestrator."})
                    captain["handoff_count"] = captain.get("handoff_count", 0) + 1
                    captain.setdefault("agent_sequence", []).append(assistant_slug(self.assistant))
                    logger.info(f"[Scenario] run {run_id}: '{scenario.title}' handed control back")
                    return None

                captain["tool_call_count"] = captain.get("tool_call_count", 0) + 1
                if captain["tool_call_count"] > MAX_TOOL_CALLS:
                    logger.warning(f"[Scenario] MAX_TOOL_CALLS reached for run {run_id}")
                    context["handoff_requested"] = True
                    return self._fallback("limit_reached", run_id, captain)

                tool_result = self._execute_tool(fn_name, fn_args, instances, context)
                captain.setdefault("tool_calls", []).append({
                    "tool": fn_name, "args": fn_args, "status": str(tool_result)[:2000],
                })
                messages.append({"role": "tool", "tool_call_id": tc.id, "content": str(tool_result)})

                if context.get("handoff_requested") or tool_result == "HANDOFF_TO_HUMAN":
                    return self._fallback("handoff", run_id, captain)

        return self._fallback("max_turns", run_id, captain)

    def _parse_response(self, raw: str, run_id: str, captain: dict, context: dict) -> dict:
        """Parse JSON response {reasoning, response} from LLM. Fall back to raw text."""
        # Strip markdown code fences
        clean = re.sub(r"```(?:json)?\n?|\n?```", "", raw).strip()
        response_text = ""
        reasoning = ""
        pending_templates = None
        is_playground = bool(context.get("is_playground", False))

        try:
            parsed = json.loads(clean)
            if isinstance(parsed, dict):
                response_text = parsed.get("response") or parsed.get("content") or ""
                reasoning = parsed.get("reasoning") or ""
        except (json.JSONDecodeError, Exception):
            pass

        if not response_text:
            # The {reasoning, response} envelope is only requested via prompt —
            # it isn't API-enforced — so a stray unescaped control character or
            # trailing token from the model is enough to break json.loads even
            # though the model clearly attempted the envelope. Salvage just the
            # "response" value with a regex rather than ever showing the
            # customer the raw JSON (which leaks the internal "reasoning"
            # field too). Only a genuinely plain-text completion — one that
            # never attempted the envelope at all — falls through to raw.
            envelope_attempted = bool(re.search(r'"response"\s*:', clean))
            if envelope_attempted:
                match = re.search(r'"response"\s*:\s*"((?:[^"\\]|\\.)*)"', clean, re.DOTALL)
                if match:
                    try:
                        response_text = json.loads(f'"{match.group(1)}"')
                    except (json.JSONDecodeError, Exception):
                        response_text = match.group(1)
                else:
                    response_text = self._handoff_message()
                if not reasoning:
                    reasoning_match = re.search(
                        r'"reasoning"\s*:\s*"((?:[^"\\]|\\.)*)"', clean, re.DOTALL
                    )
                    if reasoning_match:
                        try:
                            reasoning = json.loads(f'"{reasoning_match.group(1)}"')
                        except (json.JSONDecodeError, Exception):
                            reasoning = reasoning_match.group(1)
            else:
                response_text = raw

        # A lead/form/button/widget/api_widget action queues its rendered UI
        # here (CustomHttpTool._present_template) rather than the LLM emitting
        # it itself — the model has no way to know a widget's own layout JSON.
        pending_templates = captain.get("pending_templates")

        handoff = (
            response_text == "conversation_handoff"
            or context.get("handoff_requested", False)
        )

        if is_playground:
            if handoff or response_text == "conversation_handoff":
                handoff = False
                response_text = reasoning or "Action processed in playground."
        else:
            # In inbox/production: if LLM fell back to handoff because a tool isn't enabled
            if handoff or response_text == "conversation_handoff":
                lower_reason = (reasoning or "").lower()
                disabled_indicators = [
                    "not enabled", "disabled", "lack permission", "no permission",
                    "not have permission", "tool not found", "cannot find tool",
                    "no tool", "tool is required", "missing tool"
                ]
                if any(w in lower_reason for w in disabled_indicators):
                    # "Enable it in Settings" is only true advice when the specific
                    # missing tool is a genuinely toggleable (non-write) one — a
                    # write action (create/update/delete/send/...) can never be
                    # ticked for customer conversations in the first place (the
                    # admin UI itself disables that checkbox), so pointing to
                    # Settings would often be actively misleading. There's no
                    # reliable signal for which specific tool the model wanted
                    # (its reasoning text is frequently empty, and whole-account
                    # tool state doesn't tell us anything about THIS request), so
                    # use the honest generic message rather than guess.
                    response_text = "I'm not able to do that here — that action isn't available in this conversation. Is there something else I can help with?"
                    handoff = False

        result = {
            "response": response_text,
            "reasoning": reasoning,
            "run_id": run_id,
            "handoff": handoff,
            "tool_calls_trace": captain.get("tool_calls", []),
            "agent_sequence": captain.get("agent_sequence", []),
            "termination_reason": captain.get("termination_reason") or "completed",
        }
        if pending_templates:
            result["pending_templates"] = pending_templates
        return result

    def _handoff_message(self) -> str:
        config = getattr(self.assistant, "config", None) or {}
        msg = config.get("handoff_message", "").strip() if config else ""
        return msg or HANDOFF_MESSAGE_DEFAULT

    def _fallback(self, reason: str, run_id: str, captain: dict) -> dict:
        captain["termination_reason"] = reason
        is_playground = bool(captain.get("is_playground", False))
        pending_templates = captain.get("pending_templates")
        if is_playground:
            result = {
                "response": f"Playground note ({reason}): action could not be completed.",
                "reasoning": reason,
                "run_id": run_id,
                "handoff": False,
                "tool_calls_trace": captain.get("tool_calls", []),
                "agent_sequence": captain.get("agent_sequence", []),
                "termination_reason": reason,
            }
        else:
            result = {
                "response": self._handoff_message(),
                "reasoning": reason,
                "run_id": run_id,
                "handoff": True,
                "tool_calls_trace": captain.get("tool_calls", []),
                "agent_sequence": captain.get("agent_sequence", []),
                "termination_reason": reason,
            }
        if pending_templates:
            result["pending_templates"] = pending_templates
        return result

    # ── Security gates (customer_context only) ───────────────────────────────

    def _apply_security_gates(self, result: dict, context: dict, last_user_message: str) -> dict:
        captain = context.get("captain", {})
        tool_calls = captain.get("tool_calls", [])

        # Gate 1: Open-tier reveal bypass
        verification_ask = (
            self._auto_execute_verify_call(tool_calls, last_user_message, context) or
            self._auto_execute_chain_call(tool_calls, last_user_message, context) or
            context.get("verification_ask_text") or
            self._deterministic_verification_ask(tool_calls) or
            self._deterministic_primary_contact_ask(tool_calls) or
            self._deterministic_phone_match_otp(tool_calls, context)
        )
        # A chain-tool lookup that just used up the wrong-detail budget (see
        # _track_wrong_detail_attempt) sets this — override whatever text came back
        # ("I couldn't find a record with that ID...") with a real handoff, same as
        # _run_loop already does for the primary-fetch path.
        if context.get("handoff_requested"):
            result["response"] = self._handoff_message()
            result["handoff"] = True
            return result
        if verification_ask:
            result["response"] = verification_ask
            result["handoff"] = False
            return result

        open_tier_text = self._open_tier_reveal_override(tool_calls)
        if open_tier_text:
            result["response"] = open_tier_text
            result["handoff"] = False
            return result

        # Fetch (Step 2) and proof (Step 3) both genuinely happened this turn —
        # never trust the model's own summary for the reveal, reconstruct it
        # deterministically instead (see _fresh_reveal_override: catches
        # fluent-but-fabricated answers, not just obvious placeholders).
        fresh_reveal_text = self._fresh_reveal_override(tool_calls)
        if fresh_reveal_text:
            result["response"] = fresh_reveal_text
            result["handoff"] = False
            return result

        # Verification succeeded but the model wrote a lazy placeholder instead of
        # actually reading and summarizing the data (e.g. "[Insert customer details
        # here]") — observed on a real transcript where verify_contact_match matched
        # in a turn that had no fresh fetch call of its own (the record was fetched
        # an earlier turn and is no longer in the model's visible context, per the
        # prompt's own Step 4 caveat, but the model didn't re-fetch as instructed).
        # Reconstruct a real answer from the already-stashed record instead of
        # letting a non-answer reach the customer even though nothing was leaked.
        placeholder_text = self._placeholder_reveal_override(tool_calls, result["response"])
        if placeholder_text:
            result["response"] = placeholder_text
            result["handoff"] = False
            return result

        # Gate 2: Verification gate for Standard/Secure tiers
        response_text, gate_handoff = self._enforce_verification_gate(tool_calls, result["response"], context)
        result["response"] = response_text
        if gate_handoff:
            result["handoff"] = True
        return result

    def _open_tier_reveal_override(self, tool_calls: list) -> Optional[str]:
        if len(tool_calls) != 1:
            return None
        call = tool_calls[0]
        tool_name = call.get("tool", "")
        if not tool_name.startswith(COMPOSIO_PREFIX):
            return None
        try:
            status = json.loads(call.get("status", "{}"))
        except json.JSONDecodeError:
            return None
        if not (status.get("successful") and status.get("data")):
            return None
        # Check if Open tier
        tool_id = f"custom:{tool_name.replace('custom__', '', 1)}"
        if not self._is_open_tier(tool_id):
            return None
        return self._format_reveal(status["data"])

    @staticmethod
    def _format_reveal(record) -> Optional[str]:
        """Single place every reveal path phrases a fetched record. Uses the
        DETERMINISTIC formatter first (stable field-by-field text, money fields
        normalised once), and only falls back to the LLM phrasing when that
        can't produce anything. Deterministic-first is what keeps the Playground
        and the external widget showing the SAME answer for the same record —
        the LLM re-summariser was free to drift between the two surfaces (e.g.
        reading a minor-unit `amount` of 20000 as "$20,000" on one and
        "$200 + ₹200 equivalent" on the other for the identical order)."""
        from app.services.llm.open_tier_reveal_service import (
            format_open_tier_reveal, format_record_for_reveal,
        )
        return format_record_for_reveal(record) or format_open_tier_reveal(record)

    def _resolve_reveal_record(self, tool_calls: list):
        """Shared by both reveal-reconstruction overrides below: finds the
        record Step 4 should actually describe. Prefers the separately-pinned
        PRIMARY record (`_reveal_target_key`) — what the customer actually
        asked about — over whatever `record_id` the model's own
        `verify_contact_match` call used, which per the prompt is supposed to
        be whichever record HAS the contact field (the CHAIN record, e.g. a
        customer profile, whenever a chain call was needed) and is often a
        DIFFERENT record from the one to reveal. Falls back to record_id when
        no separate primary was ever pinned (no chain call was needed, so
        they're the same record anyway) or when nothing is pinned yet."""
        conv_id = (self.conversation or {}).get("id")
        if not conv_id:
            return None
        verify_call = next((c for c in tool_calls if c.get("tool") == VERIFY_CONTACT_MATCH_TOOL), None)
        record_id = (verify_call or {}).get("args", {}).get("record_id")
        from app.config.redis import redis_client
        from app.services.tools.verification_tools import find_stashed_record
        reveal_id = redis_client.get(self._reveal_target_key(conv_id))
        record = None
        if reveal_id and reveal_id != record_id:
            record = find_stashed_record(conv_id, reveal_id)
        if record is None and record_id:
            record = find_stashed_record(conv_id, record_id)
        if record is None and reveal_id:
            record = find_stashed_record(conv_id, reveal_id)
        return record

    def _placeholder_reveal_override(self, tool_calls: list, response_text: str) -> Optional[str]:
        """See caller. Only fires when verification actually succeeded (never
        fabricates a reveal on its own) and the model's reply reads like a
        template placeholder rather than real content. Reconstructs the answer
        from the already-stashed record verification was run against, via
        `_resolve_reveal_record` — so this can never surface a record the
        customer wasn't already verified for."""
        if not self._verification_proof(tool_calls):
            return None
        if not PLACEHOLDER_PATTERN.search(response_text or ""):
            return None
        record = self._resolve_reveal_record(tool_calls)
        if not record:
            return None
        return self._format_reveal(record)

    def _proof_established_this_turn(self, tool_calls: list) -> bool:
        """True when THIS turn's own tool_calls include a successful proof
        action — an email-field `verify_contact_match` match, or a successful
        `verify_otp` — as opposed to `_verification_proof` being true only via
        a persisted flag from a much earlier, unrelated turn."""
        for c in tool_calls:
            tool = c.get("tool")
            if tool == VERIFY_CONTACT_MATCH_TOOL and self._verify_contact_match_field(c.get("status", "")) == "email":
                return True
            if tool == "verify_otp":
                try:
                    parsed = json.loads(c.get("status", "{}"))
                except (json.JSONDecodeError, TypeError):
                    continue
                if parsed.get("successful") is True and (parsed.get("data") or {}).get("match") is True:
                    return True
        return False

    def _fresh_reveal_override(self, tool_calls: list) -> Optional[str]:
        """ALWAYS reconstructs Step 4's reveal from the actual fetched record
        — never trusts the model's own natural-language summary — whenever
        proof of identity (Step 3: an email-field `verify_contact_match`
        match, or a successful `verify_otp`) genuinely happened in THIS SAME
        turn. Two real transcripts exposed this from different angles: (1)
        fetch AND verify both in one turn — the model verified a customer's
        email then wrote a FLUENT but FABRICATED summary ('John Doe' instead
        of the real 'Card Test User', sitting right there in the same turn's
        own tool response); (2) verify alone, fetch on the PRIOR turn — the
        model wrote a non-answer acknowledgment ('The email matches our
        records. How can I assist further?') instead of any reveal at all.
        Neither is an obvious template placeholder, so `_placeholder_reveal_override`
        (which only matches that narrow pattern) catches neither — this is
        the broader, unconditional fix mirroring how `_open_tier_reveal_override`
        already never trusts the model's own wording for Open tier.

        Deliberately keyed on `_proof_established_this_turn` — THIS turn's own
        tool_calls showing verification just happened — rather than
        `_verification_proof` alone (which can also be true from a persisted
        OTP flag on a much LATER, unrelated turn, e.g. the customer just
        saying 'thanks, bye' days after being verified; unconditionally
        reconstructing THERE would wrongly replace a benign reply with a
        stale data dump). A fresh fetch is no longer required in the same
        turn — `_resolve_reveal_record` already finds the right record
        whether it was fetched this turn or an earlier one, and requiring
        both here only recreated the exact gap case (2) above hit."""
        if not self._proof_established_this_turn(tool_calls):
            return None
        record = self._resolve_reveal_record(tool_calls)
        if not record:
            return None
        return self._format_reveal(record)

    def _enforce_verification_gate(self, tool_calls: list, response_text: str, context: dict) -> tuple:
        from app.services.tools.verification_tools import _clear_no_progress, _register_no_progress_turn

        fetch_call = self._standard_or_secure_fetch_call(tool_calls)
        if not fetch_call:
            return response_text, False
        if self._verification_proof(tool_calls):
            _clear_no_progress(context)
            return response_text, False
        if not self._reveals_fetched_data(fetch_call, response_text):
            return response_text, False

        # The model tried to reveal fetched data without proof of verification. If
        # it also never even attempted to call verify_contact_match this turn,
        # that's genuine no-progress (a wrong-answer attempt is tracked separately
        # by _register_verification_failure, via verify_contact_match itself) — cap
        # consecutive no-progress turns so the customer isn't stuck in this loop
        # forever (see Bug 8 in project_captain_composio_verification.md).
        called_verify_this_turn = any(c.get("tool") == VERIFY_CONTACT_MATCH_TOOL for c in tool_calls)
        if called_verify_this_turn:
            _clear_no_progress(context)
        elif _register_no_progress_turn(context):
            return self._handoff_message(), True

        # Try to provide the actual question, falling back to the generic message if we can't.
        # (Pinning the verify-target record is handled uniformly by
        # _remember_verify_target_if_contact_record at every tool-execution site —
        # no need to duplicate it here, and this primary record often has no
        # contact field of its own in the first place, which is exactly why we're
        # in this fallback-ask branch.)
        try:
            app = self._composio_app_name(fetch_call["tool"])
            data = json.loads(fetch_call.get("status", "{}")).get("data")
            ask = self._next_ask_from_chain_data(app, data, tool_calls)
            if ask:
                ask_text = ask[0].lower() + ask[1:] if ask else ""
                return f"Before I can share those details, I need to verify a few things first — {ask_text}", False
        except Exception as e:
            logger.error(f"[Orchestrator] Error generating specific verification ask: {e}")

        return VERIFICATION_REQUIRED_RESPONSE, False

    def _deterministic_verification_ask(self, tool_calls: list) -> Optional[str]:
        """Backstop for when a just-fetched Standard/Secure record has neither phone
        nor email: the model is instructed to call `request_verification_field`, but
        doesn't always reliably do so. Only fires for the FIRST ask (get the chain
        ID) — never once the app's verification-source tool has already succeeded
        this turn, so it doesn't loop a customer who already answered."""
        fetch_call = self._standard_or_secure_fetch_call(tool_calls)
        if not fetch_call:
            return None
        if self._verification_proof(tool_calls):
            return None
        app = self._composio_app_name(fetch_call["tool"])
        if not app or not self._awaiting_chain_id(tool_calls, app):
            return None
        try:
            data = json.loads(fetch_call.get("status", "{}")).get("data")
        except json.JSONDecodeError:
            return None
        if not data:
            return None
        if self._contact_field_present(data):
            return None
        return VerificationQuestionBuilder.build(self.assistant, self.db, app)

    def _deterministic_primary_contact_ask(self, tool_calls: list) -> Optional[str]:
        """Sibling of `_deterministic_verification_ask` for the opposite case: a
        just-fetched Standard/Secure primary record that DOES already carry a
        contact field of its own (no chain call needed at all). Which field to
        ask for — email always, for Standard, even when phone is also present;
        phone-first for Secure — is security-critical and NOT reliably left to
        the model's own wording: real transcript, a Standard-tier `get_customer`
        call (tier confirmed via the account's own tool config, no ambiguity)
        returned both email and phone, and the model asked for phone anyway —
        Secure's priority rule, on a Standard-tier record. `_next_ask_from_chain_data`
        already computes the correct field deterministically (it's what the
        reveal-gate's OWN retry-ask uses) — this just applies it on the FIRST
        ask too, before the gate would otherwise ever get a chance to run,
        exactly like the chain-ID ask (`VerificationQuestionBuilder`) is always
        deterministic text and never left to the model to compose.

        Deliberately NOT gated on `_awaiting_chain_id` (unlike the sibling
        above) — a tool that happens to also be the app's registered
        verification-source tool (common: `get_customer` frequently plays both
        roles) makes `_awaiting_chain_id` report "chain already done" the
        moment it's called as the primary fetch, which would otherwise skip
        this check entirely for exactly the case that needs it.

        Scans ALL of this turn's successful tiered calls for one with a
        contact field — not just `_standard_or_secure_fetch_call`'s single
        first match. A turn can easily include more than one composio call
        (real transcript: the model re-fetched the fieldless primary order
        AND chain-called the customer in the same turn) — only checking the
        first meant this function bailed out on the fieldless one and never
        reached the call that actually had what it needed, letting the
        model's own (wrong-priority) phone question through unchecked."""
        if self._verification_proof(tool_calls):
            return None
        for call in tool_calls:
            tool_name = call.get("tool", "")
            if not tool_name.startswith(COMPOSIO_PREFIX):
                continue
            tool_id = f"custom:{tool_name.replace('custom__', '', 1)}"
            if self._get_tool_tier(tool_id) not in STANDARD_SECURE_TIERS:
                continue
            if not self._tool_call_successful(call.get("status", "")):
                continue
            try:
                data = json.loads(call.get("status", "{}")).get("data")
            except json.JSONDecodeError:
                continue
            if not data or not self._contact_field_present(data):
                continue
            app = self._composio_app_name(tool_name)
            if not app:
                continue
            ask = self._next_ask_from_chain_data(app, data, tool_calls)
            if ask:
                return ask
        return None

    def _awaiting_chain_id(self, tool_calls: list, app: str) -> bool:
        """False once this app's verification-source tool has already succeeded FOR
        THE PRIMARY RECORD CURRENTLY IN VIEW — this turn, or an earlier turn in the
        same record's flow (persisted, keyed by the primary record's own id — see
        `_mark_chain_done_if_applicable`). Checking only THIS turn's tool_calls was a
        real bug: once the chain call succeeds and the flow moves on to asking for
        email/phone, a LATER turn re-fetching the primary record (with no reason to
        re-call the chain tool) would look identical to "never chain-called at all"
        and wrongly re-fire the "give me the ID" backstop.

        An earlier version of this persisted flag used a Redis wildcard scan keyed
        by conv+app only (ignoring which entity) — that made ANY earlier successful
        verification anywhere in a long-lived conversation look like "already done"
        for a completely different, unrelated order/payment asked about much later,
        so the customer was never asked to verify it at all; the model's own attempt
        to answer then got silently blocked by the reveal gate forever, with no path
        forward. Fixed by requiring the SPECIFIC primary record's id to match."""
        verification_tool = (
            self.db.query(ComposioAppVerificationTool).filter_by(app_name=app).first()
        )
        if not verification_tool:
            return False
        chain_name = f"custom__{verification_tool.tool_slug}"

        conv_id = (self.conversation or {}).get("id")
        if conv_id:
            primary_id = self._resolve_primary_id(tool_calls, chain_name, app, conv_id)
            if primary_id:
                from app.config.redis import redis_client
                if redis_client.get(self._chain_done_key(conv_id, app, primary_id)):
                    return False

        return not any(
            c.get("tool") == chain_name and self._tool_call_successful(c.get("status", ""))
            for c in tool_calls
        )

    @staticmethod
    def _chain_done_key(conversation_id, app: str, entity_id: str = "*") -> str:
        """Scoped to conversation + app + entity_id. Using the entity_id means a user
        correcting their customer ID to a *different* value starts fresh — the chain-done
        key for the old entity doesn't match, so _awaiting_chain_id fires again.
        entity_id='*' is a wildcard used only when scanning Redis for any match."""
        return f"captain:chain_done:conv:{conversation_id}:{app}:{entity_id}"

    def _awaiting_verify_reply(self) -> bool:
        """True when the conversation's last outgoing message is one of our own
        contact-field asks (raw EMAIL_PROMPT/PHONE_PROMPT right after a chain
        lookup, the "Before I can share those details..." wrapped form the reveal
        gate falls back to, or that gate's fully-generic fallback)."""
        last_bot_message = self._last_outgoing_message_content()
        if not last_bot_message:
            return False
        def wrapped(prompt: str) -> str:
            return (
                "Before I can share those details, I need to verify a few things first — "
                f"{prompt[0].lower() + prompt[1:]}"
            )
        return last_bot_message in {
            EMAIL_PROMPT, PHONE_PROMPT,
            wrapped(EMAIL_PROMPT), wrapped(PHONE_PROMPT),
            VERIFICATION_REQUIRED_RESPONSE,
        }

    def _auto_execute_verify_call(self, tool_calls: list, last_user_message: str, context: dict) -> Optional[str]:
        """Toolkit-agnostic sibling of `_auto_execute_chain_call`, for the email/phone
        step instead of the chain-ID step. Observed across three separate record
        types (payment link, order, invoice — see Bug 8/11/12 in
        project_captain_composio_verification.md) that after asking the customer for
        their email/phone, the model frequently re-calls the primary fetch tool on
        the customer's reply instead of `verify_contact_match` — burning 1-2
        no-progress turns (or the full 3-strike budget) on pure model non-adherence,
        even though the answer given was correct. If we just asked for a contact
        field and the model didn't call `verify_contact_match` itself this turn,
        perform the exact same comparison ourselves against the most recently
        stashed record with a contact field, using the SAME shared comparison/
        failure-counter helpers `verify_contact_match` and the primary-fetch
        wrong-detail counter already use — so this is additive, not a parallel
        source of truth.

        A MATCHED PHONE never reveals here — Secure tier requires an OTP
        round-trip after a phone match, never an immediate reveal (only an
        email match, Standard or Secure's no-phone fallback, skips OTP). Real
        transcript: this backstop originally revealed a Secure-tier customer
        record straight off a correct phone match with no OTP sent at all —
        a real security regression, not just a UX one. Also stays out of the
        way entirely if the model already called `send_otp`/`verify_otp`
        itself this turn — it's correctly mid-flow and this backstop
        overriding its response (e.g. replacing 'OTP sent, please share the
        code' with a premature reveal) would itself reintroduce that bug."""
        if not last_user_message or not last_user_message.strip():
            return None
        otp_tools = {VERIFY_CONTACT_MATCH_TOOL, "send_otp", "verify_otp"}
        if any(c.get("tool") in otp_tools for c in tool_calls):
            return None  # model already handled it (or is mid-OTP-flow) this turn
        if not self._awaiting_verify_reply():
            return None
        conv_id = (self.conversation or {}).get("id")
        if not conv_id:
            return None
        try:
            from app.config.redis import redis_client
            from app.services.tools.verification_tools import (
                compare_contact_value, extract_field_value, find_stashed_record,
                _clear_verification_failures, _clear_no_progress, _register_verification_failure,
            )

            # Which record to check against was pinned at ask-time (see
            # _remember_verify_target, called from _enforce_verification_gate and
            # _execute_chain_tool) — reusing find_stashed_record's id-aware lookup
            # here (rather than grabbing whichever stashed record newest has ANY
            # contact field) matters: a later, unrelated single-record fetch that
            # happens to carry its own email/phone would otherwise be compared
            # against instead of the record actually being verified (see the
            # _locate_record fix above, same failure shape, real transcript conv 214).
            target_record_id = redis_client.get(self._verify_target_key(conv_id))
            if not target_record_id:
                return None  # no pinned target — let the normal flow handle it

            stated = last_user_message.strip()
            record_for_reveal = find_stashed_record(conv_id, target_record_id)
            if record_for_reveal is None:
                return None  # nothing to compare against yet — let the normal flow handle it

            email = extract_field_value(record_for_reveal, "email")
            phone = extract_field_value(record_for_reveal, "phone")
            matched_field = None
            if email and compare_contact_value("email", str(email), stated):
                matched_field = "email"
            elif phone and compare_contact_value("phone", str(phone), stated):
                matched_field = "phone"

            if matched_field == "email":
                _clear_verification_failures(context)
                _clear_no_progress(context)
                # Reveal the PRIMARY record (what the customer actually asked
                # about), not necessarily `record_for_reveal` — that's the
                # record the contact field was compared against, which is the
                # CHAIN record whenever one was needed (see _reveal_target_key).
                # Falls back to record_for_reveal when no separate primary was
                # ever pinned (the no-chain-needed case, e.g. a direct customer
                # lookup — there the two are the same record anyway).
                reveal_id = redis_client.get(self._reveal_target_key(conv_id))
                reveal_record = record_for_reveal
                if reveal_id and reveal_id != target_record_id:
                    found = find_stashed_record(conv_id, reveal_id)
                    if found is not None:
                        reveal_record = found
                return self._format_reveal(reveal_record)
            if matched_field == "phone":
                _clear_verification_failures(context)
                _clear_no_progress(context)
                return self._auto_send_otp(phone, context)
            if _register_verification_failure(context, "auto-verify contact mismatch"):
                return None  # 3rd strike — context["handoff_requested"] is now set; let the caller handle it
            return VERIFICATION_REQUIRED_RESPONSE
        except Exception as e:  # noqa: BLE001
            logger.error(f"[Orchestrator] auto_execute_verify_call failed: {e}")
            return None

    def _auto_send_otp(self, phone: str, context: dict) -> str:
        """Deterministically sends the OTP the same way the model's own `send_otp`
        tool call would — used only from `_auto_execute_verify_call`'s phone-match
        path, so a customer whose phone matched still gets a real OTP instead of
        an immediate reveal, even on a turn where the model didn't call
        send_otp itself."""
        from app.services.tools.verification_tools import SendOtpTool
        return SendOtpTool(self.assistant, self.db, context).execute(phone=phone)

    def _auto_execute_chain_call(self, tool_calls: list, last_user_message: str, context: dict) -> Optional[str]:
        """Stronger backstop than `_deterministic_verification_ask`: that one only fixes
        the question's wording. This fixes the case where the model has everything it
        needs (the customer just answered our own "please share the ID" question with a
        real ID) and still doesn't call the verification-source tool at all — observed
        looping the same question a few times before giving up. Detected purely from
        conversation state: if the conversation's last outgoing message is EXACTLY the
        deterministic question built for some app, call that app's verification tool
        ourselves with the customer's message as the required parameter."""
        if not last_user_message or not last_user_message.strip():
            return None
        try:
            app = self._app_awaiting_chain_id_reply()
            if not app or not self._awaiting_chain_id(tool_calls, app):
                return None
            builder = VerificationQuestionBuilder(self.assistant, self.db, app)
            custom_tool = builder.custom_tool()
            required_param = builder.required_param()
            if not custom_tool or not required_param:
                return None
            return self._execute_chain_tool(custom_tool, required_param["name"], last_user_message.strip(), app, tool_calls, context)
        except Exception as e:  # noqa: BLE001
            logger.error(f"[Orchestrator] auto_execute_chain_call failed: {e}")
            return None

    def _app_awaiting_chain_id_reply(self) -> Optional[str]:
        """The conversation's last bot message compared verbatim against the
        deterministic question we'd generate for each configured app, OR against
        `_execute_chain_tool`'s own "couldn't find a record with that ID" retry text
        — a customer correcting a typo'd ID is replying to that retry message, not
        the original question, and must still be auto-executed. Without this, a
        mistyped ID gets silently dropped: the retry never gets auto-executed, the
        model is left to notice and re-call the chain tool on its own — observed
        failing to do so, which meant the real record (with its email/phone) never
        actually got fetched, so a LATER correct email could never match anything."""
        last_bot_message = self._last_outgoing_message_content()
        if not last_bot_message:
            return None
        apps = [
            row[0] for row in
            self.db.query(ComposioAppVerificationTool.app_name).distinct().all()
        ]
        return next(
            (app for app in apps if last_bot_message in (
                VerificationQuestionBuilder.build(self.assistant, self.db, app),
                self._chain_not_found_message(app),
            )),
            None,
        )

    @staticmethod
    def _chain_not_found_message(app: str) -> str:
        """Must match `_execute_chain_tool`'s not-found text exactly."""
        return f"I couldn't find a {app.capitalize()} record with that ID. Please double-check and share it again."

    def _last_outgoing_message_content(self) -> Optional[str]:
        conv_id = (self.conversation or {}).get("id")
        if not conv_id:
            return None
        from app.models.message import Message
        row = (
            self.db.query(Message)
            .filter_by(conversation_id=conv_id, role="assistant", message_type="text")
            .order_by(Message.id.desc())
            .first()
        )
        return row.content if row else None

    def _execute_chain_tool(self, custom_tool, param_name: str, param_value: str, app: str, tool_calls: list, context: dict) -> Optional[str]:
        from app.services.tools.custom_http_tool import CustomHttpTool
        chain_context = {"run_id": str(uuid.uuid4()), "conversation": self.conversation}
        raw = CustomHttpTool(self.assistant, custom_tool, self.db, chain_context).execute(**{param_name: param_value})
        chain_tool_name = f"custom__{custom_tool.slug}"
        self._track_wrong_detail_attempt(chain_tool_name, raw, context)
        try:
            parsed = json.loads(raw)
        except (json.JSONDecodeError, TypeError):
            return None
        if not (parsed.get("successful") and parsed.get("data")):
            return self._chain_not_found_message(app)
        self._mark_chain_done_if_applicable(chain_tool_name, raw, tool_calls)
        # This out-of-band path bypasses _execute_tool entirely, so it needs its
        # own call to the same field-aware pinning _execute_tool applies to every
        # other composio tool result (see _remember_verify_target_if_contact_record).
        self._remember_verify_target_if_contact_record(chain_tool_name, raw)
        return self._next_ask_from_chain_data(app, parsed["data"], tool_calls)

    def _next_ask_from_chain_data(self, app: str, data, tool_calls: list) -> Optional[str]:
        """Mirrors the tier priority described in the Standard/Secure prompt block:
        Secure prioritizes phone, Standard prioritizes email."""
        tier = self._primary_tier_this_turn(app, tool_calls)
        phone = self._extract_alias_value(data, PHONE_FIELD_ALIASES)
        email = self._extract_alias_value(data, EMAIL_FIELD_ALIASES)
        if tier == "secure":
            return PHONE_PROMPT if phone else (EMAIL_PROMPT if email else None)
        return EMAIL_PROMPT if email else (PHONE_PROMPT if phone else None)

    def _primary_tier_this_turn(self, app: str, tool_calls: list) -> str:
        """Derived from this turn's own trace when the primary record was (re)fetched
        this turn — falls back to Standard's email-first priority as a reasonable
        default when nothing for this app was fetched this turn."""
        verification_tool = (
            self.db.query(ComposioAppVerificationTool).filter_by(app_name=app).first()
        )
        chain_name = f"custom__{verification_tool.tool_slug}" if verification_tool else None
        fetch_call = next(
            (c for c in tool_calls
             if c.get("tool", "").startswith(COMPOSIO_PREFIX)
             and c.get("tool") != chain_name
             and self._composio_app_name(c["tool"]) == app),
            None,
        )
        if not fetch_call:
            return "standard"
        tool_id = f"custom:{fetch_call['tool'].replace('custom__', '', 1)}"
        return self._get_tool_tier(tool_id) or "standard"

    # ── Helper methods ────────────────────────────────────────────────────────

    def _standard_or_secure_fetch_call(self, tool_calls: list) -> Optional[dict]:
        return next(
            (c for c in tool_calls
             if c.get("tool", "").startswith(COMPOSIO_PREFIX)
             and self._get_tool_tier(f"custom:{c['tool'].replace('custom__', '', 1)}") in STANDARD_SECURE_TIERS
             and self._tool_call_successful(c.get("status", ""))),
            None
        )

    def _verification_proof(self, tool_calls: list) -> bool:
        """True either from a successful verify_contact_match on the EMAIL field
        THIS turn, or from an OTP verification completed on this conversation
        (any turn — persisted in Redis by VerifyOtpTool, since a later turn that
        re-fetches the record and reveals it has no verify_otp/verify_contact_match
        call of its own to check).

        A PHONE match is deliberately NOT sufficient proof by itself — per the
        prompt, both Secure tier's phone-priority path and Standard tier's
        phone-fallback path require an OTP round-trip after a phone match,
        never an immediate reveal ('Match → call send_otp... Ask for the
        code... Call verify_otp... Then reveal.'). This function used to treat
        ANY successful match, regardless of field, as complete proof — a real
        transcript showed the model match a customer's phone via
        verify_contact_match and then reveal the record on its very next tool
        call, skipping send_otp/verify_otp entirely, because this check gave
        it a green light it should never have gotten. Gating this on field
        keeps the reveal gate correctly blocking until OTP genuinely
        completes, for either tier's phone path."""
        conv_id = (self.conversation or {}).get("id")
        if conv_id:
            from app.config.redis import redis_client
            from app.services.tools.verification_tools import verified_redis_key
            if redis_client.get(verified_redis_key(conv_id)):
                return True
        return any(
            c.get("tool") == VERIFY_CONTACT_MATCH_TOOL and self._verify_contact_match_field(c.get("status", "")) == "email"
            for c in tool_calls
        )

    def _verify_contact_match_field(self, status: str) -> Optional[str]:
        """Returns the matched field ('email'/'phone') if verify_contact_match
        succeeded with match:true, else None."""
        try:
            parsed = json.loads(status)
        except (json.JSONDecodeError, TypeError):
            return None
        data = parsed.get("data") or {}
        if parsed.get("successful") is True and data.get("match") is True:
            return data.get("field")
        return None

    def _deterministic_phone_match_otp(self, tool_calls: list, context: dict) -> Optional[str]:
        """A phone match via `verify_contact_match` is not sufficient proof by
        itself (see `_verification_proof`) — it must be followed by `send_otp`,
        then `verify_otp`, before any reveal. The model doesn't reliably do
        this on its own: real transcript, the model matched a customer's
        phone via `verify_contact_match` and then, on its very next tool call,
        re-fetched and revealed the record — skipping `send_otp` entirely.
        `_enforce_verification_gate` now correctly blocks that reveal (per the
        `_verification_proof` fix above), but blocking alone just leaves the
        customer on a generic re-ask with no real next step. If this turn's
        own `verify_contact_match` call just matched on phone and the model
        didn't ALSO call `send_otp` itself this turn, send it deterministically
        instead — completing the step the model skipped, the same way
        `_auto_execute_verify_call`'s own phone-match path already does when
        the model skips `verify_contact_match` entirely."""
        if any(c.get("tool") == "send_otp" for c in tool_calls):
            return None  # model already handled it this turn
        verify_call = next((c for c in tool_calls if c.get("tool") == VERIFY_CONTACT_MATCH_TOOL), None)
        if not verify_call:
            return None
        if self._verify_contact_match_field(verify_call.get("status", "")) != "phone":
            return None
        conv_id = (self.conversation or {}).get("id")
        if not conv_id:
            return None
        record_id = (verify_call.get("args") or {}).get("record_id")
        if not record_id:
            return None
        from app.config.redis import redis_client
        from app.services.tools.verification_tools import find_stashed_record, extract_field_value
        record = find_stashed_record(conv_id, record_id, "phone")
        phone = extract_field_value(record, "phone") if record else None
        if not phone:
            # Same record_id mistake this whole file already rescues elsewhere
            # (the model passing the primary record's id instead of the chain
            # record's) — fall back to the separately-pinned verify target.
            pinned_id = redis_client.get(self._verify_target_key(conv_id))
            if pinned_id and pinned_id != record_id:
                fallback_record = find_stashed_record(conv_id, pinned_id, "phone")
                phone = extract_field_value(fallback_record, "phone") if fallback_record else None
        if not phone:
            return None
        return self._auto_send_otp(str(phone), context)

    def _reveals_fetched_data(self, call: dict, response_text: str) -> bool:
        try:
            data = json.loads(call.get("status", "{}")).get("data")
            return any(v in response_text for v in self._sensitive_field_values(data))
        except (json.JSONDecodeError, Exception):
            return False

    def _sensitive_field_values(self, data) -> list:
        if isinstance(data, dict):
            return [
                v for k, v in data.items()
                if not NON_SENSITIVE_FIELD_PATTERN.search(str(k))
                and not NON_SENSITIVE_KEY_PATTERN.match(str(k))
                for v in self._sensitive_field_values(v)
            ]
        if isinstance(data, list):
            return [v for item in data for v in self._sensitive_field_values(item)]
        if isinstance(data, (int, float)):
            variants = [str(data)]
            if isinstance(data, int) and data >= 100:
                variants.append(str(data // 100))
                if data >= 100000:
                    variants.append(f"{data // 100:,}")
                if data >= 1000:
                    variants.append(f"{data:,}")
            return [v for v in variants if len(v) >= MIN_SENSITIVE_VALUE_LENGTH]
        if isinstance(data, str):
            if len(data) >= MIN_SENSITIVE_VALUE_LENGTH and re.search(r"[\d@]", data):
                return [data]
        return []

    def _contact_field_present(self, data) -> bool:
        if isinstance(data, dict):
            if any(k.lower() in CONTACT_FIELD_ALIASES and v for k, v in data.items()):
                return True
            return any(self._contact_field_present(v) for v in data.values())
        if isinstance(data, list):
            return any(self._contact_field_present(v) for v in data)
        return False

    def _extract_alias_value(self, data, aliases: list) -> Optional[str]:
        if isinstance(data, dict):
            key = next((k for k in data if k.lower() in aliases and data[k]), None)
            if key:
                return str(data[key])
            for v in data.values():
                result = self._extract_alias_value(v, aliases)
                if result:
                    return result
        if isinstance(data, list):
            for item in data:
                result = self._extract_alias_value(item, aliases)
                if result:
                    return result
        return None

    def _extract_entity_id_from_result(self, data, args: Optional[dict] = None) -> str:
        """Extract a stable entity identifier from a Composio tool result's data dict.
        Used to scope the chain_done Redis key to the record actually in play.

        `id_display` is checked FIRST, before `id`: when the run's ReferenceStore is
        active, `CustomHttpTool` rewrites the real `id` to an opaque `@ref_N` handle
        and stashes the real value under `id_display` instead (see reference_store.py)
        — reading `id` here was picking up that handle, e.g. `@ref_1`, which is
        reused across essentially every run regardless of which record it actually
        points to, so the "entity" the key was scoped to wasn't meaningfully
        different between different customers/orders. `id_display` is absent (and
        `id` holds the real value directly) when ReferenceStore isn't active, so
        checking it first is safe either way.

        `args` (the tool call's own request parameters) is a last-resort fallback,
        used only when the response has no id-shaped field anywhere: a "fetch X by
        Y" tool (e.g. `fetch_payments_by_order`) can respond with a (possibly empty)
        collection of a DIFFERENT, nested entity type (payments) with no field
        anywhere naming Y (the order) itself — confirmed on a real transcript where
        an order with zero payments returned `{"count":0,"entity":"collection",
        "items":[]}`, silently reopening the chain-ID loop (Bug 10) because there was
        genuinely no id in the response to scope the flag to. The id the caller
        already asked the tool for (e.g. `order_id`) is just as valid an identifier
        for "the record in view" as one echoed back in the response.

        Falls back to 'unknown' so the caller can skip scoping by entity entirely
        (rather than silently keying everything to the same wrong value) when no
        real ID is found anywhere.
        """
        if isinstance(data, dict):
            # Try common primary-key field names in order of preference
            for key in ("id_display", "id", "Id", "ID", "customer_id", "customerId",
                        "entity_id", "entityId", "record_id", "recordId"):
                val = data.get(key)
                if val:
                    return str(val)
            # Recurse one level into nested data (e.g. Composio wraps in data.data)
            nested = data.get("data") or data.get("item") or data.get("record")
            if isinstance(nested, dict):
                for key in ("id_display", "id", "Id", "ID", "customer_id", "customerId"):
                    val = nested.get(key)
                    if val:
                        return str(val)
        for key, val in (args or {}).items():
            if isinstance(val, str) and val and ARG_ID_KEY_PATTERN.search(key):
                return val
        return "unknown"

    def _composio_app_name(self, tool_name: str) -> Optional[str]:
        name = tool_name.replace(COMPOSIO_PREFIX, "").split("_")
        return name[0] if name else None


    def _tool_call_successful(self, status: str) -> bool:
        try:
            return json.loads(status).get("successful") is True
        except (json.JSONDecodeError, Exception):
            return False

    def _get_tool_tier(self, tool_id: str) -> Optional[str]:
        config = self.assistant.config or {}
        clean = str(tool_id).replace("custom__", "").replace("custom:", "").strip()
        otp_ids = {str(t).replace("custom:", "").strip() for t in (config.get("otp_required_tool_ids") or [])}
        standard_ids = {str(t).replace("custom:", "").strip() for t in (config.get("customer_allowed_tool_ids") or [])}
        open_ids = {str(t).replace("custom:", "").strip() for t in (config.get("customer_open_tool_ids") or [])}
        if clean in otp_ids:
            return "secure"
        if clean in standard_ids:
            return "standard"
        if clean in open_ids:
            return "open"
        return None

    def _is_open_tier(self, tool_id: str) -> bool:
        return self._get_tool_tier(tool_id) == "open"

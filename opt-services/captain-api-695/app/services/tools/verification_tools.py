import json
import logging
import random
import re
import string
import threading
import requests
from app.services.tools.base_tool import BaseTool
from app.config.redis import redis_client
from app.config.settings import settings

OTP_TTL = 600  # 10 minutes
# How long a completed OTP verification counts as proof for this conversation.
# Chatwoot's equivalent (`customer_verified` on Conversation#additional_attributes)
# never expires on its own; we don't have a persistent column for it here, so a
# long-lived Redis flag is the closest equivalent without a migration.
VERIFIED_TTL = 7 * 24 * 60 * 60  # 7 days
logger = logging.getLogger(__name__)

PHONE_FIELD_ALIASES = ["phone", "contact", "mobile", "phone_number", "phonenumber",
                       "contact_number", "contactnumber", "msisdn", "tel", "telephone"]
EMAIL_FIELD_ALIASES = ["email", "email_address", "emailaddress"]
CONTACT_FIELD_ALIASES = EMAIL_FIELD_ALIASES + PHONE_FIELD_ALIASES

FIELD_ALIASES = {
    "phone": PHONE_FIELD_ALIASES,
    "email": EMAIL_FIELD_ALIASES,
}

COLLECTION_KEYS = ["items", "records", "results"]


def _conversation_id(context: dict):
    return (context.get("conversation") or {}).get("id")


def _otp_key(context: dict) -> str:
    """A fresh `run_id` is generated on every single turn (every HTTP request is a
    new AgentOrchestrator run) — an OTP sent in one turn and confirmed by the
    customer's reply in the next would never be found again if keyed by run_id.
    Key by the conversation instead, so it survives across turns the same way
    Chatwoot's DB-persisted otp_code does. Playground has no real conversation
    (customer_context is never True there anyway), so run_id is a fine fallback."""
    conv_id = _conversation_id(context)
    if conv_id:
        return f"captain:otp:conv:{conv_id}"
    return f"captain:otp:run:{context.get('run_id', 'default')}"


def verified_redis_key(conversation_id) -> str:
    return f"captain:otp_verified:conv:{conversation_id}"


# Wrong email / phone / OTP share one budget per conversation: whichever check the
# customer is failing, 3 wrong tries in a row (any mix of the three) ends the attempt
# and hands off to a human instead of letting the model keep asking indefinitely (the
# model doesn't reliably decide to hand off on its own — see orchestrator.py history).
MAX_VERIFY_ATTEMPTS = 3
VERIFY_FAIL_TTL = 3600  # 1 hour — matches VerificationRecordStore's window for the same flow


def _verify_fail_key(conversation_id) -> str:
    return f"captain:verify_fails:conv:{conversation_id}"


def _register_verification_failure(context: dict, detail: str) -> bool:
    """Call when the customer just failed a verification check (wrong email/phone/OTP —
    never a tool-usage error that isn't their fault, like no record fetched yet). Returns
    True once they've now failed MAX_VERIFY_ATTEMPTS times in a row; the caller must stop
    asking and hand off instead of accepting another try."""
    conv_id = _conversation_id(context)
    if not conv_id:
        return False
    key = _verify_fail_key(conv_id)
    attempts = redis_client.incr(key)
    redis_client.expire(key, VERIFY_FAIL_TTL)
    if attempts >= MAX_VERIFY_ATTEMPTS:
        context["handoff_requested"] = True
        context["handoff_reason"] = f"Customer failed identity verification {attempts} times in a row ({detail})."
        return True
    return False


def _clear_verification_failures(context: dict) -> None:
    conv_id = _conversation_id(context)
    if conv_id:
        redis_client.delete(_verify_fail_key(conv_id))


# Separate budget from the wrong-answer counter above: this tracks turns where the
# reveal gate wanted to block (a Standard/Secure record was fetched and the model
# tried to answer without verification) but the model didn't even attempt to call
# verify_contact_match — as opposed to calling it and getting a wrong answer, which
# _register_verification_failure already caps. Without this, a model that keeps
# re-fetching the primary record instead of calling verify_contact_match (observed
# on a real transcript — see project_captain_composio_verification.md Bug 8) loops
# the generic "please confirm the information I asked for" message forever with no
# way out for the customer. Toolkit-agnostic: keyed only by conversation.
MAX_NO_PROGRESS_TURNS = 3
NO_PROGRESS_TTL = 3600


def _no_progress_key(conversation_id) -> str:
    return f"captain:verify_no_progress:conv:{conversation_id}"


def _register_no_progress_turn(context: dict) -> bool:
    """Returns True once the gate has blocked MAX_NO_PROGRESS_TURNS times in a row
    with no verify_contact_match attempt at all — the caller must hand off instead
    of blocking again."""
    conv_id = _conversation_id(context)
    if not conv_id:
        return False
    key = _no_progress_key(conv_id)
    turns = redis_client.incr(key)
    redis_client.expire(key, NO_PROGRESS_TTL)
    if turns >= MAX_NO_PROGRESS_TURNS:
        context["handoff_requested"] = True
        context["handoff_reason"] = (
            f"Verification stalled — no verify_contact_match attempt across "
            f"{turns} consecutive turns."
        )
        return True
    return False


def _clear_no_progress(context: dict) -> None:
    conv_id = _conversation_id(context)
    if conv_id:
        redis_client.delete(_no_progress_key(conv_id))


# Module-level (not VerifyContactMatchTool methods) so orchestrator.py can reuse the
# exact same stashed-record lookup to reconstruct a real reveal when the model's own
# reply is a lazy placeholder instead of the actual data (see Bug 13) — same record
# store, same matching rules, no duplicated/drifting logic.
def _parsed_data(raw: str):
    try:
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            return None
        data = parsed.get("data")
        return data if isinstance(data, dict) else None
    except (json.JSONDecodeError, Exception):
        return None


def _record_matches(item, record_id: str) -> bool:
    if not isinstance(item, dict):
        return False
    id_display_key = next((k for k in item if k.lower() == "id_display"), None)
    if id_display_key:
        return str(item[id_display_key]) == str(record_id)
    id_key = next((k for k in item if k.lower() == "id"), None)
    return str(item[id_key]) == str(record_id) if id_key else False


def _locate_record(data: dict, record_id: str):
    items_key = next((k for k in COLLECTION_KEYS if isinstance(data.get(k), list)), None)
    if items_key:
        return next((item for item in data[items_key] if _record_matches(item, record_id)), None)
    # A non-collection (single-record) stashed response used to be returned
    # unconditionally here, regardless of whether ITS OWN id matched record_id.
    # find_stashed_record scans every stashed response for a conversation
    # newest-first — a later, unrelated single-record fetch (e.g. a payment,
    # fetched after the customer record) that happens to carry its own email
    # field was being handed back as if it were the record being verified,
    # so a correct customer email compared against a stranger's payment email
    # and always "failed" (real transcript: conv 214, cust_T4Z4CyTICMdUJd's
    # genuinely-correct email lost to a later-stashed payment's own email
    # field). Require the id to actually match here too, same as the
    # collection branch above.
    return data if _record_matches(data, record_id) else None


def extract_field_value(node, field: str):
    aliases = FIELD_ALIASES.get(field.lower(), [field])
    return _find_field_recursive(node, aliases)


def _find_field_recursive(node, aliases):
    if isinstance(node, dict):
        return _find_field_in_hash(node, aliases)
    if isinstance(node, list):
        for item in node:
            result = _find_field_recursive(item, aliases)
            if result:
                return result
    return None


def _find_field_in_hash(hash_obj: dict, aliases):
    key = next((k for k in hash_obj if any(k.lower() == a for a in aliases)), None)
    if key and hash_obj[key]:
        return hash_obj[key]
    for v in hash_obj.values():
        result = _find_field_recursive(v, aliases)
        if result:
            return result
    return None


def normalize_phone(value: str) -> str:
    digits = re.sub(r"\D", "", str(value))
    return digits.lstrip("0")


def compare_contact_value(field: str, actual: str, stated: str) -> bool:
    """Module-level so orchestrator.py's deterministic auto-verify backstop (see
    Bug 8/11/12 in project_captain_composio_verification.md) can reuse the exact
    same comparison `VerifyContactMatchTool` itself uses, rather than duplicating
    (and risking drifting from) the phone-normalization/case-folding rules."""
    if field.lower() == "phone":
        return normalize_phone(actual) == normalize_phone(stated)
    return actual.strip().lower() == stated.strip().lower()


def _pinned_verify_target(conversation_id) -> str | None:
    """Reads the record id orchestrator.py's `_remember_verify_target` pinned at
    the moment the customer was asked for a contact field — duplicated as a tiny
    key-format string (not imported) to avoid a circular import between this
    module and orchestrator.py, which imports this module internally. Same
    pattern as `custom_http_tool.py`'s `_remembered_primary_id()`."""
    if not conversation_id:
        return None
    raw = redis_client.get(f"captain:verify_target:conv:{conversation_id}")
    return raw or None


def find_stashed_record(conversation_id, record_id: str, field: str = ""):
    """The same record lookup VerifyContactMatchTool uses to find what it's
    comparing against — reused by orchestrator.py to reconstruct a reveal from
    already-fetched data when the model's own reply turns out to be a
    placeholder instead of real data (Bug 13)."""
    from app.services.tools.verification_record_store import VerificationRecordStore
    records = VerificationRecordStore(conversation_id).records()
    fallback = None
    for raw in reversed(records):
        data = _parsed_data(raw)
        if data is None:
            continue
        record = _locate_record(data, record_id)
        if record is None:
            continue
        if fallback is None:
            fallback = record
        if not field or extract_field_value(record, field):
            return record
    return fallback


class SendOtpTool(BaseTool):
    name = "send_otp"
    description = "Send a one-time password (OTP) to the customer for identity verification."
    parameters = {
        "type": "object",
        "properties": {
            "phone": {
                "type": "string",
                "description": "The phone number to send the verification code to (from the fetched record).",
            },
        },
        "required": [],
    }

    def execute(self, phone: str = None) -> str:
        self._log("send_otp", {"phone": phone})
        phone = (phone or "").strip()
        key = _otp_key(self.context)

        existing_raw = redis_client.get(key)
        if existing_raw:
            try:
                existing = json.loads(existing_raw)
            except (json.JSONDecodeError, TypeError):
                existing = None
            # Don't overwrite a still-valid code with a fresh one — a customer replying
            # with the code they were just sent must still see it accepted.
            if existing and (not phone or existing.get("phone") == phone):
                self.context["otp_sent"] = True
                dest = f" to {phone}" if phone else ""
                return (
                    f"A verification code was already sent{dest} and is still valid. "
                    "Please ask the customer to share it — do not send another."
                )

        otp = "".join(random.choices(string.digits, k=6))
        redis_client.setex(key, OTP_TTL, json.dumps({"code": otp, "phone": phone}))
        self.context["otp_sent"] = True
        
        # SMSLocal API integration. Read from `settings` (which loads .env) rather
        # than os.getenv — nothing exports .env into the process environment under
        # pm2/uvicorn, so os.getenv would always be None there and the OTP SMS would
        # silently never be sent while the tool still reported success.
        sms_api_url = settings.sms_service_api_url
        sms_api_secret = settings.sms_service_api_secret
        sms_sender_id = settings.sms_notification_from or settings.sms_service_sender_id or "SENDERID"

        if phone and sms_api_url and sms_api_secret:
            # Fire-and-forget in a background thread: the return value below never
            # depended on this call's outcome (it always says "OTP has been sent"),
            # so there's no reason to block the request — and blocking here matters.
            # `execute()` runs synchronously on the orchestrator's single asyncio
            # event loop (_execute_tool calls it directly, not via an executor), so
            # a slow SMSLocal response used to stall that whole event loop for up to
            # `timeout=10` seconds — starving every other concurrent conversation on
            # this worker and eating into the next turn's own LLM-call budget, which
            # is what actually produced the "timed out, handing off" behavior.
            threading.Thread(
                target=self._send_sms,
                args=(sms_api_url, sms_api_secret, sms_sender_id, phone, otp),
                daemon=True,
            ).start()

        dest = f" to {phone}" if phone else " to your registered contact"
        return f"An OTP has been sent{dest}. It expires in {OTP_TTL // 60} minutes. Please ask the customer to share the code."

    @staticmethod
    def _send_sms(sms_api_url: str, sms_api_secret: str, sms_sender_id: str, phone: str, otp: str) -> None:
        try:
            dest_phone = phone.lstrip("+")
            source_address = sms_sender_id.lstrip("+")
            webhook_url = f"{settings.main_api_url}/v1/sms/webhook" if settings.main_api_url else ""

            payload = [{
                "ApiToken": sms_api_secret,
                "SourceAddress": source_address,
                "DestinationAddress": dest_phone,
                "MessageText": f"Your verification code is {otp}",
                "MessageType": 1,
                "MessageEncoding": 1,
                "CallBackUrl": webhook_url
            }]
            headers = {
                "token": sms_api_secret,
                "Content-Type": "application/json"
            }

            response = requests.post(sms_api_url, json=payload, headers=headers, timeout=10)
            response.raise_for_status()
            logger.info("Sent OTP to %s via SMSLocal", phone)
        except requests.HTTPError as e:
            # The response body is the only thing that says *why* SMSLocal refused,
            # so it is worth logging. The request is not: the API token travels in
            # both the payload and the headers, and logging those wrote it in clear
            # text to a file on disk on every single OTP.
            status = e.response.status_code if e.response is not None else "?"
            body = e.response.text[:500] if e.response is not None else ""
            logger.error("SMSLocal refused the OTP for %s: HTTP %s %s", phone, status, body)
        except Exception as e:
            logger.error("Failed to send OTP to %s via SMSLocal: %s", phone, e)


class VerifyOtpTool(BaseTool):
    name = "verify_otp"
    description = "Verify the OTP code provided by the customer."
    parameters = {
        "type": "object",
        "properties": {
            "otp_code": {"type": "string", "description": "The OTP code entered by the customer"},
        },
        "required": ["otp_code"],
    }

    def execute(self, otp_code: str) -> str:
        self._log("verify_otp")
        key = _otp_key(self.context)
        stored_raw = redis_client.get(key)
        if not stored_raw:
            return json.dumps({
                "successful": False,
                "data": {"match": False, "error": "No verification code was sent, or it expired. Please send a new one."},
            })
        try:
            stored = json.loads(stored_raw)
        except (json.JSONDecodeError, TypeError):
            stored = {}
        if stored.get("code") and stored["code"] == otp_code.strip():
            self.context["otp_verified"] = True
            redis_client.delete(key)
            _clear_verification_failures(self.context)
            _clear_no_progress(self.context)
            conv_id = _conversation_id(self.context)
            if conv_id:
                # Persists past this turn — a later turn's reveal (which re-fetches the
                # record but has no verify_contact_match/verify_otp call of its own)
                # must still recognize this conversation as already verified.
                redis_client.setex(verified_redis_key(conv_id), VERIFIED_TTL, "1")
            return json.dumps({"successful": True, "data": {"match": True}})
        if _register_verification_failure(self.context, "OTP mismatch"):
            return "HANDOFF_TO_HUMAN"
        return json.dumps({"successful": False, "data": {"match": False, "error": "Invalid or expired OTP."}})


class RequestVerificationFieldTool(BaseTool):
    name = "request_verification_field"
    description = (
        "Get the exact next question to ask the customer for a Standard/Secure record with no "
        "phone/email field, for a given app's verification-source tool. Always call this instead "
        "of composing the question yourself — guessing the field (e.g. defaulting to \"email\") "
        "is wrong more often than not."
    )
    parameters = {
        "type": "object",
        "properties": {
            "app": {
                "type": "string",
                "description": "The Composio app name this verification step is for (e.g. 'hubspot', 'razorpay')",
            },
        },
        "required": ["app"],
    }

    def execute(self, app: str) -> str:
        self._log("request_verification_field", {"app": app})
        try:
            from app.services.agent.verification_question_builder import VerificationQuestionBuilder
            question = VerificationQuestionBuilder.build(self.assistant, self.db, app)
            if not question:
                return (
                    "No verification-source tool is configured for this app. Do NOT reveal. "
                    "Hand off to a human agent instead of asking a generic question."
                )
            self.context["verification_ask_text"] = question
            return question
        except Exception as e:
            logger.error(f"RequestVerificationFieldTool error: {e}")
            return "Failed to determine the verification question. Hand off to a human agent."


class VerifyContactMatchTool(BaseTool):
    name = "verify_contact_match"
    description = (
        "Deterministically compare a customer-stated email or phone against the most recently "
        "fetched Standard/Secure tier record. Always call this instead of judging a match yourself."
    )
    parameters = {
        "type": "object",
        "properties": {
            "record_id": {
                "type": "string",
                "description": "The id_display of the specific record the customer asked about (never the internal @ref_N handle)",
            },
            "field": {
                "type": "string",
                "description": "Which field to check on the fetched record: 'email' or 'phone'",
            },
            "customer_stated_value": {
                "type": "string",
                "description": "The exact value the customer just stated, with no extra words",
            },
        },
        "required": ["record_id", "field", "customer_stated_value"],
    }

    def execute(self, record_id: str, field: str, customer_stated_value: str) -> str:
        self._log("verify_contact_match", {"field": field})
        try:
            conversation_id = (self.context.get("conversation") or {}).get("id")
            record = self._find_record(conversation_id, record_id, field)
            actual = self._extract_field(record, field) if record else None

            if record is not None and not actual:
                # The prompt tells the model to pass the id of whichever record
                # actually HAS the field being checked (e.g. a chain-called
                # customer record, not the original order/payment it has no
                # contact info of its own) — but it doesn't always get this
                # right, and ends up asking for `record_id` of a record that
                # was never going to have the field. We already independently
                # pinned the correct record's id ourselves, at the moment we
                # asked this exact question (see orchestrator.py's
                # _remember_verify_target) — fall back to that instead of
                # failing outright on the model's record_id mistake, which
                # would otherwise send the customer back to re-supplying
                # details they already gave (real transcript: conv 216, order
                # lookup — model passed the order's id instead of the chain-
                # verified customer's id, looped "please share the customer
                # ID" forever despite a correct, already-verified email).
                #
                # Gated on `record is not None` — i.e. record_id genuinely
                # matched something already fetched, just missing the field —
                # NOT when record_id matches nothing at all. That second case
                # means the model skipped Step 2 (never fetched THIS record at
                # all, often a NEW record type later in a long-lived
                # conversation) and the pin is very likely stale, left over
                # from a PREVIOUS, unrelated record's completed verification.
                # Rescuing there compares the customer's answer against the
                # wrong record entirely (real transcript, conv 237: customer
                # asked about a payment, model never fetched it and jumped
                # straight to asking for a customer ID it also never used;
                # rescuing via the still-pinned target from the ORDER
                # verified two turns earlier reported a false "does not match"
                # against that unrelated customer record instead of prompting
                # the model to actually fetch the payment).
                pinned_id = _pinned_verify_target(conversation_id)
                if pinned_id and pinned_id != record_id:
                    fallback_record = self._find_record(conversation_id, pinned_id, field)
                    fallback_actual = self._extract_field(fallback_record, field) if fallback_record else None
                    if fallback_actual:
                        record, actual = fallback_record, fallback_actual

            if not record:
                return json.dumps({
                    "successful": False,
                    "data": {"error": f"No Standard/Secure tier record matching id {record_id} has been fetched yet."}
                })
            if not actual:
                return json.dumps({
                    "successful": False,
                    "data": {"error": f"The fetched record has no {field} field."}
                })

            match = self._compare(field, actual, customer_stated_value)
            if match:
                _clear_verification_failures(self.context)
                _clear_no_progress(self.context)
                return json.dumps({"successful": True, "data": {"match": True, "field": field}})
            if _register_verification_failure(self.context, f"{field} mismatch"):
                return "HANDOFF_TO_HUMAN"
            return json.dumps({"successful": True, "data": {"match": False, "field": field}})
        except Exception as e:
            logger.error(f"VerifyContactMatchTool error: {e}")
            return json.dumps({"successful": False, "data": {"error": "Verification check failed. Please try again."}})

    def _find_record(self, conversation_id, record_id: str, field: str):
        return find_stashed_record(conversation_id, record_id, field)

    def _extract_field(self, record, field: str):
        return extract_field_value(record, field)

    def _compare(self, field: str, actual: str, stated: str) -> bool:
        return compare_contact_value(field, actual, stated)

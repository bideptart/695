import ipaddress
import json
import logging
import re
import socket
import requests
from typing import Any, Optional
from app.services.tools.base_tool import BaseTool
from app.services.tools.reference_store import ReferenceStore

logger = logging.getLogger(__name__)

PRIVATE_RANGES = [
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("169.254.0.0/16"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
    ipaddress.ip_network("fe80::/10"),
]
MAX_RESPONSE = 15_000
TIMEOUT = 30
COLLECTION_KEYS = ("items", "data", "records", "results")

from app.config.settings import settings
INTERNAL_HOSTS = set(h.strip() for h in settings.captain_internal_tool_hosts.split(","))


class CustomHttpTool(BaseTool):
    def __init__(self, assistant, custom_tool, db=None, context: dict = None):
        super().__init__(assistant=assistant, db=db, context=context)
        self.ct = custom_tool

    @property
    def name(self) -> str:
        return f"custom__{self.ct.slug}"[:64]

    @property
    def description(self) -> str:
        return self.ct.description or f"Execute {self.ct.title}"

    @property
    def parameters(self) -> dict:
        # Chatwoot's CustomerFacingTool: params_schema returns nil for every kind
        # except 'widget' — lead/form/button never take LLM-supplied arguments here,
        # they're answered by the customer once the template is shown. Only a
        # 'widget' (no API call) or 'api_widget'/'http' (real API params) tool
        # exposes Inputs to the model.
        if self.ct.kind in ("lead", "form", "button"):
            return {"type": "object", "properties": {}, "required": [], "additionalProperties": False}
        schema = self.ct.param_schema or []
        props = {}
        required = []
        for p in schema:
            props[p["name"]] = {"type": p.get("type", "string"), "description": p.get("description", "")}
            if p.get("required"):
                required.append(p["name"])
        return {"type": "object", "properties": props, "required": required, "additionalProperties": False}

    def execute(self, **params) -> str:
        run_id = self.context.get("run_id", "")
        store = ReferenceStore(run_id)
        if store.active:
            params = _resolve_references(params, store)

        # Widget tools (lead/form/button/widget) render UI in the chat widget,
        # not an HTTP call. api_widget does both: call the API below, then
        # render a widget with the response substituted in.
        if self.ct.kind in ("lead", "form", "button", "widget"):
            return self._present_template(params)

        logger.info(f"[CustomHttpTool] {self.ct.slug} → {self._render_url(params)}")

        try:
            result = self._do_composio_or_http_request(params)

            # Some Composio actions (e.g. a "get X by id" whose underlying API is
            # really a list endpoint) return a whole collection instead of the
            # single record the model asked for by id. Left as-is, the model has
            # to pick an item out of that list itself — a real source of it
            # reading/echoing the WRONG record's id. If one of the request params
            # matches an item's own `id` exactly, narrow the response down to
            # just that item before the model ever sees the rest of the list.
            # Generic across every toolkit — only looks at response shape + the
            # id the caller already asked for, no per-toolkit field knowledge.
            #
            # Tier-gated: Open tier has no ownership requirement at all, so it's
            # left completely unfiltered — a genuine "list everything" request
            # (no id param, or a param that happens to coincidentally match one
            # item) must get the full collection back, not be narrowed down
            # underneath it. Standard/Secure tools are customer-facing and every
            # OTHER item in a collection belongs to a different customer, so for
            # those the filter is `strict`: if no item matches, the raw
            # collection is never handed to the model at all (replaced with a
            # not-found result) rather than falling back to exposing everyone
            # else's records. Playground gets full, unfiltered access either way
            # (admin testing, not a real customer conversation).
            if self.ct.is_composio and not self.context.get("is_playground"):
                if self._is_standard_or_secure():
                    # A list-only tool sometimes has no field that actually means
                    # "this record's own id" — only unrelated filters (e.g.
                    # Razorpay's `fetch_orders` only has `receipt`, `authorized`,
                    # a date range). If the model puts the id into one of those
                    # anyway, the SERVER filters on it literally — and either
                    # silently returns an empty collection (`{"items": []}`,
                    # confirmed: `receipt=<order id>`) OR validates the value's
                    # shape and rejects it outright with an error (confirmed:
                    # Razorpay's `payment_id=<invoice id>` 400'd "the id provided
                    # does not exist" — a DIFFERENT response shape, so it needs
                    # its own check, `_is_failed_result`) — even though the
                    # record genuinely exists, before this filter ever gets a
                    # chance to search for it client-side. Recover by retrying
                    # with only the non-string (count/skip/pagination-shaped)
                    # params — dropping whatever string filter the model
                    # guessed — to get the server's broader default list, then
                    # search THAT for a match using the id value(s) from the
                    # ORIGINAL call. Only worth retrying when a string param was
                    # actually present and dropping it changes the request; a
                    # plain `count=5` with no id-shaped value at all has nothing
                    # to gain from a retry.
                    if (_is_empty_collection(result) or _is_failed_result(result)) and _has_string_param(params):
                        retry_params = _strip_string_params(params)
                        # Stripping the bad filter alone isn't enough to make the
                        # retry actually likely to include the record: with no
                        # count param at all, the server falls back to ITS OWN
                        # small default page size (10 on every Razorpay list
                        # action observed so far) — after enough activity in a
                        # test/live account, the target record can easily sit
                        # past the first page and the retry still comes back
                        # empty (real transcript: fetch_all_invoices retried
                        # with `{}`, invoice not in the first 10, reported as
                        # "does not exist" even though it was still there).
                        # Generic across toolkits: only touches a param whose
                        # NAME looks like a page-size field (schema-driven, no
                        # per-app/per-tool knowledge), and only when the model's
                        # own call didn't already set one.
                        retry_params = self._widen_pagination(retry_params)
                        if retry_params != params:
                            retry_result = self._do_composio_or_http_request(retry_params)
                            result = retry_result

                    # This turn's own params may have nothing id-shaped at all —
                    # two different reasons observed on real transcripts:
                    # (1) the model re-fetches with just `count=100` once it
                    #     already knows which record it's revealing (Bug 9) —
                    #     covered by the remembered-primary-id pointer below.
                    # (2) the tool's schema has NO id-capable field whatsoever
                    #     (e.g. `fetch_all_customers`, like `fetch_orders`
                    #     before it), so even when the CUSTOMER just stated the
                    #     exact id in their own chat message, the model has
                    #     nowhere to put it and simply omits it — the strict
                    #     filter then wrongly refuses a request that already
                    #     names a specific record, because it never sees what
                    #     the customer actually typed, only the tool call's own
                    #     params. Covered by also trying the customer's raw last
                    #     message as a candidate: `_find_matching_item` requires
                    #     an EXACT match against an item's own id, so a full
                    #     sentence simply won't match anything and is a no-op —
                    #     safe even when the last message isn't an id at all.
                    match_params = dict(params)
                    remembered_id = self._remembered_primary_id()
                    if remembered_id:
                        match_params["_remembered_primary_id"] = remembered_id
                    last_message = self._last_user_message()
                    if last_message:
                        match_params["_last_user_message"] = last_message
                    # `explicit_params` (the caller's own params, before either
                    # enrichment above) decides "was an id even given" — using
                    # the enriched match_params for that instead meant a
                    # genuine no-id request (e.g. "list 5 payments", real
                    # params `{"count": 5}` only) could still fail the
                    # not-empty check purely because a STALE remembered id
                    # from an earlier, unrelated flow in the same long-lived
                    # conversation got enriched in as a search candidate —
                    # producing a misleading "no record matches the id
                    # provided" instead of correctly asking for the specific
                    # ID (confirmed on a real transcript: conv 252, count-only
                    # calls to fetch_all_payments/fetch_orders both wrongly
                    # reported as a not-found error).
                    result = _filter_collection_to_single_record(
                        result, match_params, strict=True, explicit_params=params,
                    )
                # Open/untiered tools: no filtering — full response as-is.

            # Stash full response for Standard/Secure tier tools before truncation so
            # VerifyContactMatchTool can read the full record in a later turn. Also
            # stashed when this tool IS the app's configured verification-source tool
            # (chain-called mid-flow to get contact info a primary record lacks) even
            # though that tool itself is untiered — otherwise its response is gone by
            # the time the customer's email/phone reply arrives next turn, and
            # VerifyContactMatchTool has nothing to compare against.
            if self.ct.is_composio and (self._is_standard_or_secure() or self._is_verification_source_tool()):
                conversation_id = (self.context.get("conversation") or {}).get("id")
                if conversation_id:
                    from app.services.tools.verification_record_store import VerificationRecordStore
                    VerificationRecordStore(conversation_id).record(result)

            result = result[:MAX_RESPONSE]
            if store.active and self.ct.is_composio:
                try:
                    parsed = json.loads(result)
                    parsed = store.rewrite_ids_in_response(parsed)
                    result = json.dumps(parsed)
                except (json.JSONDecodeError, Exception):
                    pass

            if self.ct.kind == "api_widget" and self._widget_tree():
                return self._present_template(params, api_response_text=result)
            return result
        except Exception as e:
            logger.error(f"[CustomHttpTool] {self.ct.slug} error: {e}")
            return f"Tool execution failed: {e}"

    def _render_url(self, params: dict) -> str:
        return _render_template(self.ct.endpoint_url or "", params)

    PAGE_SIZE_PARAM_NAMES = {"count", "limit", "per_page", "page_size", "pagesize", "size", "num", "max_results"}
    WIDE_PAGE_SIZE = 100

    def _widen_pagination(self, params: dict) -> dict:
        """If this tool's own schema defines a page-size-shaped param (matched
        generically by name, e.g. `count`/`limit`/`per_page` — no per-app or
        per-tool knowledge), force it to a generous value for this retry —
        OVERRIDING any small value the model's original call already had, not
        just filling in a gap. The retry's entire purpose is searching harder
        for one specific record after a bad id-filter came back empty; a small
        `count` (the model's own default, or literally `count: 3` because the
        customer asked for "my last 3 invoices") works directly against that,
        since a genuinely-present record can still sit past position 3 or 10.
        Safe to widen unconditionally: this retry's result is only ever used to
        search for a single matching id via `_filter_collection_to_single_record`
        (never shown to the model/customer as a raw list), so a bigger page here
        can't leak more data than the strict tier gate already allows through.
        Confirmed on a real transcript: the model itself passed `count: 10`
        alongside the bad `payment_id` filter, so a "only fill in if absent"
        version of this fix left the retry at the same too-small page size and
        still reported a real, existing invoice as not found."""
        for p in (self.ct.param_schema or []):
            name = p.get("name", "")
            if name.lower() in self.PAGE_SIZE_PARAM_NAMES:
                return {**{k: v for k, v in params.items() if k.lower() not in self.PAGE_SIZE_PARAM_NAMES}, name: self.WIDE_PAGE_SIZE}
        return params

    def _remembered_primary_id(self) -> Optional[str]:
        """Reads the same `captain:chain_primary:conv:<id>:<app>` pointer
        `orchestrator.py#_remember_primary_record` writes (Bug 9) — the last
        Standard/Secure record id this conversation was working with for this
        app. Key format duplicated here (not imported) to avoid a circular
        import between this module and orchestrator.py."""
        if not self.ct.is_composio:
            return None
        conv_id = (self.context.get("conversation") or {}).get("id")
        if not conv_id:
            return None
        app = self.ct.slug.replace("composio_dynamic_", "").split("_")[0]
        if not app:
            return None
        from app.config.redis import redis_client
        return redis_client.get(f"captain:chain_primary:conv:{conv_id}:{app}")

    def _last_user_message(self) -> Optional[str]:
        history = self.context.get("conversation_history") or []
        for m in reversed(history):
            if m.get("role") == "user":
                content = (m.get("content") or "").strip()
                return content or None
        return None

    def _do_composio_or_http_request(self, params: dict) -> str:
        url = self._render_url(params)
        if self.ct.is_composio:
            action_slug = self.ct.slug.replace("composio_dynamic_", "").upper()
            body = json.dumps({
                "action": action_slug,
                "params": dict(params),
                "entity_id": self.assistant.composio_entity_id,
            })
        else:
            body = _render_template(self.ct.request_template or "", params) if self.ct.request_template else None
        # allow_internal only for composio: self.ct is a stored row, so its kind
        # was set by the platform, not by whoever is calling the tool.
        _check_private_ip(url, allow_internal=self.ct.is_composio)
        resp = _do_request(self.ct.http_method, url, body, self._auth_headers())
        if not self.ct.response_template:
            return resp.text
        # Chatwoot parity: a response template may address fields either flatly
        # ({{name}}) or through the response ({{response.name}}), so parse JSON
        # when the body is JSON and expose both shapes. main had extracted this
        # method while #17 was adding the dual syntax inline; keeping it here
        # rather than at the call site also covers the retry path below.
        try:
            response_data = json.loads(resp.text)
        except (json.JSONDecodeError, ValueError):
            response_data = resp.text
        ctx = (
            {"response": response_data, **response_data}
            if isinstance(response_data, dict)
            else {"response": response_data}
        )
        return _render_widget_string(self.ct.response_template, ctx)

    def _is_standard_or_secure(self) -> bool:
        if not self.assistant:
            return False
        tool_id = self.ct.tool_id
        tier = self.assistant.config.get("otp_required_tool_ids", [])
        standard = self.assistant.config.get("customer_allowed_tool_ids", [])
        return tool_id in tier or tool_id in standard

    def _is_verification_source_tool(self) -> bool:
        if self.db is None:
            return False
        from app.models.composio_app_verification_tool import ComposioAppVerificationTool
        return (
            self.db.query(ComposioAppVerificationTool).filter_by(tool_slug=self.ct.slug).first()
            is not None
        )

    def _auth_headers(self) -> dict:
        return build_auth_headers(self.ct.auth_type or "none", self.ct.auth_config or {})

    # ── template presentation (lead/form/button/widget/api_widget) ──────────

    # Chatwoot's CustomerFacingTool wraps this in idempotent_tool_action(fingerprint:
    # custom_tool.id) — a template-presenting tool the model calls twice in the same
    # turn (a real OpenAI response can carry more than one tool_call) must show the
    # widget once, not twice; the second call is told it already happened instead.
    ALREADY_PRESENTED = "That was already done in this turn. Do not do it again — tell the customer what happened instead."

    def _present_template(self, params: dict, api_response_text: str | None = None) -> str:
        """Queues this tool's UI onto context['captain']['pending_templates'] —
        the orchestrator attaches that list to its result so the caller (the
        real widget, the Playground) renders it as its own message bubble
        right after the text reply. Returns a short status string for the
        LLM's own tool-call transcript, never the widget's own content."""
        captain = (self.context or {}).get("captain")
        if captain is not None:
            presented = captain.setdefault("presented_tool_ids", set())
            if self.ct.id in presented:
                return self.ALREADY_PRESENTED
            presented.add(self.ct.id)

        content_type, content_attributes = self._template_content_attributes(params, api_response_text)
        if captain is not None:
            captain.setdefault("pending_templates", []).append({
                "title": self.ct.title,
                "content_type": content_type,
                "content_attributes": content_attributes,
            })
        return f"Presented the '{self.ct.title}' {self.ct.kind} to the customer."

    def _widget_tree(self) -> dict | None:
        widget = (self.ct.config or {}).get("widget")
        if isinstance(widget, dict) and isinstance(widget.get("schema"), list) and isinstance(widget.get("layout"), list):
            return widget
        return None

    def _template_content_attributes(self, params: dict, api_response_text: str | None = None) -> tuple[str, dict]:
        widget = self._widget_tree()
        if widget is not None:
            return self._widget_content_attributes(widget, params, api_response_text)
        if self.ct.kind == "button":
            return self._legacy_cards_content_attributes()
        return self._legacy_form_content_attributes()

    def _widget_content_attributes(
        self, widget: dict, params: dict, api_response_text: str | None = None,
    ) -> tuple[str, dict]:
        # Mirrors Chatwoot's CustomTool#render_widget_config exactly: {{key}} and
        # {{params.key}} resolve the tool's own collected inputs (a bare key is a
        # top-level merge of the same params dict); {{response.key}} (api_widget
        # only) resolves the live API's real JSON — nested objects AND array
        # indices, e.g. "response.items[0].name", the same as Liquid's own
        # variable resolution. An unresolvable path renders as "" (Liquid's own
        # behavior for an undefined variable), never the raw "{{ }}" text.
        stringified_params = {str(k): v for k, v in (params or {}).items()}
        response_data = self._parsed_filtered_response(api_response_text) if api_response_text is not None else None
        ctx: dict = {**stringified_params, "params": stringified_params, "response": response_data}
        attrs = {
            "schema": _render_widget_nodes(widget.get("schema") or [], ctx),
            "layout": _render_widget_nodes(widget.get("layout") or [], ctx),
            "custom_tool_id": self.ct.id,
        }
        # "Sync inputs with widget schema" — an Input whose name exactly matches a
        # widget schema field's key pre-fills that field with the value the model
        # just collected, still editable by the customer (unlike a submitted form,
        # which locks). Mirrors Chatwoot's CustomerFacingTool#prefilled_values.
        if (self.ct.config or {}).get("sync_inputs_with_widget"):
            schema_keys = [f.get("key") for f in (widget.get("schema") or []) if f.get("key")]
            attrs["prefilled_values"] = [
                {"name": key, "value": stringified_params[key]}
                for key in schema_keys
                if key in stringified_params
            ]
        return "widget", attrs

    def _parsed_filtered_response(self, api_response_text: str):
        try:
            parsed = json.loads(api_response_text)
        except (json.JSONDecodeError, TypeError):
            return None
        if isinstance(parsed, list):
            parsed = parsed[0] if parsed else {}
        if not isinstance(parsed, dict):
            return None
        cfg = self.ct.config or {}
        if cfg.get("data_access") == "limited":
            allowed = [str(k) for k in (cfg.get("allowed_response_fields") or [])]
            if allowed:
                parsed = {k: v for k, v in parsed.items() if k in allowed}
        return parsed

    def _legacy_form_content_attributes(self) -> tuple[str, dict]:
        """A plain lead/form tool with no widget override — its schema fields
        rendered as a bare form. Mirrors Chatwoot's CustomerFacingTool#form_items,
        which reads from #enabled_fields, not the raw field list: 'enabled' is only
        ever set on lead-kind fields (the Fields toggle) — explicitly false means
        the user turned it off; absent (form-kind fields never set it) means
        include it, same as always."""
        fields = (self.ct.config or {}).get("fields") or []
        items = [
            {
                "name": f.get("key") or f.get("name") or "",
                "label": f.get("label") or "",
                "type": f.get("type") or "text",
                "required": bool(f.get("required")),
            }
            for f in fields
            if isinstance(f, dict) and (f.get("key") or f.get("name")) and f.get("enabled") is not False
        ]
        return "form", {"items": items, "custom_tool_id": self.ct.id}

    def _legacy_cards_content_attributes(self) -> tuple[str, dict]:
        """A plain button tool with no widget override — its buttons rendered
        as one card of actions."""
        buttons = (self.ct.config or {}).get("buttons") or []
        actions = []
        for b in buttons:
            if not isinstance(b, dict) or not b.get("label"):
                continue
            if b.get("action") == "open_url" and b.get("url"):
                actions.append({"type": "link", "text": b["label"], "uri": b["url"]})
            else:
                actions.append({"type": "postback", "text": b["label"], "payload": b.get("message") or b["label"]})
        return "cards", {"items": [{"actions": actions}], "custom_tool_id": self.ct.id}


def build_auth_headers(auth_type: str, auth_config: dict | None) -> dict:
    """The request headers a given auth config produces. Shared by the runtime
    tool and the wizard's "Run test" so a test hits the endpoint with the same
    auth the real action would."""
    import base64
    cfg = auth_config or {}
    t = auth_type or "none"
    if t == "bearer":
        return {"Authorization": f"Bearer {cfg.get('token', '')}"}
    if t == "basic":
        creds = f"{cfg.get('username', '')}:{cfg.get('password', '')}"
        return {"Authorization": f"Basic {base64.b64encode(creds.encode()).decode()}"}
    if t == "header":
        # wizard stores {name, value}; older shapes: {key, value} / {header_name, header_value}
        name = cfg.get("name") or cfg.get("header_name") or cfg.get("key") or "X-Api-Key"
        val = cfg.get("value") or cfg.get("header_value") or ""
        return {name: val}
    if t == "api_key":
        # wizard stores {header, value}; older shapes: {name, key} / {key_name, key_value}
        name = cfg.get("header") or cfg.get("key_name") or cfg.get("name") or "api_key"
        val = cfg.get("value") or cfg.get("key_value") or cfg.get("key") or ""
        return {name: val}
    return {}


def _render_template(template: str, params: dict) -> str:
    def replacer(m):
        key = m.group(1).strip()
        return str(params.get(key, m.group(0)))
    return re.sub(r"\{\{(.+?)\}\}", replacer, template)


# Ported from Chatwoot's CustomTool#render_widget_config, which resolves widget
# "{{ }}" placeholders through real Liquid — this reproduces Liquid's own variable
# resolution (dot into nested objects, "[N]" into arrays) without pulling in a
# templating dependency, since the widget vocabulary is plain variable
# interpolation only (no loops/filters/tags).
_WIDGET_VAR_RE = re.compile(r"\{\{\s*(.+?)\s*\}\}")
_WIDGET_PATH_TOKEN_RE = re.compile(r"([^.\[\]]+)|\[(\d+)\]")


def _resolve_widget_path(context: dict, path: str) -> Any:
    current: Any = context
    for name, index in _WIDGET_PATH_TOKEN_RE.findall(path):
        if name:
            if isinstance(current, dict) and name in current:
                current = current[name]
            else:
                return None
        else:
            if not isinstance(current, list):
                return None
            i = int(index)
            if not (-len(current) <= i < len(current)):
                return None
            current = current[i]
    return current


def _render_widget_string(template: str, context: dict) -> str:
    def replacer(m: re.Match) -> str:
        value = _resolve_widget_path(context, m.group(1).strip())
        # Liquid renders an undefined/unresolvable variable as "", not the raw tag.
        return "" if value is None else str(value)
    return _WIDGET_VAR_RE.sub(replacer, template)


def _render_widget_nodes(value: Any, context: dict) -> Any:
    """Recursively renders every string in a widget's schema/layout JSON against
    `context` — {key, params.key, response.key} become the tool's collected
    inputs or the live API result before the widget is sent to a customer."""
    if isinstance(value, str):
        return _render_widget_string(value, context)
    if isinstance(value, dict):
        return {k: _render_widget_nodes(v, context) for k, v in value.items()}
    if isinstance(value, list):
        return [_render_widget_nodes(v, context) for v in value]
    return value


def _resolve_references(params: dict, store: ReferenceStore) -> dict:
    def _walk(v):
        if isinstance(v, str):
            return store.resolve(v)
        if isinstance(v, dict):
            return {k: _walk(val) for k, val in v.items()}
        if isinstance(v, list):
            return [_walk(i) for i in v]
        return v
    return {k: _walk(v) for k, v in params.items()}


def _no_id_given_result() -> str:
    # Distinct from _not_found_result: no id-shaped param was even provided, so this
    # isn't a lookup failure — it's a customer-facing tool being asked to list/reveal
    # multiple records, which it can never do. Names the correct recovery explicitly
    # so the model reports "please give me the specific ID" instead of guessing a
    # "technical issue" from a bare not-found (observed on a real transcript).
    msg = ("This tool cannot return a list of records to a customer. Ask the customer "
           "for the specific ID of the one record they mean, then call this tool again "
           "with that id parameter.")
    return json.dumps({"successful": False, "error": msg, "data": {"error": msg}})


def _not_found_result() -> str:
    msg = "No record matches the id provided. Ask the customer to double-check the id and share it again."
    return json.dumps({"successful": False, "error": msg, "data": {"error": msg}})


def _collection_items(response_text: str):
    """Returns (parsed, composio_envelope, items) if response_text is a JSON
    collection shape ({"items":[...]} or Composio's {"data":{"items":[...]}}),
    else None. Shared by the empty-collection retry check and the narrowing
    filter below so both agree on what counts as "a collection"."""
    try:
        parsed = json.loads(response_text)
    except (json.JSONDecodeError, TypeError):
        return None
    if not isinstance(parsed, dict):
        return None
    composio_envelope = isinstance(parsed.get("data"), dict)
    container = parsed["data"] if composio_envelope else parsed
    items_key = next((k for k in COLLECTION_KEYS if isinstance(container.get(k), list)), None)
    if not items_key:
        return None
    return parsed, composio_envelope, container[items_key]


def _is_empty_collection(response_text: str) -> bool:
    found = _collection_items(response_text)
    return found is not None and len(found[2]) == 0


def _is_failed_result(response_text: str) -> bool:
    """True when a composio tool call came back as an explicit failure
    (`successful: false`) rather than a normal collection. Some APIs validate a
    filter value's shape server-side and reject a bad-shaped one outright with
    an HTTP error instead of silently returning `{"items": []}` — confirmed on
    a real transcript: Razorpay's `payment_id` filter 400'd with "the id
    provided does not exist" when given an invoice id, so `_is_empty_collection`
    (which only recognizes the empty-list shape) never saw a reason to retry,
    even though the record genuinely existed and the empty-collection retry's
    own logic would have found it. Generic across toolkits: reads the SAME
    `{"successful": bool}` envelope already checked everywhere else in this
    file, no per-app/per-tool knowledge needed."""
    try:
        parsed = json.loads(response_text)
    except (json.JSONDecodeError, TypeError):
        return False
    return isinstance(parsed, dict) and parsed.get("successful") is False


def _has_string_param(params: dict) -> bool:
    return any(isinstance(v, str) and len(v) >= 6 for v in params.values())


def _strip_string_params(params: dict) -> dict:
    """Drop every string-valued param, keeping only numeric/boolean ones (e.g.
    `count`, `skip`) — a generic, toolkit-agnostic proxy for "pagination-shaped,
    safe to keep" vs. "a filter the model may have misused as an id lookup"."""
    return {k: v for k, v in params.items() if not isinstance(v, str)}


def _filter_collection_to_single_record(
    response_text: str, params: dict, strict: bool = False, explicit_params: dict | None = None,
) -> str:
    """When the response is a collection (e.g. Razorpay's {"items": [...]}) and
    one of the request params looks like an id that matches a single item's own
    `id`, return just that item instead of the whole collection.

    `strict` (Standard/Secure tier only — see caller): every OTHER item in a
    customer-facing collection belongs to a different customer, so when no
    param narrows it down to exactly one item, the raw collection must never
    reach the model at all — return a not-found result instead of falling back
    to the full list. Non-strict (Open tier) callers keep the original
    best-effort behavior: narrow when possible, otherwise pass the response
    through unchanged so a genuine "list everything" request still works.

    `explicit_params` — the caller's OWN params, before any enrichment (e.g.
    a remembered primary id, or the customer's raw last message) got added to
    `params` for matching purposes. Used ONLY to decide "no id given" vs "id
    given but matched nothing" on a strict miss: `params` mixing in an
    enrichment candidate is correct for trying to find a match, but wrong for
    deciding whether the CALLER actually asked for a specific record — a
    genuinely id-less request (e.g. "list 5 payments") must still get the
    "ask for the specific ID" guidance, not a misleading "no record matches
    the id provided", just because a stale remembered id from an earlier,
    unrelated flow happened to be enriched in as a search candidate. Defaults
    to `params` itself when not given, preserving old behavior for callers
    that don't do this enrichment."""
    found = _collection_items(response_text)
    if found is None:
        return response_text  # not a collection at all — already a single record
    parsed, composio_envelope, items = found
    if not items:
        return response_text  # empty collection — nothing to narrow or leak

    param_values = [v for v in params.values() if isinstance(v, str) and len(v) >= 6]
    if not param_values:
        return _no_id_given_result() if strict else response_text

    match = _find_matching_item(items, param_values)
    if not match:
        explicit_source = explicit_params if explicit_params is not None else params
        has_explicit_id = any(isinstance(v, str) and len(v) >= 6 for v in explicit_source.values())
        if strict and not has_explicit_id:
            return _no_id_given_result()
        return _not_found_result() if strict else response_text

    if not composio_envelope:
        return json.dumps(match)
    parsed["data"] = match
    return json.dumps(parsed)


def _find_matching_item(items: list, param_values: list) -> dict | None:
    for value in param_values:
        for item in items:
            if isinstance(item, dict) and str(item.get("id", "")) == value:
                return item
    return None


def _inject_entity_id(body: str, entity_id: str) -> str:
    if not body:
        return body
    try:
        parsed = json.loads(body)
        parsed["entity_id"] = entity_id
        return json.dumps(parsed)
    except (json.JSONDecodeError, Exception):
        return body


def _check_private_ip(url: str, allow_internal: bool = False):
    """Refuse requests aimed at private/internal addresses.

    CAPTAIN_INTERNAL_TOOL_HOSTS (composio-service, localhost, 127.0.0.1) exists
    so the platform can reach its own sidecar. It used to be honoured for every
    request, which meant any tenant could point a custom tool at
    http://127.0.0.1:<port>/ and read the reply — the tool runner hands the
    response body straight back to the caller, so that is a direct window onto
    every service bound to loopback on this host.

    So the allowlist now applies only when the caller passes allow_internal,
    which is reserved for tools the platform itself created and whose endpoint
    URL it set (kind="composio", written by compat.py / composio_seed_worker).
    A URL that came from a user never gets it.
    """
    from urllib.parse import urlparse
    host = urlparse(url).hostname or ""
    if allow_internal and host in INTERNAL_HOSTS:
        return
    try:
        ip = ipaddress.ip_address(socket.gethostbyname(host))
        for net in PRIVATE_RANGES:
            if ip in net:
                raise ValueError(f"Request blocked: {host} resolves to private IP {ip}")
    except socket.gaierror as e:
        raise ValueError(f"DNS resolution failed for {host}: {e}")


def _do_request(method: str, url: str, body: str, headers: dict) -> requests.Response:
    h = {"Content-Type": "application/json", **headers}
    if method.upper() == "POST":
        resp = requests.post(url, data=body, headers=h, timeout=TIMEOUT)
    else:
        resp = requests.get(url, headers=h, timeout=TIMEOUT)
    resp.raise_for_status()
    return resp

"""Picks which Composio action for a newly-connected app is the "verification
source" — a tool that can look up a single customer/user's own contact
details from just an ID they already provided, so a Standard/Secure tier
record with no email/phone of its own (e.g. a Razorpay order) can still be
verified against.

Port of Chatwoot's Captain::Llm::VerificationToolSelectorService.
"""
import json
import logging
import re

from openai import OpenAI

from app.config.settings import settings

logger = logging.getLogger(__name__)

CANDIDATE_PATTERN = re.compile(r"customer|profile|contact|\buser\b|account holder", re.IGNORECASE)

SYSTEM_PROMPT = """You are given a shortlist of tools for a connected app. One of them may be usable
to fetch a single customer/user's own profile or contact details, given an
identifier the customer already provided (e.g. a customer ID, order ID, or
email) — for the purpose of verifying that a customer is who they claim to be
(comparing the email/phone in the response against what the customer typed).

Each tool lists its output fields. Prefer a tool that:
- Returns ONE record, not a list or search result.
- Includes an email or phone field (or both) in its output.
- Requires only an ID/identifier as input, not multiple unrelated fields.

Respond with ONLY the exact slug of the single best tool for this purpose, and
nothing else. If none of the listed tools are suitable, respond with exactly:
NONE"""


class VerificationToolSelectorService:
    def __init__(self, app_name: str, tool_defs: list[dict]):
        self.app_name = app_name
        self.tool_defs = tool_defs or []
        self._candidates = None

    def select(self) -> str | None:
        candidates = self._get_candidates()
        if len(candidates) == 1:
            return candidates[0]["slug"]
        if not candidates:
            return None
        return self._ask_llm(candidates)

    def _get_candidates(self) -> list[dict]:
        if self._candidates is not None:
            return self._candidates
        self._candidates = [
            d for d in self.tool_defs
            if CANDIDATE_PATTERN.search(str(d.get("name") or ""))
            or CANDIDATE_PATTERN.search(str(d.get("description") or ""))
        ]
        return self._candidates

    def _ask_llm(self, candidates: list[dict]) -> str | None:
        try:
            client = OpenAI(api_key=settings.openai_api_key)
            response = client.chat.completions.create(
                model=settings.openai_chat_model,
                messages=[
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": self._user_prompt(candidates)},
                ],
                temperature=0.0,
            )
            return self._parse_response(response.choices[0].message.content or "", candidates)
        except Exception as e:  # noqa: BLE001
            logger.error(f"VerificationToolSelectorService failed: {e}")
            return None

    def _user_prompt(self, candidates: list[dict]) -> str:
        lines = [f"{i + 1}. {self._format_candidate(d)}" for i, d in enumerate(candidates)]
        return f"App: {self.app_name}\nCandidate tools:\n" + "\n".join(lines)

    @staticmethod
    def _format_candidate(defn: dict) -> str:
        outputs = [p.get("name") for p in (defn.get("output_params") or []) if p.get("name")][:15]
        outputs_text = ", ".join(outputs) if outputs else "none listed"
        return f"{defn.get('slug')} — {defn.get('name')}: {defn.get('description')} | output fields: {outputs_text}"

    @staticmethod
    def _parse_response(content: str, candidates: list[dict]) -> str | None:
        slug = content.strip()
        if slug.upper() == "NONE":
            return None
        return next((d["slug"] for d in candidates if d.get("slug") == slug), None)

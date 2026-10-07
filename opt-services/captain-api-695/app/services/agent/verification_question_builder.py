"""Computes the deterministic question to ask the customer for an app's
verification-source tool's own required parameter (e.g. Razorpay's
`order_id`) — the single source of truth for the orchestrator's code-level
backstop (`orchestrator.py#_deterministic_verification_ask`, for when the
model skips asking and composes a guess instead — e.g. defaulting to "email")
and its auto-execute guard (`_auto_execute_chain_call`, which also needs the
raw tool/param, not just the built question, to call the tool itself).

Port of Chatwoot's Captain::Tools::VerificationQuestionBuilder.
"""
import re
from sqlalchemy.orm import Session

from app.models.assistant import Assistant
from app.models.custom_tool import CustomTool
from app.models.composio_app_verification_tool import ComposioAppVerificationTool


class VerificationQuestionBuilder:
    def __init__(self, assistant: Assistant, db: Session, app: str):
        self.assistant = assistant
        self.db = db
        self.app = (app or "").lower()
        self._verification_tool = "_unset"
        self._custom_tool = "_unset"
        self._required_param = "_unset"

    @classmethod
    def build(cls, assistant: Assistant, db: Session, app: str) -> str | None:
        return cls(assistant, db, app).build_question()

    def build_question(self) -> str | None:
        param = self.required_param()
        if not param:
            return None
        return (
            f"Please share the exact {self.app.capitalize()} {self._humanize_param(param['name'])} "
            "so I can verify this."
        )

    def custom_tool(self) -> CustomTool | None:
        if self._custom_tool != "_unset":
            return self._custom_tool
        vt = self._verification_tool_row()
        if not vt:
            self._custom_tool = None
        else:
            self._custom_tool = (
                self.db.query(CustomTool)
                .filter_by(company_uuid=self.assistant.company_uuid, slug=vt.tool_slug)
                .first()
            )
        return self._custom_tool

    def required_param(self) -> dict | None:
        if self._required_param != "_unset":
            return self._required_param
        ct = self.custom_tool()
        schema = (ct.param_schema if ct else None) or []
        self._required_param = next((p for p in schema if p.get("required") is True), None)
        return self._required_param

    def _verification_tool_row(self) -> ComposioAppVerificationTool | None:
        if self._verification_tool != "_unset":
            return self._verification_tool
        self._verification_tool = (
            self.db.query(ComposioAppVerificationTool).filter_by(app_name=self.app).first()
        )
        return self._verification_tool

    @staticmethod
    def _humanize_param(name: str) -> str:
        """"contactId" -> "contact ID", "customer_id" -> "customer ID"."""
        spaced = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", name or "")
        words = spaced.replace("_", " ").split()
        return " ".join("ID" if w.lower() == "id" else w.lower() for w in words)

from app.services.tools.base_tool import BaseTool


class HandoffTool(BaseTool):
    name = "handoff_to_human"
    description = "Transfer the conversation to a human agent when you cannot resolve the issue or when the customer explicitly requests a human."
    parameters = {
        "type": "object",
        "properties": {
            "reason": {"type": "string", "description": "Brief reason for handing off to a human agent"},
        },
        "required": ["reason"],
    }

    def execute(self, reason: str = "") -> str:
        self._log("handoff", {"reason": reason})
        self.context["handoff_requested"] = True
        self.context["handoff_reason"] = reason
        return "HANDOFF_TO_HUMAN"

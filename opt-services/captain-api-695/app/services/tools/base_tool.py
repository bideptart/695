import logging
from typing import Any


logger = logging.getLogger(__name__)


class BaseTool:
    name: str = ""
    description: str = ""
    parameters: dict = {"type": "object", "properties": {}, "required": []}

    def __init__(self, assistant, db=None, context: dict = None):
        self.assistant = assistant
        self.db = db
        self.context = context or {}

    def to_openai_spec(self) -> dict:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": self.parameters,
            },
        }

    def execute(self, **kwargs) -> Any:
        raise NotImplementedError

    def _log(self, action: str, details: dict = None):
        aid = self.assistant.id if self.assistant else "voice"
        logger.info(f"[Tool] {self.name} action={action} assistant={aid} details={details or {}}")

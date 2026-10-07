from app.services.tools.base_tool import BaseTool


class ResolveConversationTool(BaseTool):
    name = "resolve_conversation"
    description = "Mark the current conversation as resolved when the customer's issue has been fully addressed."
    parameters = {"type": "object", "properties": {}, "required": []}

    def execute(self) -> str:
        self._log("resolve")
        self.context["resolve_requested"] = True
        return "Conversation marked as resolved."


class AddLabelTool(BaseTool):
    name = "add_label_to_conversation"
    description = "Add a label to the current conversation for categorisation."
    parameters = {
        "type": "object",
        "properties": {
            "label": {"type": "string", "description": "The label to add (e.g. 'billing', 'urgent', 'bug')"},
        },
        "required": ["label"],
    }

    def execute(self, label: str) -> str:
        self._log("add_label", {"label": label})
        labels = self.context.setdefault("labels_to_add", [])
        labels.append(label)
        return f"Label '{label}' added to conversation."


class AddPrivateNoteTool(BaseTool):
    name = "add_private_note"
    description = "Add an internal note to the conversation visible only to agents, not the customer."
    parameters = {
        "type": "object",
        "properties": {
            "note": {"type": "string", "description": "The internal note content"},
        },
        "required": ["note"],
    }

    def execute(self, note: str) -> str:
        self._log("private_note")
        notes = self.context.setdefault("private_notes", [])
        notes.append(note)
        return "Private note added."


class AddContactNoteTool(BaseTool):
    name = "add_contact_note"
    description = "Add a note to the customer's contact record."
    parameters = {
        "type": "object",
        "properties": {
            "note": {"type": "string", "description": "The note to add to the contact record"},
        },
        "required": ["note"],
    }

    def execute(self, note: str) -> str:
        self._log("contact_note")
        notes = self.context.setdefault("contact_notes", [])
        notes.append(note)
        return "Contact note added."


class UpdatePriorityTool(BaseTool):
    name = "update_priority"
    description = "Set the priority level of the current conversation."
    parameters = {
        "type": "object",
        "properties": {
            "priority": {
                "type": "string",
                "enum": ["low", "medium", "high", "urgent"],
                "description": "Priority level to set",
            },
        },
        "required": ["priority"],
    }

    def execute(self, priority: str) -> str:
        self._log("update_priority", {"priority": priority})
        self.context["priority"] = priority
        return f"Conversation priority set to {priority}."

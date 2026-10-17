from app.services.tools.base_tool import BaseTool
from app.services.llm.embedding_service import generate_embedding
from app.services.llm.translate_query_service import translate_query
from app.utils.vector_search import search_faqs_by_embedding
from app.services.analytics import usage_log as analytics_log


class FaqLookupTool(BaseTool):
    name = "faq_lookup"
    description = "Search the knowledge base using semantic similarity to find relevant FAQ answers. Always call this before answering product, policy, pricing, or support questions."
    parameters = {
        "type": "object",
        "properties": {
            "query": {"type": "string", "description": "The question or topic to search for in the FAQ database"},
        },
        "required": ["query"],
    }

    def execute(self, query: str) -> str:
        self._log("faq_lookup", {"query": query})
        # Translate query to English before embedding — matches Floatchat behaviour
        translated = translate_query(query, target_language="English")
        embedding = generate_embedding(translated)
        if not embedding:
            return f"No relevant FAQs found for: {query}"

        faqs = search_faqs_by_embedding(self.db, embedding, self.assistant.id, self.assistant.company_uuid, limit=5)
        analytics_log.note_lookup(self.context, embedding, faqs)
        if not faqs:
            return f"No relevant FAQs found for: {query}"

        self._log("faq_found", {"query": query, "count": len(faqs)})
        return "\n\n".join(f"Q: {f.question}\nA: {f.answer}" for f in faqs)

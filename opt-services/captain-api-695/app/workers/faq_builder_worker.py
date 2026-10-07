import logging
from app.workers.celery_app import celery_app
from app.config.database import SessionLocal
from app.models.document import Document
from app.models.faq import FAQ
from app.services.documents.faq_builder_service import extract_faqs_from_content
from app.services.llm.embedding_service import generate_embedding

logger = logging.getLogger(__name__)


@celery_app.task(name="app.workers.faq_builder_worker.build_faqs_from_document", bind=True, max_retries=2)
def build_faqs_from_document(self, document_id: int):
    db = SessionLocal()
    try:
        doc = db.query(Document).filter_by(id=document_id).first()
        if not doc or not doc.content:
            return

        faqs = extract_faqs_from_content(doc.content)
        logger.info(f"Extracted {len(faqs)} FAQs from document {document_id}")
        if faqs:
            _reconcile(db, doc, faqs)

        # Only now is the document truly done — text stored *and* FAQs mined — so
        # this is the transition the dashboard shows as "ready".
        doc.status = 2  # available
        db.commit()
        logger.info(f"Document {document_id} marked available")
    except Exception as e:
        logger.error(f"FAQ build failed for document {document_id}: {e}")
        db.rollback()
        doc = db.query(Document).filter_by(id=document_id).first()
        if doc and doc.content:
            # Text is stored — the document is still usable, only FAQ mining
            # failed. Mark it available (matches Chatwoot) and record why.
            doc.status = 2  # available
            doc.metadata_ = {**(doc.metadata_ or {}), "error": f"FAQ generation failed: {e}"}
            db.commit()
        elif doc:
            doc.status = 3  # failed
            doc.metadata_ = {**(doc.metadata_ or {}), "error": f"FAQ generation failed: {e}"}
            db.commit()
        raise self.retry(exc=e, countdown=120)
    finally:
        db.close()


def _reconcile(db, doc: Document, faqs: list) -> None:
    """Refresh this document's mined FAQs against a fresh generation, matching on
    the question. Mirrors Chatwoot's Captain::Documents::FaqBuilderJob#replace_mined_responses:

      - a question the page still supports keeps its row (answer updated if changed)
      - a new question is inserted
      - a question the page no longer answers is removed

    FAQs a human has edited (``edited = True``) are never touched — editing a
    suggestion is what approves it, and a re-crawl must not throw that work away.
    """
    stale = {
        f.question: f
        for f in db.query(FAQ).filter_by(
            documentable_id=doc.id, documentable_type="Document", edited=False
        )
    }

    for faq_data in faqs:
        question = faq_data["question"]
        answer = faq_data["answer"]
        existing = stale.pop(question, None)
        if existing:
            if existing.answer != answer:
                existing.answer = answer
                existing.embedding = generate_embedding(f"{question}\n{answer}")
            continue
        # Embed the Q&A on the same record, in this transaction — mirrors
        # Chatwoot's Captain::AssistantResponse, where the vector belongs to the
        # row. A null embedding just means "not searchable yet", never a lost FAQ.
        db.add(
            FAQ(
                company_uuid=doc.company_uuid,
                assistant_id=doc.assistant_id,
                documentable_id=doc.id,
                documentable_type="Document",
                question=question,
                answer=answer,
                embedding=generate_embedding(f"{question}\n{answer}"),
                status=1,  # approved
            )
        )

    for orphan in stale.values():
        db.delete(orphan)

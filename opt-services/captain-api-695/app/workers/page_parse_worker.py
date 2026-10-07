import logging
from app.workers.celery_app import celery_app
from app.config.database import SessionLocal
from app.models.document import Document
from app.models.faq import FAQ
from app.services.documents.crawler_service import extract_text_from_url
from app.services.documents.faq_builder_service import extract_faqs_from_content
from app.workers.embedding_worker import update_faq_embedding

logger = logging.getLogger(__name__)


@celery_app.task(name="app.workers.page_parse_worker.parse_page", bind=True, max_retries=2)
def parse_page(self, document_id: int, page_url: str):
    db = SessionLocal()
    try:
        doc = db.query(Document).filter_by(id=document_id).first()
        if not doc:
            return

        text = extract_text_from_url(page_url)
        if not text:
            return

        faqs = extract_faqs_from_content(text)
        logger.info(f"Extracted {len(faqs)} FAQs from {page_url}")

        for faq_data in faqs:
            faq = FAQ(
                company_uuid=doc.company_uuid,
                assistant_id=doc.assistant_id,
                documentable_id=doc.id,
                documentable_type="Document",
                question=faq_data["question"],
                answer=faq_data["answer"],
                status=1,
            )
            db.add(faq)
            db.flush()
            update_faq_embedding.delay(faq.id)

        db.commit()
    except Exception as e:
        logger.error(f"Page parse failed for {page_url}: {e}")
        db.rollback()
        raise self.retry(exc=e, countdown=60)
    finally:
        db.close()

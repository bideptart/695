import logging
import requests
from app.workers.celery_app import celery_app
from app.config.database import SessionLocal
from app.models.document import Document
from app.services.documents.pdf_service import extract_text_from_pdf_bytes
from app.workers.faq_builder_worker import build_faqs_from_document

logger = logging.getLogger(__name__)


@celery_app.task(name="app.workers.pdf_worker.process_pdf", bind=True, max_retries=2)
def process_pdf(self, document_id: int, pdf_bytes: bytes = None, pdf_url: str = None):
    db = SessionLocal()
    try:
        doc = db.query(Document).filter_by(id=document_id).first()
        if not doc:
            return

        doc.status = 1  # processing
        db.commit()

        if pdf_bytes is None and pdf_url:
            resp = requests.get(pdf_url, timeout=30)
            resp.raise_for_status()
            pdf_bytes = resp.content

        if not pdf_bytes:
            raise ValueError("No PDF content available")

        text = extract_text_from_pdf_bytes(pdf_bytes)
        if not text:
            raise ValueError("Could not extract text from PDF")

        doc.content = text
        db.commit()

        build_faqs_from_document.delay(document_id)
        logger.info(f"PDF processed for document {document_id}, {len(text)} chars extracted")
    except Exception as e:
        logger.error(f"PDF processing failed for document {document_id}: {e}")
        db.query(Document).filter_by(id=document_id).update({"status": 3})
        db.commit()
        raise self.retry(exc=e, countdown=120)
    finally:
        db.close()

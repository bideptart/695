import logging
from app.workers.celery_app import celery_app
from app.config.database import SessionLocal
from app.models.faq import FAQ
from app.services.llm.embedding_service import generate_embedding

logger = logging.getLogger(__name__)


@celery_app.task(name="app.workers.embedding_worker.update_faq_embedding", bind=True, max_retries=3)
def update_faq_embedding(self, faq_id: int):
    db = SessionLocal()
    try:
        faq = db.query(FAQ).filter_by(id=faq_id).first()
        if not faq:
            return
        text = f"{faq.question}\n{faq.answer}"
        embedding = generate_embedding(text)
        if embedding:
            faq.embedding = embedding
            db.commit()
            logger.info(f"Embedding updated for FAQ {faq_id}")
    except Exception as e:
        logger.error(f"Embedding failed for FAQ {faq_id}: {e}")
        db.rollback()
        raise self.retry(exc=e, countdown=60)
    finally:
        db.close()

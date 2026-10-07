import logging
from app.workers.celery_app import celery_app
from app.services.webhook_delivery_service import deliver_webhook

logger = logging.getLogger(__name__)


@celery_app.task(name="app.workers.webhook_worker.deliver_submission_webhook")
def deliver_submission_webhook(url: str, payload: dict):
    """Fire-and-forget webhook delivery for template submissions."""
    deliver_webhook(url, payload)

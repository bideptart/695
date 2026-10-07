from celery import Celery
from app.config.settings import settings

celery_app = Celery(
    "captain",
    broker=settings.redis_url,
    backend=settings.redis_url,
    include=[
        "app.workers.crawl_worker",
        "app.workers.page_parse_worker",
        "app.workers.pdf_worker",
        "app.workers.faq_builder_worker",
        "app.workers.embedding_worker",
        "app.workers.composio_seed_worker",
        "app.workers.webhook_worker",
    ],
)

celery_app.conf.update(
    task_always_eager=settings.celery_task_always_eager,
    task_eager_propagates=settings.celery_task_always_eager,
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    task_routes={
        "app.workers.crawl_worker.*": {"queue": "low"},
        "app.workers.page_parse_worker.*": {"queue": "low"},
        "app.workers.pdf_worker.*": {"queue": "low"},
        "app.workers.faq_builder_worker.*": {"queue": "low"},
        "app.workers.embedding_worker.*": {"queue": "default"},
        "app.workers.composio_seed_worker.*": {"queue": "default"},
        "app.workers.webhook_worker.*": {"queue": "default"},
    },
)

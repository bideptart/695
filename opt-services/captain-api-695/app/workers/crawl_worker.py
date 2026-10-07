import logging
from datetime import datetime, timezone

from app.workers.celery_app import celery_app
from app.config.database import SessionLocal
from app.models.document import Document
from app.services.documents.crawler_service import discover_pages, extract_text_from_url
from app.workers.faq_builder_worker import build_faqs_from_document

logger = logging.getLogger(__name__)

MAX_CONTENT_LENGTH = 200_000


@celery_app.task(name="app.workers.crawl_worker.crawl_document", bind=True, max_retries=2)
def crawl_document(self, document_id: int):
    """Read the submitted URL and every same-host page linked from it, storing
    each page as its own document, then hand each one to the FAQ builder.

    Mirrors Chatwoot's chain: Captain::Documents::CrawlJob discovers the pages and
    Captain::Tools::SimplePageCrawlParserJob turns each into a Captain::Document
    with its own Captain::Documents::FaqBuilderJob. One page per document keeps
    each FAQ-generation call focused on a single topic, which is what produces a
    full knowledge base instead of one thin batch from a merged blob.
    """
    db = SessionLocal()
    try:
        doc = db.query(Document).filter_by(id=document_id).first()
        if not doc:
            return

        doc.status = 1  # in_progress
        db.commit()

        pages = discover_pages(doc.external_link)
        logger.info(f"Crawling {len(pages)} page(s) for document {document_id}")

        submitted = _normalize(doc.external_link)
        parsed_any = False

        for page_url in pages:
            try:
                if _normalize(page_url) == submitted:
                    parsed_any = _parse_submitted(db, doc) or parsed_any
                else:
                    parsed_any = _parse_child(db, doc, page_url) or parsed_any
            except Exception as e:  # noqa: BLE001 — one bad page must not fail the crawl
                logger.error(f"Page failed during crawl of document {document_id}: {page_url}: {e}")
                db.rollback()

        if not parsed_any:
            db.rollback()
            doc = db.query(Document).filter_by(id=document_id).first()
            if doc:
                _fail(db, doc, "No readable content could be fetched from this URL.")

    except Exception as e:
        logger.error(f"Crawl failed for document {document_id}: {e}")
        db.rollback()
        doc = db.query(Document).filter_by(id=document_id).first()
        if doc:
            _fail(db, doc, f"Crawl failed: {e}")
        raise self.retry(exc=e, countdown=60)
    finally:
        db.close()


def _parse_submitted(db, doc: Document) -> bool:
    """Fill the submitted document from its own page and build its FAQs. The
    document stays ``in_progress`` until the FAQ builder finishes and flips it to
    ``available`` — so "ready" in the dashboard means text *and* FAQs are done."""
    content = extract_text_from_url(doc.external_link)[:MAX_CONTENT_LENGTH]
    if not content:
        return False

    doc.content = content
    doc.status = 1  # in_progress — content stored, FAQ mining still to run
    doc.sync_status = 1  # synced
    doc.last_synced_at = datetime.now(timezone.utc)
    doc.metadata_ = {**(doc.metadata_ or {}), "is_pdf": False, "error": None}
    db.commit()

    _build_faqs(db, doc.id)
    return True


def _parse_child(db, parent: Document, page_url: str) -> bool:
    """One discovered page -> its own document + FAQ build. Mirrors
    Captain::Tools::SimplePageCrawlParserJob."""
    existing = (
        db.query(Document)
        .filter_by(assistant_id=parent.assistant_id, external_link=page_url)
        .first()
    )
    # Already read on an earlier crawl — re-reading would cost a fetch and an LLM
    # call to arrive at the same content.
    if existing and existing.status == 2:
        return False

    content = extract_text_from_url(page_url)[:MAX_CONTENT_LENGTH]
    if not content:
        return False

    child = existing or Document(
        company_uuid=parent.company_uuid,
        assistant_id=parent.assistant_id,
        name=page_url,
        external_link=page_url,
        metadata_={"is_pdf": False, "parent_document_id": parent.id, "error": None},
    )
    child.content = content
    child.status = 1  # in_progress — the FAQ builder flips it to available
    child.sync_status = 1  # synced
    child.last_synced_at = datetime.now(timezone.utc)
    db.add(child)
    db.commit()

    _build_faqs(db, child.id)
    return True


def _build_faqs(db, document_id: int) -> None:
    """Run FAQ mining for a just-stored document. On any failure the text is
    already saved, so the document is flipped to ``available`` anyway rather than
    left showing "processing" forever."""
    try:
        build_faqs_from_document.delay(document_id)
    except Exception as e:  # noqa: BLE001
        logger.error(f"FAQ build errored for document {document_id}: {e}")
        db.rollback()
        doc = db.query(Document).filter_by(id=document_id).first()
        if doc and doc.status != 2:
            doc.status = 2  # available — text is usable even if FAQ mining failed
            doc.metadata_ = {**(doc.metadata_ or {}), "error": f"FAQ generation failed: {e}"}
            db.commit()


def _normalize(url: str) -> str:
    return (url or "").split("#", 1)[0].rstrip("/")


def _fail(db, doc, message: str):
    doc.status = 3  # failed
    doc.sync_status = 2  # failed
    doc.metadata_ = {**(doc.metadata_ or {}), "error": message}
    db.commit()

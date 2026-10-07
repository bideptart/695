from sqlalchemy.orm import Session
from app.models.faq import FAQ


def search_faqs_by_embedding(
    db: Session,
    embedding: list[float],
    assistant_id: int,
    company_uuid: str,
    limit: int = 5,
) -> list[FAQ]:
    """Cosine similarity search on FAQ embeddings using pgvector.

    Scoped by company_uuid as well as assistant_id. assistant_id alone is not a
    tenant boundary — it is a global integer — so filtering on it by itself lets
    a row written against another tenant's assistant surface in this tenant's
    answers. company_uuid is required rather than optional so a new caller has
    to supply it instead of silently getting the unscoped query back.

    ``embedding`` is passed straight to pgvector's ``cosine_distance`` as a list
    of floats — pgvector-sqlalchemy binds it as a vector literal. (Pre-stringifying
    it to ``"[...]"`` makes pgvector try to ``float()`` the whole bracketed string
    and raise "could not convert string to float".)
    """
    if not embedding or not company_uuid:
        return []
    return (
        db.query(FAQ)
        .filter(
            FAQ.company_uuid == company_uuid,
            FAQ.assistant_id == assistant_id,
            FAQ.status == 1,
        )
        .filter(FAQ.embedding.isnot(None))
        .order_by(FAQ.embedding.cosine_distance(embedding))
        .limit(limit)
        .all()
    )

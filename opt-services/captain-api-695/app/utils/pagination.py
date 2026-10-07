from sqlalchemy.orm import Query


def paginate(query: Query, page: int = 1, per_page: int = 25):
    page = max(1, page)
    total = query.count()
    items = query.offset((page - 1) * per_page).limit(per_page).all()
    return items, {"total_count": total, "page": page, "per_page": per_page}

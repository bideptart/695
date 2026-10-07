import redis as redis_lib
from app.config.settings import settings

redis_client = redis_lib.from_url(settings.redis_url, decode_responses=True)

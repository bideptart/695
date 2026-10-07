"""Auth for the Captain admin console. Its own users and signing key; tenant tokens are never accepted here."""
import base64
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, Request
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from app.config.database import get_db
from app.config.redis import redis_client
from app.config.settings import settings
from app.models.admin import AdminUser

_SCRYPT = {"n": 2 ** 14, "r": 8, "p": 1}
_AUDIENCE = "captain-admin"
LOGIN_MAX_FAILURES = 5
LOGIN_MAX_FAILURES_PER_EMAIL = 20
LOGIN_LOCK_SECONDS = 900


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, dklen=32, **_SCRYPT)
    return "scrypt$" + base64.b64encode(salt).decode() + "$" + base64.b64encode(digest).decode()


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, salt_b64, digest_b64 = stored.split("$", 2)
        if scheme != "scrypt":
            return False
        digest = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt_b64), dklen=32, **_SCRYPT)
        return hmac.compare_digest(digest, base64.b64decode(digest_b64))
    except Exception:
        return False


def _signing_key() -> str:
    if not settings.captain_admin_jwt_secret:
        raise HTTPException(status_code=503, detail="Captain admin console is not configured.")
    return settings.captain_admin_jwt_secret


def issue_token(user: AdminUser) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user.uuid,
        "ver": user.token_version or 0,
        "aud": _AUDIENCE,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=settings.captain_admin_token_hours)).timestamp()),
    }
    return jwt.encode(payload, _signing_key(), algorithm="HS256")


def client_ip(request: Request) -> str:
    # Set by the admin-captain nginx; the request reaches here through Cloudflare, so X-Real-IP is a proxy address.
    return (request.headers.get("X-Captain-Admin-Client-IP") or request.headers.get("X-Real-IP")
            or (request.client.host if request.client else "") or "")[:64]


def require_gateway(request: Request) -> None:
    """Only the admin-captain nginx knows this secret, so the public /captain-api path cannot reach these routes."""
    expected = settings.captain_admin_gateway_secret
    provided = request.headers.get("X-Captain-Admin-Gateway", "")
    if not expected or not hmac.compare_digest(provided, expected):
        raise HTTPException(status_code=404, detail="Not Found")


def _lock_keys(email: str, ip: str) -> tuple[str, str]:
    h = lambda v: hashlib.sha256(v.encode()).hexdigest()
    return f"captain:admin:login-fail:{h(email + '|' + ip)}", f"captain:admin:login-fail-email:{h(email)}"


def login_locked(email: str, ip: str) -> bool:
    try:
        pair, per_email = _lock_keys(email, ip)
        return (int(redis_client.get(pair) or 0) >= LOGIN_MAX_FAILURES
                or int(redis_client.get(per_email) or 0) >= LOGIN_MAX_FAILURES_PER_EMAIL)
    except Exception:
        return False


def record_login_failure(email: str, ip: str) -> None:
    try:
        for key in _lock_keys(email, ip):
            redis_client.incr(key)
            redis_client.expire(key, LOGIN_LOCK_SECONDS)
    except Exception:
        pass


def clear_login_failures(email: str, ip: str) -> None:
    try:
        redis_client.delete(*_lock_keys(email, ip))
    except Exception:
        pass


def current_admin(request: Request, db: Session = Depends(get_db), _=Depends(require_gateway)) -> AdminUser:
    header = request.headers.get("Authorization", "")
    token = header.split(" ", 1)[1].strip() if header.startswith("Bearer ") else ""
    if not token:
        raise HTTPException(status_code=401, detail="Sign in required.")
    try:
        payload = jwt.decode(token, _signing_key(), algorithms=["HS256"], audience=_AUDIENCE)
    except JWTError:
        raise HTTPException(status_code=401, detail="Session expired. Sign in again.")
    user = db.query(AdminUser).filter_by(uuid=payload.get("sub")).first()
    if not user or not user.is_active or (user.token_version or 0) != payload.get("ver"):
        raise HTTPException(status_code=401, detail="Session expired. Sign in again.")
    request.state.admin = user
    return user


def require_role(*roles: str):
    def checker(admin: AdminUser = Depends(current_admin)) -> AdminUser:
        if admin.role not in roles:
            raise HTTPException(status_code=403, detail="Your role cannot do this.")
        return admin
    return checker


can_edit = require_role("owner", "admin")
owner_only = require_role("owner")

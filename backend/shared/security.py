"""Authentication & authorization shared by all services.

The Identity Service issues a signed JWT. Every other service verifies it locally
(stateless), so services do not need to call Identity on every request.
The token is delivered as an httpOnly, SameSite=Strict cookie for the browser and
also returned in the login body for API clients (load tests, scripts).
"""
import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Callable

import bcrypt
import redis
from fastapi import Depends, Header, HTTPException, Request, status
from jose import JWTError, jwt
from pydantic import BaseModel

from .config import settings

ROLES = ("admin", "owner", "employee", "customer")
log = logging.getLogger("stocksync.security")


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=12)).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), hashed.encode())
    except ValueError:
        return False


class Principal(BaseModel):
    user_id: int
    role: str
    name: str = ""
    email: str = ""
    business_id: int | None = None
    store_ids: list[int] = []  # employee: assigned store(s); owner: owned stores
    plan: str | None = None  # business subscription plan code
    customer_id: int | None = None

    @property
    def is_staff(self) -> bool:
        return self.role in ("owner", "employee")

    def can_access_store(self, store_id: int, business_id: int | None = None) -> bool:
        if self.role == "admin":
            return True
        if self.role == "owner":
            return (business_id is not None and business_id == self.business_id) or store_id in self.store_ids
        if self.role == "employee":
            return store_id in self.store_ids
        return False


def create_access_token(principal: Principal) -> str:
    now = datetime.now(timezone.utc)
    claims = principal.model_dump()
    claims.update({"sub": str(principal.user_id), "iat": now, "jti": uuid.uuid4().hex,
                   "exp": now + timedelta(minutes=settings.jwt_expire_minutes)})
    return jwt.encode(claims, settings.jwt_secret, algorithm=settings.jwt_algorithm)


# ---- Server-side logout -------------------------------------------------------------------------
# Tokens are stateless, so logging out must also make the old token unusable everywhere, not just
# delete the browser cookie. Each token carries a unique id (jti); logout puts that id on a Redis
# deny-list until the token would have expired anyway, and every service checks the list.
_REVOKED = "auth:revoked:"
_redis_client: "redis.Redis | None" = None


def _redis() -> "redis.Redis | None":
    global _redis_client
    if _redis_client is None:
        try:
            _redis_client = redis.Redis.from_url(settings.redis_url, socket_timeout=0.3, socket_connect_timeout=0.3)
        except Exception:  # noqa: BLE001 - a bad URL must not take the service down
            return None
    return _redis_client


def revoke_token(token: str | None) -> bool:
    """End the session behind `token`. Returns False if the token is unreadable or Redis is down."""
    if not token:
        return False
    try:
        data = jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    except JWTError:
        return False  # already invalid: nothing to revoke
    jti, exp = data.get("jti"), data.get("exp")
    r = _redis()
    if not jti or not exp or r is None:
        return False
    ttl = int(exp - datetime.now(timezone.utc).timestamp())
    if ttl <= 0:
        return True
    try:
        r.set(_REVOKED + jti, 1, ex=ttl)
        return True
    except redis.RedisError as exc:
        log.warning("could not revoke token: %s", exc)
        return False


def _is_revoked(jti: str | None) -> bool:
    r = _redis()
    if not jti or r is None:
        return False
    try:
        return bool(r.exists(_REVOKED + jti))
    except redis.RedisError as exc:
        # Fail open like the rate limiter: the browser cookie is deleted on logout regardless.
        log.warning("revocation check skipped (redis unavailable): %s", exc)
        return False


def decode_token(token: str) -> Principal:
    try:
        data = jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    except JWTError as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token") from exc
    if _is_revoked(data.get("jti")):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "This session has ended. Please log in again.")
    return Principal(**{k: v for k, v in data.items() if k in Principal.model_fields})


def extract_token(request: Request) -> str | None:
    auth = request.headers.get("authorization")
    if auth and auth.lower().startswith("bearer "):
        return auth[7:]
    return request.cookies.get(settings.cookie_name)


def get_optional_principal(request: Request) -> Principal | None:
    token = extract_token(request)
    if not token:
        return None
    try:
        return decode_token(token)
    except HTTPException:
        return None


def get_principal(request: Request) -> Principal:
    token = extract_token(request)
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Authentication required")
    return decode_token(token)


def require_roles(*roles: str) -> Callable[..., Principal]:
    def dep(principal: Principal = Depends(get_principal)) -> Principal:
        if principal.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You do not have permission to perform this action")
        return principal

    return dep


PLAN_RANK = {"basic": 1, "growth": 2, "pro": 3}


def require_plan(min_plan: str) -> Callable[..., Principal]:
    """Feature gating by subscription plan (admins bypass)."""

    def dep(principal: Principal = Depends(get_principal)) -> Principal:
        if principal.role == "admin":
            return principal
        if PLAN_RANK.get(principal.plan or "", 0) < PLAN_RANK[min_plan]:
            raise HTTPException(
                status.HTTP_402_PAYMENT_REQUIRED,
                f"This feature requires the {min_plan.title()} plan or higher. Upgrade in Subscription & Billing.",
            )
        return principal

    return dep


def require_internal(x_internal_key: str | None = Header(default=None)) -> None:
    """Protects service-to-service endpoints."""
    if x_internal_key != settings.internal_api_key:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Internal endpoint")

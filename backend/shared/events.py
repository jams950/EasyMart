"""Event publishing (transactional outbox) and idempotent consumption helpers."""
import logging
import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from .platform_models import AuditLog, OutboxEvent

log = logging.getLogger("stocksync.events")

# Which services consume which event types. The outbox relay fans each event out to
# one RabbitMQ queue per consuming service ("<service>.events").
SUBSCRIPTIONS: dict[str, list[str]] = {
    "store.upserted": ["catalog"],
    "business.status_changed": ["catalog", "analytics"],
    "inventory.updated": ["catalog"],
    "inventory.low_stock": ["analytics"],
    "order.created": ["analytics"],
    "order.status_changed": ["analytics", "catalog"],
    "review.changed": ["catalog"],
    "review.created": ["analytics"],
    "review.replied": ["analytics"],
    "payment.submitted": ["analytics"],
    "payment.reviewed": ["analytics"],
    "user.registered": ["analytics"],
    "business.registered": ["analytics"],
    "contact.received": ["analytics"],
    "listing.submitted": ["analytics"],
    "listing.reviewed": ["analytics"],
    "store_photo.submitted": ["analytics"],
    "store_photo.reviewed": ["analytics"],
    "store.reviewed": ["analytics"],
    "photo.reported": ["analytics"],
    "reservation.expired": ["orders"],
    "listing.price_changed": ["analytics"],
}


def emit(db: Session, event_type: str, payload: dict[str, Any], source: str) -> OutboxEvent:
    """Stage an event inside the caller's transaction. It is only published if the
    surrounding business transaction commits (no lost or phantom events)."""
    ev = OutboxEvent(event_id=uuid.uuid4(), event_type=event_type, source=source, payload=payload)
    db.add(ev)
    return ev


def claim_event(db: Session, consumer: str, event_id: str, event_type: str) -> bool:
    """Record that `consumer` is processing `event_id`. Returns False if it was already
    processed. Must run in the same transaction as the handler's side effects so that
    the effect and the ledger entry commit (or roll back) together."""
    row = db.execute(
        text(
            "INSERT INTO platform.processed_events (consumer, event_id, event_type) "
            "VALUES (:c, :e, :t) ON CONFLICT (consumer, event_id) DO NOTHING RETURNING id"
        ),
        {"c": consumer, "e": event_id, "t": event_type},
    ).first()
    if row is None:
        log.info("duplicate event ignored consumer=%s event_id=%s type=%s", consumer, event_id, event_type)
        return False
    return True


def audit(
    db: Session,
    service: str,
    action: str,
    principal=None,
    entity_type: str | None = None,
    entity_id: Any = None,
    details: dict | None = None,
    ip: str | None = None,
) -> None:
    db.add(
        AuditLog(
            service=service,
            actor_user_id=getattr(principal, "user_id", None),
            actor_role=getattr(principal, "role", None),
            action=action,
            entity_type=entity_type,
            entity_id=str(entity_id) if entity_id is not None else None,
            details=details,
            ip_address=ip,
        )
    )

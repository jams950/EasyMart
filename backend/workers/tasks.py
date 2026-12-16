import logging
from datetime import datetime, timezone

from celery.exceptions import Retry
from sqlalchemy import select

from shared.db import SessionLocal
from shared.events import SUBSCRIPTIONS
from shared.platform_models import OutboxEvent

from services.analytics_service import consumers as analytics_consumers
from services.catalog_service import consumers as catalog_consumers
from services.order_service import consumers as order_consumers

from .celery_app import app

log = logging.getLogger("stocksync.workers")


@app.task(name="platform.relay_outbox")
def relay_outbox(batch_size: int = 200) -> int:
    """Publish committed outbox events to every subscribed service queue.
    FOR UPDATE SKIP LOCKED lets several relay workers run concurrently without
    publishing the same row twice in the normal case. If publishing fails the row
    stays unpublished and is retried on the next tick (at-least-once)."""
    published = 0
    with SessionLocal() as db:
        rows = db.scalars(select(OutboxEvent).where(OutboxEvent.published_at.is_(None)).order_by(OutboxEvent.id)
                          .limit(batch_size).with_for_update(skip_locked=True)).all()
        for ev in rows:
            message = {"event_id": str(ev.event_id), "event_type": ev.event_type, "source": ev.source,
                       "payload": ev.payload, "created_at": ev.created_at.isoformat()}
            try:
                for consumer in SUBSCRIPTIONS.get(ev.event_type, []):
                    app.send_task(f"{consumer}.handle_event", args=[message], queue=f"{consumer}.events")
                ev.published_at = datetime.now(timezone.utc)
                published += 1
            except Exception as exc:  # broker down: keep for retry
                ev.attempts += 1
                ev.last_error = str(exc)[:500]
                log.warning("publish failed event=%s: %s", ev.event_id, exc)
                break
        db.commit()
    if published:
        log.info("relayed %d event(s)", published)
    return published


def _consumer_task(name: str, handler):
    @app.task(name=f"{name}.handle_event", bind=True, max_retries=10, default_retry_delay=3)
    def _task(self, event: dict) -> str:
        try:
            result = handler(event)
            log.info("consumer=%s event=%s type=%s result=%s", name, event["event_id"], event["event_type"], result)
            return result
        except Retry:
            raise
        except Exception as exc:
            log.exception("consumer=%s failed event=%s", name, event["event_id"])
            raise self.retry(exc=exc)

    return _task


catalog_handle = _consumer_task("catalog", catalog_consumers.handle)
orders_handle = _consumer_task("orders", order_consumers.handle)
analytics_handle = _consumer_task("analytics", analytics_consumers.handle)


@app.task(name="inventory.expire_reservations")
def expire_reservations() -> int:
    from services.inventory_service.logic import expire_due

    with SessionLocal() as db:
        orders = expire_due(db)
        db.commit()
    if orders:
        log.info("expired reservations for orders %s", orders)
    return len(orders)

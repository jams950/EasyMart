"""Re-publish outbox events to their consumers (operations / failure-recovery tool).

    python -m scripts.replay_events --minutes 60          # replay the last hour
    python -m scripts.replay_events --event-id <uuid>      # replay one event

Consumers are idempotent (platform.processed_events), so events that were already
applied are skipped with result 'duplicate'; events that were lost are applied."""
import argparse
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from shared.db import SessionLocal
from shared.events import SUBSCRIPTIONS
from shared.platform_models import OutboxEvent
from workers.celery_app import app


def main(minutes: int | None, event_id: str | None) -> None:
    with SessionLocal() as db:
        stmt = select(OutboxEvent).order_by(OutboxEvent.id)
        if event_id:
            stmt = stmt.where(OutboxEvent.event_id == event_id)
        else:
            stmt = stmt.where(OutboxEvent.created_at >= datetime.now(timezone.utc) - timedelta(minutes=minutes or 60))
        n = 0
        for ev in db.scalars(stmt):
            msg = {"event_id": str(ev.event_id), "event_type": ev.event_type, "source": ev.source, "payload": ev.payload,
                   "created_at": ev.created_at.isoformat()}
            for consumer in SUBSCRIPTIONS.get(ev.event_type, []):
                app.send_task(f"{consumer}.handle_event", args=[msg], queue=f"{consumer}.events")
                n += 1
        print(f"re-published {n} message(s)")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--minutes", type=int, default=60)
    ap.add_argument("--event-id")
    a = ap.parse_args()
    main(a.minutes, a.event_id)

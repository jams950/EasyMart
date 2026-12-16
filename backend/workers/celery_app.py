"""Celery application: distributed background processing over RabbitMQ.

Queues (one per consuming service, so each can be scaled or stopped independently):
  platform.relay     outbox relay (reads platform.event_outbox, publishes events)
  catalog.events     catalog consumers (store directory replica, stock snapshots)
  orders.events      order consumers (reservation expiry -> cancel order)
  analytics.events   analytics consumers (sales facts, notifications, live push)
  inventory.jobs     periodic reservation expiry

Delivery is at-least-once (acks_late + retries). Consumers are idempotent via
platform.processed_events, so redelivered or duplicated messages are harmless.
"""
from celery import Celery
from kombu import Queue

from shared.config import settings

app = Celery("stocksync", broker=settings.celery_broker_url, backend=settings.celery_result_backend,
             include=["workers.tasks"])

app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    task_acks_late=True,  # message is acked only after the task finishes -> survives worker crashes
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    task_ignore_result=True,
    broker_connection_retry_on_startup=True,
    task_queues=[Queue("platform.relay"), Queue("catalog.events"), Queue("orders.events"), Queue("analytics.events"),
                 Queue("inventory.jobs")],
    task_default_queue="platform.relay",
    task_routes={
        "platform.relay_outbox": {"queue": "platform.relay"},
        "catalog.handle_event": {"queue": "catalog.events"},
        "orders.handle_event": {"queue": "orders.events"},
        "analytics.handle_event": {"queue": "analytics.events"},
        "inventory.expire_reservations": {"queue": "inventory.jobs"},
    },
    beat_schedule={
        "relay-outbox": {"task": "platform.relay_outbox", "schedule": settings.outbox_relay_interval_seconds,
                         "options": {"expires": 5}},
        "expire-reservations": {"task": "inventory.expire_reservations", "schedule": 30.0, "options": {"expires": 25}},
    },
)

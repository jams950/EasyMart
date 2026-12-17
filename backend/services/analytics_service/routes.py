import asyncio
import json
from datetime import date, datetime, timedelta, timezone

import redis.asyncio as aioredis
from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session

from shared.config import settings
from shared.db import get_db
from shared.http import ServiceUnavailable, call_service
from shared.security import Principal, decode_token, get_principal, require_plan, require_roles

from .aggregation import aggregate
from .models import Notification, SalesFact

router = APIRouter(tags=["analytics"])


# ---------------------------------------------------------------- notifications
def notif_filter(principal: Principal):
    cond = Notification.user_id == principal.user_id
    if principal.role == "admin":
        # Platform-wide alerts are addressed to the admin team, not one admin account.
        cond = or_(cond, Notification.kind.like("admin_%") & Notification.user_id.is_(None) &
                   Notification.business_id.is_(None))
    if principal.role == "owner" and principal.business_id:
        cond = or_(cond, Notification.business_id == principal.business_id)
    elif principal.role == "employee" and principal.business_id:
        cond = or_(cond, (Notification.business_id == principal.business_id) &
                   (Notification.store_id.in_(principal.store_ids or [-1]) | Notification.store_id.is_(None)) &
                   (Notification.kind != "business"))
    return cond


@router.get("/notifications")
def notifications(unread_only: bool = False, limit: int = Query(50, le=200), principal: Principal = Depends(get_principal),
                  db: Session = Depends(get_db)):
    stmt = select(Notification).where(notif_filter(principal))
    if unread_only:
        stmt = stmt.where(Notification.is_read.is_(False))
    rows = db.scalars(stmt.order_by(Notification.id.desc()).limit(limit)).all()
    unread = db.scalar(select(func.count()).select_from(Notification).where(notif_filter(principal),
                                                                            Notification.is_read.is_(False)))
    return {"unread": unread, "items": [{"id": n.id, "kind": n.kind, "title": n.title, "body": n.body, "link": n.link,
                                         "is_read": n.is_read, "created_at": n.created_at} for n in rows]}


@router.post("/notifications/{notification_id}/read", status_code=204)
def mark_read(notification_id: int, principal: Principal = Depends(get_principal), db: Session = Depends(get_db)):
    db.execute(update(Notification).where(Notification.id == notification_id, notif_filter(principal)).values(is_read=True))
    db.commit()


@router.post("/notifications/read-all", status_code=204)
def mark_all_read(principal: Principal = Depends(get_principal), db: Session = Depends(get_db)):
    db.execute(update(Notification).where(notif_filter(principal), Notification.is_read.is_(False)).values(is_read=True))
    db.commit()


@router.websocket("/ws")
async def ws(websocket: WebSocket):
    """Live notifications, order updates and price changes.

    Authenticated clients (httpOnly cookie, or ?token= for API clients) receive their
    own and their business's notifications. Every client, logged in or not, receives
    public price changes. Messages are fanned out through Redis pub/sub, so any
    service instance or worker can publish and every connected client receives it."""
    from .consumers import PRICE_CHANNEL

    token = websocket.cookies.get(settings.cookie_name) or websocket.query_params.get("token")
    principal = None
    if token:
        try:
            principal = decode_token(token)
        except Exception:
            await websocket.close(code=4401)
            return
    await websocket.accept()
    r = aioredis.from_url(settings.redis_url)
    pubsub = r.pubsub()
    channels = [PRICE_CHANNEL]
    if principal:
        channels.append(f"notify:user:{principal.user_id}")
        if principal.is_staff and principal.business_id:
            channels.append(f"notify:business:{principal.business_id}")
    await pubsub.subscribe(*channels)
    await websocket.send_json({"type": "hello", "channels": len(channels), "authenticated": principal is not None})
    try:
        while True:
            msg = await pubsub.get_message(ignore_subscribe_messages=True, timeout=1.0)
            if msg and msg.get("type") == "message":
                await websocket.send_text(msg["data"].decode())
            try:  # detect client disconnect / respond to pings without blocking
                incoming = await asyncio.wait_for(websocket.receive_text(), timeout=0.01)
                if incoming == "ping":
                    await websocket.send_json({"type": "pong"})
            except asyncio.TimeoutError:
                pass
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        await pubsub.unsubscribe()
        await r.aclose()


# ---------------------------------------------------------------- business analytics
def _rows(db: Session, *conds) -> list[tuple]:
    facts = db.execute(select(SalesFact.created_at, SalesFact.status, SalesFact.total, SalesFact.item_count,
                              SalesFact.items, SalesFact.store_name, SalesFact.fulfillment_type).where(*conds)).all()
    return [(c.date().isoformat(), s, float(t), n, items, st, f) for c, s, t, n, items, st, f in facts]


def _series(agg: dict, start: date, days: int) -> list[dict]:
    out = []
    for i in range(days):
        d = (start + timedelta(days=i)).isoformat()
        out.append({"date": d, "revenue": round(agg["revenue_by_day"].get(d, 0), 2), "orders": agg["orders_by_day"].get(d, 0)})
    return out


def _summary(agg: dict) -> dict:
    return {"revenue": round(agg["revenue"], 2), "orders": agg["orders"], "completed_orders": agg["completed"],
            "units_sold": agg["units"],
            "average_order_value": round(agg["revenue"] / agg["completed"], 2) if agg["completed"] else 0,
            "completion_rate": round(agg["completed"] / agg["orders"], 3) if agg["orders"] else 0}


@router.get("/analytics/business")
def business_analytics(days: int = Query(30, ge=7, le=365), store_id: int | None = None,
                       compute: str | None = Query(None, pattern="^(sequential|parallel)$"),
                       principal: Principal = Depends(require_plan("growth")), db: Session = Depends(get_db)):
    if principal.role not in ("owner", "employee", "admin"):
        raise HTTPException(403, "Business staff only")
    if principal.role == "employee":
        raise HTTPException(403, "Sales analytics are available to business owners")
    start = date.today() - timedelta(days=days - 1)
    since = datetime.combine(start, datetime.min.time(), tzinfo=timezone.utc)
    prev_since = since - timedelta(days=days)
    conds = [SalesFact.business_id == principal.business_id]
    if store_id:
        conds.append(SalesFact.store_id == store_id)
    agg, meta = aggregate(_rows(db, *conds, SalesFact.created_at >= since), force=compute)
    prev, _ = aggregate(_rows(db, *conds, SalesFact.created_at >= prev_since, SalesFact.created_at < since), force="sequential")
    top = sorted(agg["product_units"].items(), key=lambda kv: -kv[1])[:10]
    return {
        "range": {"days": days, "start": start.isoformat()},
        "summary": _summary(agg), "previous": _summary(prev),
        "series": _series(agg, start, days),
        "status_breakdown": [{"status": k, "count": v} for k, v in sorted(agg["status_counts"].items())],
        "top_products": [{"name": n, "units": u, "revenue": round(agg["product_revenue"][n], 2)} for n, u in top],
        "by_store": [{"store": s, "revenue": round(v, 2)} for s, v in sorted(agg["store_revenue"].items(), key=lambda kv: -kv[1])],
        "fulfillment": agg["fulfillment"],
        "computation": meta,
    }


@router.get("/analytics/business/overview")
def business_overview(principal: Principal = Depends(require_roles("owner", "employee")), db: Session = Depends(get_db)):
    """Lightweight KPIs for the dashboard home (available on every plan)."""
    today = datetime.combine(date.today(), datetime.min.time(), tzinfo=timezone.utc)
    conds = [SalesFact.business_id == principal.business_id]
    if principal.role == "employee":
        conds.append(SalesFact.store_id.in_(principal.store_ids or [-1]))
    agg_today, _ = aggregate(_rows(db, *conds, SalesFact.created_at >= today), force="sequential")
    week, _ = aggregate(_rows(db, *conds, SalesFact.created_at >= today - timedelta(days=6)), force="sequential")
    return {"today": _summary(agg_today), "last_7_days": _summary(week),
            "series": _series(week, date.today() - timedelta(days=6), 7)}


# ---------------------------------------------------------------- admin analytics
@router.get("/analytics/admin/overview")
def admin_overview(days: int = Query(30, ge=7, le=365), _: Principal = Depends(require_roles("admin")),
                   db: Session = Depends(get_db)):
    start = date.today() - timedelta(days=days - 1)
    since = datetime.combine(start, datetime.min.time(), tzinfo=timezone.utc)
    agg, meta = aggregate(_rows(db, SalesFact.created_at >= since))
    all_time = db.execute(select(func.count(), func.coalesce(func.sum(SalesFact.total).filter(SalesFact.status == "completed"), 0))
                          .select_from(SalesFact)).one()
    try:  # synchronous REST call to the Identity Service for platform counts
        code, identity = call_service("GET", settings.identity_url, "/api/identity/internal/stats", retries=1)
        identity = identity if code == 200 else None
    except ServiceUnavailable:
        identity = None
    top_stores = sorted(agg["store_revenue"].items(), key=lambda kv: -kv[1])[:8]
    return {
        "identity": identity, "identity_available": identity is not None,
        "orders_all_time": all_time[0], "gmv_all_time": float(all_time[1]),
        "summary": _summary(agg), "series": _series(agg, start, days),
        "status_breakdown": [{"status": k, "count": v} for k, v in sorted(agg["status_counts"].items())],
        "top_stores": [{"store": s, "revenue": round(v, 2)} for s, v in top_stores],
        "computation": meta,
    }

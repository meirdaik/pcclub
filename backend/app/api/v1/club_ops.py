"""Club ops endpoints: Player CRM, Wallet Top-Up, Tariff CRUD, Pause/Resume, Analytics."""

import logging
import uuid
from collections import Counter
from datetime import UTC, date, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import selectinload

from app.api.deps import SessionDep
from app.api.v1.pc_ws import _resolve_pc
from app.core.security import hash_password
from app.domain.loyalty import calculate_cashback_kzt, compute_loyalty_tier
from app.models.club import Club, Pc
from app.models.kiosk import (
    AuditLog,
    CashierShift,
    GamingSession,
    SessionStatus,
    SnackOrder,
    Tariff,
    Transaction,
)
from app.models.user import IdentityStatus, User
from app.services.pc_session import PcSessionManager, get_pc_session_manager

pc_ops_router = APIRouter(prefix="/pc", tags=["pc-operations"])
admin_ops_router = APIRouter(prefix="/admin", tags=["admin-operations"])
logger = logging.getLogger("pcclub.club_ops")


# ------------------------------------------------------------------
# Schemas
# ------------------------------------------------------------------


class ReserveRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=100)
    duration_minutes: int = Field(30, ge=5, le=240)


class CreateUserRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=50)
    phone: str = Field(..., min_length=5, max_length=32)
    password: str = Field("123456", min_length=4, max_length=100)
    first_name: str | None = None
    last_name: str | None = None
    birth_date: date | None = None
    initial_balance_kzt: int = Field(0, ge=0, le=10_000_000)
    payment_method: str = "CASH"


class TopUpRequest(BaseModel):
    amount_kzt: int = Field(..., ge=-500_000, le=5_000_000)
    method: str = Field("CASH", description="CASH, KASPI, CARD, or BONUS")
    note: str | None = None


class BlockUserRequest(BaseModel):
    is_blocked: bool


class TariffCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    zone: str = Field("Standard", min_length=2, max_length=50)
    duration_minutes: int = Field(..., ge=15, le=1440)
    price_kzt: int = Field(..., ge=100, le=500_000)


class TariffUpdateRequest(BaseModel):
    name: str | None = Field(None, min_length=2, max_length=100)
    zone: str | None = Field(None, min_length=2, max_length=50)
    duration_minutes: int | None = Field(None, ge=15, le=1440)
    price_kzt: int | None = Field(None, ge=100, le=500_000)
    is_active: bool | None = None


# ------------------------------------------------------------------
# PC Operations: Pause / Resume / Reservations / Station Orders
# ------------------------------------------------------------------


@pc_ops_router.post("/{pc_id}/pause")
async def pause_pc_session(
    pc_id: str,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Pause an active session on a station, freezing its countdown timer."""
    pc = await _resolve_pc(session, pc_id)
    state = manager.get_pc_state(pc_id)
    rem_sec = max(int(state.get("remaining_seconds", 0)), pc.remaining_seconds if pc else 0)
    if rem_sec <= 0:
        raise HTTPException(
            status_code=400, detail=f"Station {pc_id} has no active session to pause."
        )

    if pc:
        active_sess = (
            await session.scalars(
                select(GamingSession)
                .where(
                    GamingSession.pc_id == pc.id,
                    GamingSession.status == SessionStatus.ACTIVE,
                )
                .order_by(GamingSession.start_time.desc())
                .limit(1)
            )
        ).first()
        if active_sess:
            if active_sess.end_time:
                end_dt = active_sess.end_time
                if end_dt.tzinfo is None:
                    end_dt = end_dt.replace(tzinfo=UTC)
                computed_rem = int((end_dt - datetime.now(UTC)).total_seconds())
                if computed_rem > 0:
                    rem_sec = min(rem_sec, computed_rem) if rem_sec > 0 else computed_rem
            active_sess.status = SessionStatus.PAUSED
            active_sess.remaining_seconds = rem_sec
            active_sess.end_time = None
        pc.remaining_seconds = rem_sec
        await session.commit()

    payload = {"remaining_seconds": rem_sec}
    sent = await manager.send_command(pc_id, "PAUSE", payload)
    if not sent and pc:
        await manager.send_command(str(pc.id), "PAUSE", payload)

    pause_telem = {"status": "PAUSED", "is_paused": True, "remaining_seconds": rem_sec}
    manager.update_telemetry(pc_id, pause_telem)
    if pc:
        manager.update_telemetry(str(pc.id), pause_telem)

    logger.info("PC %s: session PAUSED (%ds frozen)", pc_id, rem_sec)
    return {
        "ok": True,
        "detail": f"Session paused on {pc_id} ({rem_sec // 60}m frozen)",
        "data": {"remaining_seconds": rem_sec, "status": "PAUSED"},
    }


@pc_ops_router.post("/{pc_id}/resume")
async def resume_pc_session(
    pc_id: str,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Resume a paused session on a station and restart its countdown timer."""
    pc = await _resolve_pc(session, pc_id)
    state = manager.get_pc_state(pc_id)
    rem_sec = max(int(state.get("remaining_seconds", 0)), pc.remaining_seconds if pc else 0)
    if rem_sec <= 0:
        raise HTTPException(
            status_code=400, detail=f"Station {pc_id} has no paused session to resume."
        )

    if pc:
        paused_sess = (
            await session.scalars(
                select(GamingSession)
                .where(
                    GamingSession.pc_id == pc.id,
                    GamingSession.status.in_([SessionStatus.PAUSED, SessionStatus.ACTIVE]),
                )
                .order_by(GamingSession.start_time.desc())
                .limit(1)
            )
        ).first()
        if paused_sess:
            rem_sec = max(rem_sec, int(paused_sess.remaining_seconds))
            paused_sess.status = SessionStatus.ACTIVE
            paused_sess.remaining_seconds = rem_sec
            paused_sess.end_time = datetime.now(UTC) + timedelta(seconds=rem_sec)
        pc.remaining_seconds = rem_sec
        await session.commit()

    payload = {"remaining_seconds": rem_sec}
    sent = await manager.send_command(pc_id, "RESUME", payload)
    if not sent and pc:
        await manager.send_command(str(pc.id), "RESUME", payload)

    resume_telem = {"status": "BUSY", "is_paused": False, "remaining_seconds": rem_sec}
    manager.update_telemetry(pc_id, resume_telem)
    if pc:
        manager.update_telemetry(str(pc.id), resume_telem)

    logger.info("PC %s: session RESUMED (%ds left)", pc_id, rem_sec)
    return {
        "ok": True,
        "detail": f"Session resumed on {pc_id}",
        "data": {"remaining_seconds": rem_sec, "status": "BUSY"},
    }


@pc_ops_router.post("/{pc_id}/reserve")
async def reserve_pc_station(
    pc_id: str,
    body: ReserveRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Place a quick cashier hold/reservation on a free station."""
    pc = await _resolve_pc(session, pc_id)
    state = manager.get_pc_state(pc_id)
    if state.get("status") == "BUSY" or (pc and pc.session_status == "BUSY"):
        raise HTTPException(status_code=400, detail="Cannot reserve a BUSY station.")

    now_utc = datetime.now(UTC)
    ends_utc = now_utc + timedelta(minutes=body.duration_minutes)
    starts_iso = now_utc.isoformat()
    ends_iso = ends_utc.isoformat()

    manager.set_reservation(pc_id, body.username, starts_iso, ends_iso)
    if pc:
        manager.set_reservation(str(pc.id), body.username, starts_iso, ends_iso)

    ws_payload = {
        "type": "reservation_update",
        "is_reserved": True,
        "reserved_for": body.username,
        "starts_at": starts_iso,
        "ends_at": ends_iso,
    }
    sent = await manager.send_command(pc_id, "RESERVATION_UPDATE", ws_payload)
    if not sent and pc:
        await manager.send_command(str(pc.id), "RESERVATION_UPDATE", ws_payload)

    return {
        "ok": True,
        "detail": f"Station {pc_id} reserved for @{body.username} ({body.duration_minutes}m)",
        "data": {
            "user": body.username,
            "starts_at": starts_iso,
            "ends_at": ends_iso,
        },
    }


@pc_ops_router.delete("/{pc_id}/reserve")
async def cancel_pc_reservation(
    pc_id: str,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Cancel an active cashier hold/reservation on a station."""
    pc = await _resolve_pc(session, pc_id)
    manager.clear_reservation(pc_id)
    if pc:
        manager.clear_reservation(str(pc.id))

    ws_payload = {"type": "reservation_update", "is_reserved": False}
    sent = await manager.send_command(pc_id, "RESERVATION_UPDATE", ws_payload)
    if not sent and pc:
        await manager.send_command(str(pc.id), "RESERVATION_UPDATE", ws_payload)

    return {"ok": True, "detail": f"Reservation cleared for {pc_id}"}


@pc_ops_router.get("/{pc_id}/orders")
async def list_station_orders(
    pc_id: str,
    session: SessionDep,
) -> list[dict[str, Any]]:
    """Return recent snack orders placed from a specific station."""
    digits = "".join(filter(str.isdigit, pc_id))
    candidates = {pc_id}
    if digits:
        num = int(digits)
        candidates.update({f"pc-{num:03d}", f"pc-{num}", f"PC #{num}", f"PC-{num:02d}"})

    orders = (
        await session.scalars(
            select(SnackOrder)
            .where(SnackOrder.pc_id.in_(candidates))
            .order_by(SnackOrder.created_at.desc())
            .limit(20)
        )
    ).all()
    return [
        {
            "id": str(o.id),
            "pc_id": o.pc_id,
            "items": o.items,
            "amount_kzt": o.amount_kzt,
            "description": o.description,
            "status": o.status,
            "created_at": o.created_at.isoformat() if o.created_at else None,
        }
        for o in orders
    ]


# ------------------------------------------------------------------
# Admin CRM: Players, Registration, Wallet Top-Up & Ledger
# ------------------------------------------------------------------


@admin_ops_router.get("/users")
async def list_club_users(
    session: SessionDep,
    q: str | None = Query(None, description="Search by username, phone, or name"),
) -> list[dict[str, Any]]:
    """List club players with wallet balance, session counts, and active station."""
    stmt = select(User).order_by(User.created_at.desc())
    if q and q.strip():
        term = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                User.username.ilike(term),
                User.phone.ilike(term),
                User.first_name.ilike(term),
                User.last_name.ilike(term),
                User.email.ilike(term),
            )
        )
    users = (await session.scalars(stmt.limit(100))).all()

    # Map active seated PCs per user
    active_pcs = (await session.scalars(select(Pc).where(Pc.current_user_id.is_not(None)))).all()
    seated_map = {p.current_user_id: p.label for p in active_pcs}

    # Count total gaming sessions per user
    sess_counts_rows = (
        await session.execute(
            select(GamingSession.user_id, func.count(GamingSession.id)).group_by(
                GamingSession.user_id
            )
        )
    ).all()
    sess_count_map = {uid: int(cnt) for uid, cnt in sess_counts_rows}

    # Lifetime deposit totals for loyalty tier display
    dep_rows = (
        await session.execute(
            select(Transaction.user_id, func.coalesce(func.sum(Transaction.amount_kzt), 0))
            .where(Transaction.type == "DEPOSIT", Transaction.amount_kzt > 0)
            .group_by(Transaction.user_id)
        )
    ).all()
    dep_map = {uid: int(total) for uid, total in dep_rows}

    result_users = []
    for u in users:
        tier_info = compute_loyalty_tier(dep_map.get(u.id, 0))
        result_users.append(
            {
                "id": str(u.id),
                "username": u.username or u.phone,
                "phone": u.phone,
                "email": u.email,
                "first_name": u.first_name,
                "last_name": u.last_name,
                "birth_date": u.birth_date.isoformat() if u.birth_date else None,
                "balance_kzt": u.balance_kzt,
                "loyalty_tier": tier_info.tier,
                "cashback_pct": tier_info.cashback_pct,
                "role": u.role,
                "is_blocked": u.is_blocked,
                "identity_status": u.identity_status,
                "active_pc": seated_map.get(u.id),
                "total_sessions": sess_count_map.get(u.id, 0),
                "created_at": u.created_at.isoformat() if u.created_at else None,
            }
        )
    return result_users


@admin_ops_router.post("/users", status_code=201)
async def create_club_user(
    body: CreateUserRequest,
    session: SessionDep,
) -> dict[str, Any]:
    """Quick walk-in customer registration from the cashier desk."""
    uname = body.username.strip()
    phone = body.phone.strip()

    existing = await session.scalar(
        select(User).where(or_(User.username == uname, User.phone == phone)).limit(1)
    )
    if existing:
        raise HTTPException(
            status_code=409,
            detail="A player with this username or phone number already exists.",
        )

    user = User(
        username=uname,
        phone=phone,
        password_hash=hash_password(body.password),
        first_name=body.first_name.strip() if body.first_name else None,
        last_name=body.last_name.strip() if body.last_name else None,
        birth_date=body.birth_date,
        balance_kzt=body.initial_balance_kzt,
        role="player",
        identity_status=IdentityStatus.UNVERIFIED,
    )
    session.add(user)
    await session.flush()

    if body.initial_balance_kzt > 0:
        session.add(
            Transaction(
                user_id=user.id,
                amount_kzt=body.initial_balance_kzt,
                type="DEPOSIT",
                description=f"Initial registration deposit ({body.payment_method})",
                status="SUCCEEDED",
            )
        )

    await session.commit()
    logger.info("New walk-in player registered: %s (initial balance: %d₸)", uname, user.balance_kzt)
    return {
        "ok": True,
        "user": {
            "id": str(user.id),
            "username": user.username,
            "phone": user.phone,
            "first_name": user.first_name,
            "last_name": user.last_name,
            "balance_kzt": user.balance_kzt,
            "role": user.role,
            "is_blocked": user.is_blocked,
        },
    }


@admin_ops_router.post("/users/{user_id}/topup")
async def topup_user_balance(
    user_id: str,
    body: TopUpRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Deposit or adjust a player's club wallet balance and push live WS update if seated."""
    try:
        u_uuid = uuid.UUID(user_id)
        user = await session.get(User, u_uuid)
    except Exception:
        user = await session.scalar(
            select(User).where(or_(User.username == user_id, User.phone == user_id)).limit(1)
        )
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if body.amount_kzt == 0:
        raise HTTPException(status_code=400, detail="Top-up amount must be non-zero")

    # Calculate automatic loyalty tier cashback for real deposits (CASH / KASPI / CARD)
    lifetime_deposits = (
        await session.scalar(
            select(func.coalesce(func.sum(Transaction.amount_kzt), 0)).where(
                Transaction.user_id == user.id,
                Transaction.type == "DEPOSIT",
                Transaction.amount_kzt > 0,
            )
        )
    ) or 0
    tier_info = compute_loyalty_tier(int(lifetime_deposits))
    cashback_kzt = (
        calculate_cashback_kzt(body.amount_kzt, int(lifetime_deposits))
        if body.amount_kzt > 0 and body.method.upper() in ("CASH", "KASPI", "CARD")
        else 0
    )

    total_added = body.amount_kzt + cashback_kzt
    new_balance = user.balance_kzt + total_added
    if new_balance < 0:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Cannot deduct {abs(body.amount_kzt)} ₸; "
                f"current balance is {user.balance_kzt} ₸."
            ),
        )

    user.balance_kzt = new_balance
    desc = f"Cashier {body.method} {'Top-Up' if body.amount_kzt > 0 else 'Adjustment'}"
    if body.note:
        desc = f"{desc}: {body.note}"

    tx = Transaction(
        user_id=user.id,
        amount_kzt=body.amount_kzt,
        type="DEPOSIT" if body.amount_kzt > 0 else "ADJUSTMENT",
        description=desc,
        status="SUCCEEDED",
    )
    session.add(tx)
    if cashback_kzt > 0:
        session.add(
            Transaction(
                user_id=user.id,
                amount_kzt=cashback_kzt,
                type="CASHBACK",
                description=f"{tier_info.tier} Loyalty Cashback (+{tier_info.cashback_pct}%)",
                status="SUCCEEDED",
            )
        )
    session.add(
        AuditLog(
            actor="Cashier",
            action="WALLET_TOPUP",
            target=user.username or user.phone,
            details=f"{body.amount_kzt:+d}₸ ({body.method})"
            + (f" + {cashback_kzt}₸ cashback" if cashback_kzt > 0 else ""),
        )
    )
    await session.commit()

    # Push live balance notification to any PC where this player is currently seated
    seated_pcs = (await session.scalars(select(Pc).where(Pc.current_user_id == user.id))).all()
    for spc in seated_pcs:
        canonical = f"pc-{int(''.join(filter(str.isdigit, spc.label)) or 1):03d}"
        ws_data = {
            "balance": user.balance_kzt,
            "added_kzt": total_added,
            "method": body.method,
        }
        sent = await manager.send_command(canonical, "BALANCE_UPDATE", ws_data)
        if not sent:
            await manager.send_command(str(spc.id), "BALANCE_UPDATE", ws_data)

    logger.info(
        "Wallet top-up for %s: %+d₸ (+%d₸ cashback, %s) -> new balance: %d₸",
        user.username,
        body.amount_kzt,
        cashback_kzt,
        body.method,
        user.balance_kzt,
    )
    return {
        "ok": True,
        "detail": (
            f"Updated {user.username}'s balance to {user.balance_kzt:,} ₸"
            + (f" (includes +{cashback_kzt:,} ₸ {tier_info.tier} cashback)" if cashback_kzt > 0 else "")
        ),
        "data": {
            "user_id": str(user.id),
            "username": user.username,
            "balance_kzt": user.balance_kzt,
            "added_kzt": total_added,
            "cashback_kzt": cashback_kzt,
            "transaction_id": str(tx.id),
        },
    }


@admin_ops_router.get("/users/{user_id}/transactions")
async def list_user_transactions(
    user_id: str,
    session: SessionDep,
) -> list[dict[str, Any]]:
    """Return recent balance/session/snack transactions for a player."""
    try:
        u_uuid = uuid.UUID(user_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid user ID") from exc

    txs = (
        await session.scalars(
            select(Transaction)
            .where(Transaction.user_id == u_uuid)
            .order_by(Transaction.created_at.desc())
            .limit(50)
        )
    ).all()
    return [
        {
            "id": str(t.id),
            "amount_kzt": t.amount_kzt,
            "type": t.type,
            "description": t.description,
            "status": t.status,
            "created_at": t.created_at.isoformat() if t.created_at else None,
        }
        for t in txs
    ]


@admin_ops_router.post("/users/{user_id}/block")
async def set_user_blocked(
    user_id: str,
    body: BlockUserRequest,
    session: SessionDep,
) -> dict[str, Any]:
    """Block or unblock a club customer account."""
    try:
        user = await session.get(User, uuid.UUID(user_id))
    except Exception:
        user = None
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.role == "admin":
        raise HTTPException(status_code=400, detail="Cannot block an admin account")
    user.is_blocked = body.is_blocked
    await session.commit()
    return {
        "ok": True,
        "detail": f"User {user.username} {'blocked' if body.is_blocked else 'unblocked'}",
        "data": {"is_blocked": user.is_blocked},
    }


# ------------------------------------------------------------------
# Admin Tariff & Package CRUD
# ------------------------------------------------------------------


@admin_ops_router.post("/tariffs", status_code=201)
async def create_admin_tariff(
    body: TariffCreateRequest,
    session: SessionDep,
) -> dict[str, Any]:
    """Create a new club tariff / package."""
    club = await session.scalar(select(Club).limit(1))
    tariff = Tariff(
        club_id=club.id if club else None,
        name=body.name.strip(),
        zone=body.zone.strip(),
        duration_minutes=body.duration_minutes,
        price_kzt=body.price_kzt,
        is_active=True,
    )
    session.add(tariff)
    await session.commit()
    return {
        "id": str(tariff.id),
        "name": tariff.name,
        "zone": tariff.zone,
        "zone_name": tariff.zone,
        "duration_minutes": tariff.duration_minutes,
        "price_kzt": tariff.price_kzt,
        "is_package": tariff.duration_minutes >= 180
        or "pack" in tariff.name.lower()
        or "night" in tariff.name.lower(),
        "is_active": tariff.is_active,
    }


@admin_ops_router.put("/tariffs/{tariff_id}")
async def update_admin_tariff(
    tariff_id: str,
    body: TariffUpdateRequest,
    session: SessionDep,
) -> dict[str, Any]:
    """Update an existing club tariff / package."""
    try:
        tariff = await session.get(Tariff, uuid.UUID(tariff_id))
    except Exception:
        tariff = None
    if not tariff:
        raise HTTPException(status_code=404, detail="Tariff not found")

    if body.name is not None:
        tariff.name = body.name.strip()
    if body.zone is not None:
        tariff.zone = body.zone.strip()
    if body.duration_minutes is not None:
        tariff.duration_minutes = body.duration_minutes
    if body.price_kzt is not None:
        tariff.price_kzt = body.price_kzt
    if body.is_active is not None:
        tariff.is_active = body.is_active

    await session.commit()
    return {
        "id": str(tariff.id),
        "name": tariff.name,
        "zone": tariff.zone,
        "zone_name": tariff.zone,
        "duration_minutes": tariff.duration_minutes,
        "price_kzt": tariff.price_kzt,
        "is_package": tariff.duration_minutes >= 180
        or "pack" in tariff.name.lower()
        or "night" in tariff.name.lower(),
        "is_active": tariff.is_active,
    }


@admin_ops_router.delete("/tariffs/{tariff_id}")
async def delete_admin_tariff(
    tariff_id: str,
    session: SessionDep,
) -> dict[str, Any]:
    """Deactivate a club tariff."""
    try:
        tariff = await session.get(Tariff, uuid.UUID(tariff_id))
    except Exception:
        tariff = None
    if not tariff:
        raise HTTPException(status_code=404, detail="Tariff not found")
    tariff.is_active = False
    await session.commit()
    return {"ok": True, "detail": f"Tariff '{tariff.name}' deactivated"}


# ------------------------------------------------------------------
# Shift History & Live Club Business Analytics
# ------------------------------------------------------------------


@admin_ops_router.get("/shifts")
async def list_cashier_shifts(
    session: SessionDep,
) -> list[dict[str, Any]]:
    """Return cashier shifts history (active shift + archived Z-Reports)."""
    shifts = (
        await session.scalars(
            select(CashierShift).order_by(CashierShift.opened_at.desc()).limit(30)
        )
    ).all()
    return [
        {
            "id": str(s.id),
            "cashier_name": s.cashier_name,
            "opened_at": s.opened_at.isoformat() if s.opened_at else None,
            "closed_at": s.closed_at.isoformat() if s.closed_at else None,
            "is_active": s.is_active,
            "total_sessions": s.total_sessions,
            "session_revenue_kzt": s.session_revenue_kzt,
            "total_orders": s.total_orders,
            "order_revenue_kzt": s.order_revenue_kzt,
            "total_revenue_kzt": s.total_revenue_kzt,
            "notes": s.notes,
        }
        for s in shifts
    ]


@admin_ops_router.get("/analytics")
async def get_club_analytics(
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Live business analytics: revenue breakdown, occupancy, top snacks, recent ledger."""
    shifts = (
        await session.scalars(
            select(CashierShift).order_by(CashierShift.opened_at.desc()).limit(50)
        )
    ).all()
    active_shift = next((s for s in shifts if s.is_active), None)
    all_session_rev = sum(s.session_revenue_kzt for s in shifts)
    all_order_rev = sum(s.order_revenue_kzt for s in shifts)
    all_total_rev = sum(s.total_revenue_kzt for s in shifts)
    all_sessions_count = sum(s.total_sessions for s in shifts)

    deposits_sum = (
        await session.scalar(
            select(func.coalesce(func.sum(Transaction.amount_kzt), 0)).where(
                Transaction.type == "DEPOSIT", Transaction.amount_kzt > 0
            )
        )
    ) or 0

    total_users = (await session.scalar(select(func.count(User.id)))) or 0
    pending_orders = (
        await session.scalar(
            select(func.count(SnackOrder.id)).where(SnackOrder.status == "PENDING")
        )
    ) or 0
    delivered_orders = (
        await session.scalar(
            select(func.count(SnackOrder.id)).where(SnackOrder.status == "DELIVERED")
        )
    ) or 0

    # Station occupancy & zone breakdown
    db_pcs = (await session.scalars(select(Pc).options(selectinload(Pc.zone)))).all()
    live_states = manager.get_all_states()
    counts = {"BUSY": 0, "PAUSED": 0, "FREE": 0, "RESERVED": 0, "ALERT": 0, "OFFLINE": 0}
    zone_stats: dict[str, dict[str, int]] = {}
    game_counter: Counter[str] = Counter()

    for p in db_pcs:
        canonical = f"pc-{int(''.join(filter(str.isdigit, p.label)) or 1):03d}"
        telem = live_states.get(canonical) or live_states.get(str(p.id)) or {}
        is_online = manager.is_online(canonical) or manager.is_online(str(p.id))
        rem = telem.get("remaining_seconds", p.remaining_seconds)
        is_paused = bool(telem.get("is_paused", False)) or telem.get("status") == "PAUSED"
        alert = telem.get("alert")
        res = manager.get_reservation(canonical) or manager.get_reservation(str(p.id))

        if alert:
            st = "ALERT"
        elif is_paused and rem > 0:
            st = "PAUSED"
        elif rem > 0:
            st = "BUSY"
        elif res:
            st = "RESERVED"
        elif is_online:
            st = "FREE"
        else:
            st = "OFFLINE"

        counts[st] += 1
        zone_name = (
            "VIP"
            if (p.zone and "vip" in p.zone.name.lower()) or "vip" in p.label.lower()
            else "Standard"
        )
        z = zone_stats.setdefault(zone_name, {"total": 0, "busy": 0, "free": 0, "offline": 0})
        z["total"] += 1
        if st in ("BUSY", "PAUSED") or (st == "ALERT" and rem > 0):
            z["busy"] += 1
        elif st == "FREE":
            z["free"] += 1
        elif st == "OFFLINE":
            z["offline"] += 1

        game = telem.get("active_game") or p.current_game
        if game:
            game_counter[str(game)] += 1

    total_pcs = len(db_pcs)
    active_sessions = counts["BUSY"] + counts["PAUSED"]
    occupancy_pct = round((active_sessions / total_pcs) * 100) if total_pcs > 0 else 0

    # Top snacks from recent orders
    recent_orders = (
        await session.scalars(select(SnackOrder).order_by(SnackOrder.created_at.desc()).limit(100))
    ).all()
    snack_qty: Counter[str] = Counter()
    snack_rev: Counter[str] = Counter()
    for order in recent_orders:
        if order.status == "CANCELLED":
            continue
        if isinstance(order.items, list):
            for it in order.items:
                if isinstance(it, dict) and it.get("name"):
                    qty = int(it.get("quantity", 1))
                    price = int(it.get("price_kzt", 0))
                    snack_qty[it["name"]] += qty
                    snack_rev[it["name"]] += qty * price

    top_snacks = [
        {"name": name, "quantity": qty, "revenue_kzt": snack_rev[name]}
        for name, qty in snack_qty.most_common(6)
    ]

    # Recent transactions with usernames
    recent_txs = (
        await session.scalars(select(Transaction).order_by(Transaction.created_at.desc()).limit(20))
    ).all()
    tx_user_ids = {t.user_id for t in recent_txs}
    tx_users_map: dict[uuid.UUID, str] = {}
    if tx_user_ids:
        u_rows = (await session.scalars(select(User).where(User.id.in_(tx_user_ids)))).all()
        tx_users_map = {u.id: (u.username or u.phone) for u in u_rows}

    # Top players by balance
    top_users = (
        await session.scalars(
            select(User).where(User.role != "admin").order_by(User.balance_kzt.desc()).limit(5)
        )
    ).all()

    return {
        "active_shift": {
            "id": str(active_shift.id),
            "cashier_name": active_shift.cashier_name,
            "opened_at": active_shift.opened_at.isoformat() if active_shift.opened_at else None,
            "total_sessions": active_shift.total_sessions,
            "session_revenue_kzt": active_shift.session_revenue_kzt,
            "total_orders": active_shift.total_orders,
            "order_revenue_kzt": active_shift.order_revenue_kzt,
            "total_revenue_kzt": active_shift.total_revenue_kzt,
        }
        if active_shift
        else None,
        "totals": {
            "all_time_revenue_kzt": all_total_rev,
            "session_revenue_kzt": all_session_rev,
            "order_revenue_kzt": all_order_rev,
            "deposits_total_kzt": int(deposits_sum),
            "total_sessions": all_sessions_count,
            "total_users": int(total_users),
            "pending_orders": int(pending_orders),
            "delivered_orders": int(delivered_orders),
        },
        "occupancy": {
            "total_pcs": total_pcs,
            "active_sessions": active_sessions,
            "occupancy_pct": occupancy_pct,
            "counts": counts,
            "zones": zone_stats,
        },
        "top_games": [{"name": g, "active_players": c} for g, c in game_counter.most_common(6)],
        "top_snacks": top_snacks,
        "top_players": [
            {
                "id": str(u.id),
                "username": u.username or u.phone,
                "balance_kzt": u.balance_kzt,
            }
            for u in top_users
        ],
        "recent_transactions": [
            {
                "id": str(t.id),
                "username": tx_users_map.get(t.user_id, "Guest"),
                "amount_kzt": t.amount_kzt,
                "type": t.type,
                "description": t.description,
                "created_at": t.created_at.isoformat() if t.created_at else None,
            }
            for t in recent_txs
        ],
    }

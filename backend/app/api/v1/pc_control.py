"""HTTP endpoints to control PC stations, telemetry, live admin map, and kiosk sessions."""

import logging
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import selectinload

from app.api.deps import SessionDep, SettingsDep
from app.api.v1.pc_ws import _resolve_pc
from app.core.security import verify_password
from app.domain.age_rule import can_play_at
from app.models.booking import Booking
from app.models.club import DEFAULT_TIMEZONE, Club, Pc
from app.models.kiosk import (
    AuditLog,
    BarProduct,
    CashierShift,
    GamingSession,
    SessionStatus,
    SnackOrder,
    Tariff,
    Transaction,
)
from app.models.user import User
from app.services.pc_session import PcSessionManager, get_pc_session_manager

router = APIRouter(prefix="/pc", tags=["pc-control"])
admin_router = APIRouter(prefix="/admin", tags=["admin-kiosk"])
logger = logging.getLogger("pcclub.pc_control")


# ------------------------------------------------------------------
# Request / response schemas
# ------------------------------------------------------------------


class UnlockRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=200)
    password: str | None = None
    remaining_seconds: int = Field(3600, gt=0)
    tariff_id: str | None = None
    charge_balance: bool = False
    payment_method: str = "CASH"


class QrUnlockRequest(BaseModel):
    pc_id: str = Field(..., min_length=1)
    qr_token: str = Field(..., min_length=1)
    username: str | None = None
    duration_minutes: int = Field(60, gt=0)
    tariff_id: str | None = None


class ExtendRequest(BaseModel):
    additional_seconds: int = Field(1800, gt=0)  # Default +30 min
    charge_balance: bool = False
    cost_kzt: int | None = None


class OrderItem(BaseModel):
    name: str
    quantity: int = 1
    price_kzt: int


class OrderRequest(BaseModel):
    items: list[OrderItem]
    total_kzt: int
    note: str | None = None
    username: str | None = None
    pay_from_balance: bool = False


class CallAdminRequest(BaseModel):
    reason: str = "Assistance"
    message: str | None = None


class PowerPlanRequest(BaseModel):
    plan: str = Field(..., description="high_performance, balanced, or power_saver")


class KillProcessRequest(BaseModel):
    pid: int | None = None
    name: str | None = None


class LaunchAppRequest(BaseModel):
    path: str


class MaintenanceRequest(BaseModel):
    enabled: bool = True


class BroadcastRequest(BaseModel):
    message: str
    title: str = "Admin Notification"


class WakeOnLanRequest(BaseModel):
    mac_address: str


class ChatSendRequest(BaseModel):
    message: str
    sender: str = "Admin"


class OrderStatusUpdateRequest(BaseModel):
    status: str = "DELIVERED"


class ShiftCloseRequest(BaseModel):
    cashier_name: str | None = None
    notes: str | None = None


class CommandResult(BaseModel):
    ok: bool
    detail: str
    data: dict[str, Any] | None = None


# ------------------------------------------------------------------
# PC Control Endpoints
# ------------------------------------------------------------------


@router.post("/{pc_id}/unlock")
async def unlock_pc(
    pc_id: str,
    body: UnlockRequest,
    session: SessionDep,
    settings: SettingsDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Send UNLOCK to a connected PC kiosk client with user authentication."""
    # 1. Resolve PC in database if possible
    pc = await _resolve_pc(session, pc_id)

    # 2. Check user credentials if password provided
    user: User | None = None
    stmt = select(User).where(or_(User.username == body.username, User.phone == body.username))
    user = (await session.scalars(stmt)).first()

    is_admin_user = False
    if user is not None:
        if user.is_blocked:
            raise HTTPException(
                status_code=403,
                detail="Account is blocked. Please contact the club administrator.",
            )
        if body.password and user.password_hash:  # noqa: SIM102
            if not verify_password(user.password_hash, body.password):
                raise HTTPException(status_code=401, detail="Invalid username or password")
        is_admin_user = user.role == "admin"
        # Kazakhstan 22:00-06:00 Minor Curfew compliance check
        if not is_admin_user and user.birth_date is not None:
            club = await session.scalar(select(Club).limit(1))
            club_tz = ZoneInfo(club.timezone if club else DEFAULT_TIMEZONE)
            if not can_play_at(
                user.birth_date,
                datetime.now(UTC),
                club_tz,
                adult_age=settings.adult_age,
                night_start=settings.night_start,
                night_end=settings.night_end,
            ):
                raise HTTPException(
                    status_code=403,
                    detail="KZ 22:00 Curfew: Minors under 18 cannot play between 22:00 and 06:00.",
                )
    elif body.password and settings.environment != "dev":
        raise HTTPException(status_code=401, detail="User account not found")

    # Check if station is reserved for another user
    res = manager.get_reservation(pc_id) or (manager.get_reservation(str(pc.id)) if pc else None)
    if res and not is_admin_user:
        res_user = res.get("user", "")
        if res_user and body.username.lower() != res_user.lower():
            raise HTTPException(
                status_code=403,
                detail=f"Station is reserved for @{res_user}. Only @{res_user} or an Admin can unlock.",
            )
        manager.clear_reservation(pc_id)
        if pc:
            manager.clear_reservation(str(pc.id))

    # 3. Create or update GamingSession record if user and pc exist
    session_revenue = 0
    if body.tariff_id:
        try:
            tariff = await session.get(Tariff, uuid.UUID(body.tariff_id))
            if tariff:
                session_revenue = tariff.price_kzt
        except Exception:
            pass
    if session_revenue == 0 and not is_admin_user:
        is_vip_pc = pc is not None and (
            "vip" in str(pc.label).lower()
            or (
                int("".join(filter(str.isdigit, str(pc.label))) or 1) > 8
            )
        )
        hourly_rate = 1500 if is_vip_pc else 1000
        session_revenue = max(500, int((body.remaining_seconds / 3600) * hourly_rate))

    if body.charge_balance and user is not None and not is_admin_user:
        if user.balance_kzt < session_revenue:
            raise HTTPException(
                status_code=402,
                detail=f"Insufficient balance. Session costs {session_revenue} ₸, your balance is {user.balance_kzt} ₸.",
            )
        user.balance_kzt -= session_revenue

    if user and pc:
        # Close any stale active/paused sessions on this station first
        stale_sessions = (
            await session.scalars(
                select(GamingSession).where(
                    GamingSession.pc_id == pc.id,
                    GamingSession.status.in_([SessionStatus.ACTIVE, SessionStatus.PAUSED]),
                )
            )
        ).all()
        now_utc = datetime.now(UTC)
        for stale in stale_sessions:
            stale.status = SessionStatus.COMPLETED
            stale.remaining_seconds = 0
            stale.end_time = now_utc

        end_time = now_utc + timedelta(seconds=body.remaining_seconds)
        parsed_tariff_id: uuid.UUID | None = None
        if body.tariff_id:
            try:
                parsed_tariff_id = uuid.UUID(body.tariff_id)
            except Exception:
                parsed_tariff_id = None

        gaming_session = GamingSession(
            user_id=user.id,
            pc_id=pc.id,
            tariff_id=parsed_tariff_id,
            start_time=now_utc,
            end_time=end_time,
            remaining_seconds=body.remaining_seconds,
            status=SessionStatus.ACTIVE,
        )
        session.add(gaming_session)
        pc.session_status = "BUSY"
        pc.current_user_id = user.id
        pc.remaining_seconds = body.remaining_seconds

        if session_revenue > 0 and not is_admin_user:
            tx = Transaction(
                user_id=user.id,
                pc_id=pc.id,
                amount_kzt=-session_revenue if body.charge_balance else session_revenue,
                type="SESSION",
                description=(
                    f"Session on {pc.label} ({body.remaining_seconds // 60}m, "
                    f"{'Balance' if body.charge_balance else body.payment_method})"
                ),
                status="SUCCEEDED",
            )
            session.add(tx)

            shift = await session.scalar(select(CashierShift).where(CashierShift.is_active == True).limit(1))  # noqa: E712
            if not shift:
                shift = CashierShift(cashier_name="Admin Cashier", is_active=True)
                session.add(shift)
                await session.flush()
            shift.total_sessions += 1
            shift.session_revenue_kzt += session_revenue
            shift.total_revenue_kzt = shift.session_revenue_kzt + shift.order_revenue_kzt
        await session.commit()

    # 4. Push UNLOCK via WebSocket
    user_balance = user.balance_kzt if user else 5000
    payload = {
        "username": body.username,
        "remaining_seconds": body.remaining_seconds,
        "is_admin": is_admin_user,
        "balance": user_balance,
    }

    sent = await manager.send_command(pc_id, "UNLOCK", payload)
    if not sent and pc is not None:
        sent = await manager.send_command(str(pc.id), "UNLOCK", payload)

    # Immediately reflect BUSY state in memory registry for zero-delay admin UI updates
    manager.update_telemetry(
        pc_id,
        {
            "status": "BUSY",
            "current_user": body.username,
            "remaining_seconds": body.remaining_seconds,
            "is_paused": False,
        },
    )
    if pc is not None:
        manager.update_telemetry(
            str(pc.id),
            {
                "status": "BUSY",
                "current_user": body.username,
                "remaining_seconds": body.remaining_seconds,
                "is_paused": False,
            },
        )

    logger.info(
        "PC %s: UNLOCK requested for %s (remaining: %ds, cost: %d₸, sent: %s)",
        pc_id,
        body.username,
        body.remaining_seconds,
        session_revenue,
        sent,
    )
    return CommandResult(
        ok=True,
        detail=f"UNLOCK command sent to {pc_id}",
        data={
            "username": body.username,
            "remaining_seconds": body.remaining_seconds,
            "is_admin": is_admin_user,
            "balance": user_balance,
            "balance_kzt": user_balance,
            "cost_kzt": session_revenue,
        },
    )


@router.post("/{pc_id}/lock")
async def lock_pc(
    pc_id: str,
    session: SessionDep,
    settings: SettingsDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Send LOCK to a connected PC kiosk client and close active DB sessions."""
    pc = await _resolve_pc(session, pc_id)
    if pc:
        now_utc = datetime.now(UTC)
        active_sessions = (
            await session.scalars(
                select(GamingSession).where(
                    GamingSession.pc_id == pc.id,
                    GamingSession.status.in_([SessionStatus.ACTIVE, SessionStatus.PAUSED]),
                )
            )
        ).all()
        for active_sess in active_sessions:
            active_sess.status = SessionStatus.COMPLETED
            active_sess.remaining_seconds = 0
            active_sess.end_time = now_utc

        pc.session_status = "FREE"
        pc.current_user_id = None
        pc.remaining_seconds = 0
        pc.current_game = None
        await session.commit()

    sent = await manager.send_command(pc_id, "LOCK")
    if not sent and pc is not None:
        sent = await manager.send_command(str(pc.id), "LOCK")

    # Immediately reflect FREE state in memory registry for zero-delay admin UI updates
    free_state = {
        "status": "FREE",
        "current_user": None,
        "remaining_seconds": 0,
        "active_game": None,
        "alert": None,
        "is_paused": False,
    }
    manager.update_telemetry(pc_id, free_state)
    if pc is not None:
        manager.update_telemetry(str(pc.id), free_state)

    logger.info("PC %s: LOCK command sent (active sessions closed)", pc_id)
    return CommandResult(ok=True, detail=f"LOCK sent to {pc_id}")


@router.post("/qr-unlock")
async def qr_unlock_pc(
    body: QrUnlockRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Validate dynamic anti-replay QR token, deduct player balance, and unlock PC."""
    pc_key = str(body.pc_id)
    pc = await _resolve_pc(session, pc_key)

    # 1. Validate and consume rotating anti-replay token
    token_valid = manager.validate_and_consume_qr_token(pc_key, body.qr_token)
    if not token_valid and pc:
        token_valid = manager.validate_and_consume_qr_token(str(pc.id), body.qr_token)

    if not token_valid:
        raise HTTPException(
            status_code=400,
            detail="Invalid or expired anti-replay QR token. Please scan the current code on screen.",
        )

    # 2. Check current status (prevent double unlock)
    current_state = manager.get_pc_state(pc_key)
    if current_state.get("status") == "BUSY":
        raise HTTPException(status_code=400, detail=f"Station {pc_key} is already occupied.")

    # 3. Resolve player account
    uname = body.username or "player1"
    user_stmt = select(User).where(or_(User.username == uname, User.phone == uname))
    user = (await session.scalars(user_stmt)).first()
    if not user:
        raise HTTPException(status_code=404, detail=f"User account '{uname}' not found.")
    if user.is_blocked:
        raise HTTPException(
            status_code=403,
            detail="Account is blocked. Please contact the club administrator.",
        )

    # Check reservation
    res = manager.get_reservation(pc_key) or (manager.get_reservation(str(pc.id)) if pc else None)
    if res:
        res_user = res.get("user", "")
        if res_user and user.username.lower() != res_user.lower() and user.role != "admin":
            raise HTTPException(
                status_code=403,
                detail=f"Station is reserved for @{res_user}. Only @{res_user} or Admin can unlock.",
            )
        manager.clear_reservation(pc_key)
        if pc:
            manager.clear_reservation(str(pc.id))

    # 4. Calculate cost & deduct from player balance
    duration_sec = body.duration_minutes * 60
    cost_kzt = 0
    if body.tariff_id:
        try:
            tariff = await session.get(Tariff, uuid.UUID(body.tariff_id))
            if tariff:
                cost_kzt = tariff.price_kzt
        except Exception:
            pass
    if cost_kzt == 0:
        cost_kzt = max(500, int((body.duration_minutes / 60) * 1000))

    if user.balance_kzt < cost_kzt and user.role != "admin":
        raise HTTPException(
            status_code=402,
            detail=f"Insufficient balance. Session costs {cost_kzt} ₸, current balance is {user.balance_kzt} ₸.",
        )

    user.balance_kzt -= cost_kzt

    # 5. Record Transaction, Session, Shift revenue
    if pc:
        tx = Transaction(
            user_id=user.id,
            pc_id=pc.id,
            amount_kzt=-cost_kzt,
            type="SESSION",
            description=f"QR Unlock Station {pc.label} ({body.duration_minutes}m)",
            status="SUCCEEDED",
        )
        session.add(tx)

        end_time = datetime.now(UTC) + timedelta(seconds=duration_sec)
        gaming_session = GamingSession(
            user_id=user.id,
            pc_id=pc.id,
            start_time=datetime.now(UTC),
            end_time=end_time,
            remaining_seconds=duration_sec,
            status=SessionStatus.ACTIVE,
        )
        session.add(gaming_session)
        pc.session_status = "BUSY"
        pc.current_user_id = user.id
        pc.remaining_seconds = duration_sec

        shift = await session.scalar(select(CashierShift).where(CashierShift.is_active == True).limit(1))  # noqa: E712
        if not shift:
            shift = CashierShift(cashier_name="Admin Cashier", is_active=True)
            session.add(shift)
            await session.flush()
        shift.total_sessions += 1
        shift.session_revenue_kzt += cost_kzt
        shift.total_revenue_kzt = shift.session_revenue_kzt + shift.order_revenue_kzt
        await session.commit()

    # 6. Send UNLOCK command via WebSocket
    payload = {
        "username": user.username,
        "remaining_seconds": duration_sec,
        "is_admin": user.role == "admin",
        "balance": user.balance_kzt,
    }
    sent = await manager.send_command(pc_key, "UNLOCK", payload)
    if not sent and pc:
        sent = await manager.send_command(str(pc.id), "UNLOCK", payload)

    manager.update_telemetry(
        pc_key,
        {
            "status": "BUSY",
            "current_user": user.username,
            "remaining_seconds": duration_sec,
        },
    )
    if pc:
        manager.update_telemetry(
            str(pc.id),
            {
                "status": "BUSY",
                "current_user": user.username,
                "remaining_seconds": duration_sec,
            },
        )

    logger.info("PC %s: QR UNLOCK succeeded for %s (cost: %d ₸)", pc_key, user.username, cost_kzt)
    return CommandResult(
        ok=True,
        detail=f"Station {pc_key} unlocked via QR scan for {user.username}",
        data={
            "username": user.username,
            "remaining_seconds": duration_sec,
            "balance_kzt": user.balance_kzt,
            "cost_kzt": cost_kzt,
        },
    )


@router.post("/{from_pc_id}/transfer/{to_pc_id}")
async def transfer_pc_session(
    from_pc_id: str,
    to_pc_id: str,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Atomically transfer an active gaming session from one PC to another."""
    from_pc = await _resolve_pc(session, from_pc_id)
    to_pc = await _resolve_pc(session, to_pc_id)

    from_state = manager.get_pc_state(from_pc_id)
    to_state = manager.get_pc_state(to_pc_id)

    is_busy = from_state.get("status") == "BUSY" or (from_pc and from_pc.session_status == "BUSY")
    if not is_busy:
        raise HTTPException(
            status_code=400,
            detail=f"Source station {from_pc_id} does not have an active session to transfer.",
        )

    to_busy = to_state.get("status") == "BUSY" or (to_pc and to_pc.session_status == "BUSY")
    if to_busy:
        raise HTTPException(
            status_code=400,
            detail=f"Target station {to_pc_id} is already BUSY.",
        )

    # Get remaining seconds and user
    rem_sec = from_state.get("remaining_seconds") or (from_pc.remaining_seconds if from_pc else 3600)
    rem_sec = max(60, int(rem_sec))
    username = from_state.get("current_user") or "Player"
    user = None
    if from_pc and from_pc.current_user_id:
        user = await session.get(User, from_pc.current_user_id)
    if not user:
        user = await session.scalar(select(User).where(User.username == username))

    # 1. Update Database records atomically
    if from_pc and to_pc:
        active_sess_stmt = (
            select(GamingSession)
            .where(
                GamingSession.pc_id == from_pc.id,
                GamingSession.status == SessionStatus.ACTIVE,
            )
            .order_by(GamingSession.start_time.desc())
            .limit(1)
        )
        active_sess = (await session.scalars(active_sess_stmt)).first()
        if active_sess:
            active_sess.status = SessionStatus.COMPLETED

        new_sess = GamingSession(
            user_id=user.id if user else (from_pc.current_user_id or uuid.uuid4()),
            pc_id=to_pc.id,
            start_time=datetime.now(UTC),
            end_time=datetime.now(UTC) + timedelta(seconds=rem_sec),
            remaining_seconds=rem_sec,
            status=SessionStatus.ACTIVE,
        )
        session.add(new_sess)

        from_pc.session_status = "FREE"
        from_pc.current_user_id = None
        from_pc.remaining_seconds = 0
        from_pc.current_game = None

        to_pc.session_status = "BUSY"
        to_pc.current_user_id = user.id if user else None
        to_pc.remaining_seconds = rem_sec

        await session.commit()

    # 2. Lock Source Station
    sent_lock = await manager.send_command(from_pc_id, "LOCK")
    if not sent_lock and from_pc:
        await manager.send_command(str(from_pc.id), "LOCK")
    manager.update_telemetry(
        from_pc_id,
        {"status": "FREE", "current_user": None, "remaining_seconds": 0, "active_game": None},
    )
    if from_pc:
        manager.update_telemetry(
            str(from_pc.id),
            {"status": "FREE", "current_user": None, "remaining_seconds": 0, "active_game": None},
        )

    # 3. Unlock Target Station with remaining time
    unlock_payload = {
        "username": username,
        "remaining_seconds": rem_sec,
        "is_admin": (user.role == "admin") if user else False,
        "balance": user.balance_kzt if user else 5000,
        "transferred_from": from_pc_id,
    }
    sent_unlock = await manager.send_command(to_pc_id, "UNLOCK", unlock_payload)
    if not sent_unlock and to_pc:
        await manager.send_command(str(to_pc.id), "UNLOCK", unlock_payload)
    manager.update_telemetry(
        to_pc_id,
        {"status": "BUSY", "current_user": username, "remaining_seconds": rem_sec},
    )
    if to_pc:
        manager.update_telemetry(
            str(to_pc.id),
            {"status": "BUSY", "current_user": username, "remaining_seconds": rem_sec},
        )

    logger.info(
        "Session transfer: %s -> %s for user %s (%d seconds)",
        from_pc_id,
        to_pc_id,
        username,
        rem_sec,
    )
    return CommandResult(
        ok=True,
        detail=f"Session for {username} successfully moved from {from_pc_id} to {to_pc_id}",
        data={
            "from_pc": from_pc_id,
            "to_pc": to_pc_id,
            "username": username,
            "remaining_seconds": rem_sec,
        },
    )


@router.post("/{pc_id}/extend")
async def extend_session(
    pc_id: str,
    body: ExtendRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Add time to an active session on station, update DB session/revenue, and push WS update."""
    pc = await _resolve_pc(session, pc_id)
    state = manager.get_pc_state(pc_id)
    current_rem = max(int(state.get("remaining_seconds", 0)), pc.remaining_seconds if pc else 0)
    new_rem = current_rem + body.additional_seconds

    is_vip_pc = pc is not None and (
        "vip" in str(pc.label).lower()
        or int("".join(filter(str.isdigit, str(pc.label))) or 1) > 8
    )
    hourly_rate = 1500 if is_vip_pc else 1000
    ext_cost = (
        body.cost_kzt
        if body.cost_kzt is not None
        else max(300, int((body.additional_seconds / 3600) * hourly_rate))
    )

    user: User | None = None
    if pc and pc.current_user_id:
        user = await session.get(User, pc.current_user_id)
    if not user and state.get("current_user"):
        user = await session.scalar(select(User).where(User.username == state["current_user"]))

    if body.charge_balance and user is not None and user.role != "admin":
        if user.balance_kzt < ext_cost:
            raise HTTPException(
                status_code=402,
                detail=f"Insufficient balance to extend (+{body.additional_seconds // 60}m costs {ext_cost} ₸, balance is {user.balance_kzt} ₸).",
            )
        user.balance_kzt -= ext_cost

    if pc:
        pc.remaining_seconds = new_rem
        active_sess = (
            await session.scalars(
                select(GamingSession)
                .where(
                    GamingSession.pc_id == pc.id,
                    GamingSession.status.in_([SessionStatus.ACTIVE, SessionStatus.PAUSED]),
                )
                .order_by(GamingSession.start_time.desc())
                .limit(1)
            )
        ).first()
        if active_sess:
            active_sess.remaining_seconds = new_rem
            if active_sess.end_time:
                base_end = active_sess.end_time
                if base_end.tzinfo is None:
                    base_end = base_end.replace(tzinfo=UTC)
                active_sess.end_time = max(base_end, datetime.now(UTC)) + timedelta(
                    seconds=body.additional_seconds
                )
            else:
                active_sess.end_time = datetime.now(UTC) + timedelta(seconds=new_rem)

        if user and ext_cost > 0:
            tx = Transaction(
                user_id=user.id,
                pc_id=pc.id,
                amount_kzt=-ext_cost if body.charge_balance else ext_cost,
                type="SESSION",
                description=f"Time Extension +{body.additional_seconds // 60}m on {pc.label}",
                status="SUCCEEDED",
            )
            session.add(tx)

        if ext_cost > 0:
            shift = await session.scalar(select(CashierShift).where(CashierShift.is_active == True).limit(1))  # noqa: E712
            if not shift:
                shift = CashierShift(cashier_name="Admin Cashier", is_active=True)
                session.add(shift)
                await session.flush()
            shift.session_revenue_kzt += ext_cost
            shift.total_revenue_kzt = shift.session_revenue_kzt + shift.order_revenue_kzt
        await session.commit()

    payload: dict[str, Any] = {
        "remaining_seconds": new_rem,
        "added_seconds": body.additional_seconds,
    }
    if user is not None:
        payload["balance"] = user.balance_kzt

    sent = await manager.send_command(pc_id, "EXTEND", payload)
    if not sent and pc is not None:
        sent = await manager.send_command(str(pc.id), "EXTEND", payload)

    manager.update_telemetry(pc_id, {"remaining_seconds": new_rem})
    if pc is not None:
        manager.update_telemetry(str(pc.id), {"remaining_seconds": new_rem})

    logger.info("PC %s: Extended +%ds (New total: %ds, cost: %d₸)", pc_id, body.additional_seconds, new_rem, ext_cost)
    return CommandResult(
        ok=True,
        detail=f"Session extended +{body.additional_seconds // 60}m",
        data={
            "remaining_seconds": new_rem,
            "cost_kzt": ext_cost,
            "balance_kzt": user.balance_kzt if user else None,
        },
    )


@router.post("/{pc_id}/call-admin")
async def call_admin(
    pc_id: str,
    body: CallAdminRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Send emergency or support call to Admin/Cashier panel."""
    msg = body.message or f"Reason: {body.reason}"
    manager.set_alert(pc_id, msg)
    logger.warning("PC %s [ALERT CALL ADMIN]: %s", pc_id, msg)
    return CommandResult(ok=True, detail=f"Admin notified for station {pc_id}")


@router.post("/{pc_id}/clear-alert")
async def clear_alert(
    pc_id: str,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Clear active alert from a station."""
    manager.clear_alert(pc_id)
    return CommandResult(ok=True, detail=f"Alert cleared for {pc_id}")


@router.post("/{pc_id}/reboot")
async def reboot_pc(
    pc_id: str,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Send remote REBOOT command to connected PC kiosk."""
    sent = await manager.send_command(pc_id, "REBOOT")
    logger.info("PC %s: REBOOT command dispatched (success=%s)", pc_id, sent)
    return CommandResult(ok=True, detail=f"REBOOT command sent to {pc_id}")


@router.post("/{pc_id}/shutdown")
async def shutdown_pc(
    pc_id: str,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Send remote SHUTDOWN command to connected PC kiosk."""
    sent = await manager.send_command(pc_id, "SHUTDOWN")
    logger.info("PC %s: SHUTDOWN command dispatched (success=%s)", pc_id, sent)
    return CommandResult(ok=True, detail=f"SHUTDOWN command sent to {pc_id}")


@router.post("/{pc_id}/order")
async def place_station_order(
    pc_id: str,
    body: OrderRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Player orders snacks / energy drinks delivered to their station."""
    pc = await _resolve_pc(session, pc_id)
    state = manager.get_pc_state(pc_id)

    # Resolve actual seated user (body.username -> pc.current_user_id -> telemetry -> player1 fallback)
    user: User | None = None
    if body.username:
        user = await session.scalar(
            select(User).where(or_(User.username == body.username, User.phone == body.username)).limit(1)
        )
    if not user and pc and pc.current_user_id:
        user = await session.get(User, pc.current_user_id)
    if not user and state.get("current_user"):
        user = await session.scalar(select(User).where(User.username == state["current_user"]).limit(1))
    if not user:
        user = await session.scalar(select(User).where(User.username == "player1").limit(1))

    if body.pay_from_balance and user is not None and user.role != "admin":
        if user.balance_kzt < body.total_kzt:
            raise HTTPException(
                status_code=402,
                detail=f"Insufficient balance for bar order ({body.total_kzt} ₸ needed, balance is {user.balance_kzt} ₸).",
            )
        user.balance_kzt -= body.total_kzt

    # Validate & deduct matching BarProduct POS inventory stock
    for item in body.items:
        prod = await session.scalar(
            select(BarProduct).where(BarProduct.name == item.name).limit(1)
        )
        if prod is not None:
            if prod.stock_qty < item.quantity:
                raise HTTPException(
                    status_code=400,
                    detail=f"Out of stock: '{prod.name}' only has {prod.stock_qty} left.",
                )
            prod.stock_qty -= item.quantity

    item_summary = ", ".join(f"{it.name} x{it.quantity}" for it in body.items)
    alert_msg = f"Order ({body.total_kzt}₸): {item_summary}"
    manager.set_alert(pc_id, alert_msg)

    order_id: str | None = None
    if user:
        snack = SnackOrder(
            user_id=user.id,
            pc_id=pc_id,
            items=[it.model_dump() for it in body.items],
            amount_kzt=body.total_kzt,
            description=item_summary,
            status="PENDING",
        )
        session.add(snack)
        await session.flush()
        order_id = str(snack.id)
        session.add(
            AuditLog(
                actor=user.username or "Player",
                action="SNACK_ORDER",
                target=pc.label if pc else pc_id,
                details=f"{item_summary} ({body.total_kzt}₸)",
            )
        )

        tx = Transaction(
            user_id=user.id,
            pc_id=pc.id if pc else None,
            amount_kzt=-body.total_kzt if body.pay_from_balance else body.total_kzt,
            type="SNACK",
            description=f"Bar Order on {pc.label if pc else pc_id}: {item_summary}",
            status="SUCCEEDED",
        )
        session.add(tx)

    # Also increment current cashier shift order revenue
    shift = await session.scalar(select(CashierShift).where(CashierShift.is_active == True).limit(1))  # noqa: E712
    if not shift:
        shift = CashierShift(cashier_name="Admin Cashier", is_active=True)
        session.add(shift)
        await session.flush()
    shift.total_orders += 1
    shift.order_revenue_kzt += body.total_kzt
    shift.total_revenue_kzt = shift.session_revenue_kzt + shift.order_revenue_kzt
    await session.commit()

    if body.pay_from_balance and user is not None:
        await manager.send_command(pc_id, "BALANCE_UPDATE", {"balance": user.balance_kzt})

    logger.info("PC %s [SNACK ORDER]: %s (Total: %d₸, User: %s)", pc_id, item_summary, body.total_kzt, user.username if user else "guest")
    return CommandResult(
        ok=True,
        detail=f"Order received for {pc_id}. Administrator dispatched.",
        data={
            "order_id": order_id,
            "balance_kzt": user.balance_kzt if user else None,
            "status": "PENDING",
        },
    )


@router.post("/{pc_id}/power-plan")
async def set_pc_power_plan(
    pc_id: str,
    body: PowerPlanRequest,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Remotely switch Windows power plan (high_performance, balanced, power_saver)."""
    sent = await manager.send_command(pc_id, "SET_POWER_PLAN", {"plan": body.plan})
    logger.info("PC %s: Power plan change to '%s' sent (dispatched=%s)", pc_id, body.plan, sent)
    return CommandResult(ok=True, detail=f"Power plan '{body.plan}' sent to {pc_id}")


@router.post("/{pc_id}/kill-process")
async def kill_pc_process(
    pc_id: str,
    body: KillProcessRequest,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Remotely terminate a running process by PID or image name on player's PC."""
    sent = await manager.send_command(pc_id, "KILL_PROCESS", {"pid": body.pid, "name": body.name})
    logger.info("PC %s: Kill process command sent (pid=%s, name=%s)", pc_id, body.pid, body.name)
    return CommandResult(ok=True, detail=f"Kill process request sent to {pc_id}")


@router.post("/{pc_id}/launch-app")
async def remote_launch_app(
    pc_id: str,
    body: LaunchAppRequest,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Remotely launch a game or application on player's PC."""
    sent = await manager.send_command(pc_id, "LAUNCH_APP", {"path": body.path})
    logger.info("PC %s: Remote launch app '%s' sent", pc_id, body.path)
    return CommandResult(ok=True, detail=f"Launch app '{body.path}' sent to {pc_id}")


@router.post("/{pc_id}/maintenance")
async def toggle_maintenance_mode(
    pc_id: str,
    body: MaintenanceRequest,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Toggle maintenance mode (exits kiosk fullscreen & unblocks desktop for technician)."""
    sent = await manager.send_command(pc_id, "SET_MAINTENANCE", {"enabled": body.enabled})
    logger.info("PC %s: Maintenance mode set to %s", pc_id, body.enabled)
    return CommandResult(ok=True, detail=f"Maintenance mode set to {body.enabled} on {pc_id}")


@router.post("/{pc_id}/wake-on-lan")
async def wake_on_lan(
    pc_id: str,
    body: WakeOnLanRequest,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Send Wake-on-LAN magic packet to remotely power on offline PC."""
    ok = manager.send_wake_on_lan(body.mac_address)
    logger.info("Wake-on-LAN dispatched for %s (MAC: %s, result: %s)", pc_id, body.mac_address, ok)
    return CommandResult(ok=ok, detail=f"Wake-on-LAN packet sent to MAC {body.mac_address}")


@router.post("/{pc_id}/broadcast")
async def broadcast_single_pc(
    pc_id: str,
    body: BroadcastRequest,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Send on-screen broadcast notification popup to a single PC."""
    sent = await manager.send_command(pc_id, "BROADCAST_POPUP", {"message": body.message, "title": body.title})
    return CommandResult(ok=True, detail=f"Broadcast message sent to {pc_id}")


@router.post("/broadcast-all")
async def broadcast_all_pcs(
    body: BroadcastRequest,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Send on-screen broadcast notification popup to ALL club PCs."""
    count = await manager.broadcast_command("BROADCAST_POPUP", {"message": body.message, "title": body.title})
    logger.info("Broadcast popup dispatched to %d connected PCs: %s", count, body.message)
    return CommandResult(ok=True, detail=f"Broadcast popup dispatched to {count} connected PCs")


@router.post("/{pc_id}/chat")
async def send_chat_message(
    pc_id: str,
    body: ChatSendRequest,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Send chat message from admin to station."""
    msg = manager.add_chat_message(pc_id, body.sender, body.message)
    await manager.send_command(pc_id, "CHAT_MESSAGE", msg)
    return CommandResult(ok=True, detail="Message sent", data=msg)


@router.get("/{pc_id}/chat")
async def get_station_chat(
    pc_id: str,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> list[dict[str, Any]]:
    """Get chat message history for station."""
    return manager.get_chat_messages(pc_id)


# ------------------------------------------------------------------
# Admin / Cashier Map Endpoints
# ------------------------------------------------------------------


@admin_router.get("/pcs")
async def list_admin_pcs(
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> list[dict[str, Any]]:
    """Return all club PCs with real-time merged status (Free, Busy, Offline, Alert)."""
    db_pcs_raw = (
        await session.scalars(select(Pc).options(selectinload(Pc.zone)))
    ).all()
    # Natural numeric sorting: PC #1, PC #2, ..., PC #12 (not PC #1, PC #10, PC #11...)
    db_pcs = sorted(
        db_pcs_raw,
        key=lambda p: (
            int("".join(filter(str.isdigit, p.label)) or 9999),
            p.label.lower(),
        ),
    )
    # Preload seated usernames so DB-persisted sessions show real names even before telemetry arrives
    seated_user_ids = {p.current_user_id for p in db_pcs if p.current_user_id is not None}
    user_map: dict[uuid.UUID, str] = {}
    if seated_user_ids:
        users = (await session.scalars(select(User).where(User.id.in_(seated_user_ids)))).all()
        user_map = {u.id: (u.username or u.phone) for u in users}

    live_states = manager.get_all_states()

    result = []
    # If DB has PCs, return them with live telemetry
    if db_pcs:
        for p in db_pcs:
            # Check telemetry by canonical id, name, or label
            canonical_key = f"pc-{int(''.join(filter(str.isdigit, p.label)) or 1):03d}"

            telemetry = (
                live_states.get(canonical_key)
                or live_states.get(p.label)
                or live_states.get(str(p.id))
                or {}
            )

            is_online = (
                manager.is_online(canonical_key)
                or manager.is_online(p.label)
                or manager.is_online(str(p.id))
            )
            alert = telemetry.get("alert")
            rem_sec = telemetry.get("remaining_seconds", p.remaining_seconds)
            current_user = telemetry.get("current_user") or (
                user_map.get(p.current_user_id) if p.current_user_id else None
            )
            active_game = telemetry.get("active_game", p.current_game)
            is_paused = bool(telemetry.get("is_paused", False)) or telemetry.get("status") == "PAUSED"

            # Check upcoming booking within next 15 minutes (RESERVED hold state)
            now_utc = datetime.now(UTC)
            hold_window = now_utc + timedelta(minutes=15)
            booking_stmt = (
                select(Booking, User.username)
                .join(User, Booking.user_id == User.id)
                .where(
                    Booking.pc_id == p.id,
                    Booking.status.in_(["confirmed", "pending_payment"]),
                    Booking.starts_at <= hold_window,
                    Booking.ends_at > now_utc,
                )
                .order_by(Booking.starts_at.asc())
            )
            upcoming_booking = (await session.execute(booking_stmt)).first()

            reservation_data = None
            if upcoming_booking is not None:
                b_obj, b_user = upcoming_booking
                reservation_data = {
                    "user": b_user,
                    "starts_at": b_obj.starts_at.isoformat(),
                    "ends_at": b_obj.ends_at.isoformat(),
                }
                manager.set_reservation(canonical_key, b_user, b_obj.starts_at.isoformat(), b_obj.ends_at.isoformat())
                manager.set_reservation(str(p.id), b_user, b_obj.starts_at.isoformat(), b_obj.ends_at.isoformat())
            else:
                existing_res = manager.get_reservation(canonical_key)
                if existing_res:
                    reservation_data = existing_res

            # Determine live status: ALERT > PAUSED > BUSY > RESERVED > FREE > OFFLINE
            if alert:
                computed_status = "ALERT"
            elif is_paused and rem_sec > 0:
                computed_status = "PAUSED"
            elif rem_sec > 0:
                computed_status = "BUSY"
            elif reservation_data:
                computed_status = "RESERVED"
                current_user = reservation_data.get("user")
            elif is_online:
                computed_status = "FREE"
            else:
                computed_status = "OFFLINE"

            zone_name = (
                "VIP"
                if (p.zone and "vip" in p.zone.name.lower()) or "vip" in str(p.label).lower()
                else "Standard"
            )

            result.append(
                {
                    "id": str(p.id),
                    "pc_id": canonical_key,
                    "label": p.label,
                    "name": p.name or canonical_key,
                    "zone": zone_name,
                    "status": computed_status,
                    "online": is_online,
                    "current_user": current_user,
                    "remaining_seconds": rem_sec,
                    "current_game": active_game,
                    "alert": alert,
                    "is_paused": is_paused,
                    "reservation": reservation_data,
                    "specs": p.specs,
                    "cpu_usage": (
                        cpu_val := telemetry.get("cpu_usage", 18 if computed_status == "BUSY" else 4)
                    ),
                    "memory_usage": (
                        mem_val := telemetry.get(
                            "memory_usage", 42 if computed_status == "BUSY" else 15
                        )
                    ),
                    "gpu_usage": (
                        gpu_val := telemetry.get("gpu_usage", 65 if computed_status == "BUSY" else 0)
                    ),
                    "thermal_alert": bool(cpu_val >= 95 or mem_val >= 95 or gpu_val >= 98),
                    "processes": telemetry.get("processes", [active_game] if active_game else []),
                    "power_plan": telemetry.get(
                        "power_plan", "High Performance" if computed_status == "BUSY" else "Balanced"
                    ),
                    "maintenance_mode": telemetry.get("maintenance_mode", False),
                    "mac_address": telemetry.get("mac_address"),
                    "security": telemetry.get("security", {
                        "secureBoot": "ENABLED",
                        "tpmPresent": True,
                        "biosSerial": f"BIOS-{p.id}",
                        "hwUuid": str(uuid.uuid5(uuid.NAMESPACE_DNS, str(p.id))),
                        "vanguardInstalled": True,
                        "faceitInstalled": True,
                        "antiCheatReady": True,
                    }),
                    "last_heartbeat": telemetry.get("last_heartbeat"),
                }
            )
    else:
        # Fallback if DB empty: generate standard 10 PCs
        for i in range(1, 11):
            key = f"pc-{i:03d}"
            label = f"PC #{i}"
            telemetry = live_states.get(key, {})
            is_online = manager.is_online(key)
            status = telemetry.get("status", "FREE" if is_online else "OFFLINE")
            result.append(
                {
                    "id": str(uuid.uuid4()),
                    "pc_id": key,
                    "label": label,
                    "name": f"PC-{i:02d}",
                    "zone": "VIP" if i > 5 else "Standard",
                    "status": status,
                    "online": is_online,
                    "current_user": telemetry.get("current_user"),
                    "remaining_seconds": telemetry.get("remaining_seconds", 0),
                    "current_game": telemetry.get("active_game"),
                    "alert": telemetry.get("alert"),
                    "specs": {"cpu": "Intel Core i7-14700K", "gpu": "RTX 4080 Super", "ram": "32 GB DDR5"},
                    "cpu_usage": (
                        cpu_val := telemetry.get("cpu_usage", 22 if status == "BUSY" else 5)
                    ),
                    "memory_usage": (
                        mem_val := telemetry.get("memory_usage", 45 if status == "BUSY" else 16)
                    ),
                    "gpu_usage": (
                        gpu_val := telemetry.get("gpu_usage", 70 if status == "BUSY" else 0)
                    ),
                    "thermal_alert": bool(cpu_val >= 95 or mem_val >= 95 or gpu_val >= 98),
                    "processes": telemetry.get("processes", []),
                    "power_plan": telemetry.get("power_plan", "High Performance" if status == "BUSY" else "Balanced"),
                    "maintenance_mode": telemetry.get("maintenance_mode", False),
                    "mac_address": telemetry.get("mac_address"),
                    "security": telemetry.get("security", {
                        "secureBoot": "ENABLED",
                        "tpmPresent": True,
                        "biosSerial": f"BIOS-{key}",
                        "hwUuid": str(uuid.uuid5(uuid.NAMESPACE_DNS, key)),
                        "vanguardInstalled": True,
                        "faceitInstalled": True,
                        "antiCheatReady": True,
                    }),
                    "last_heartbeat": telemetry.get("last_heartbeat"),
                }
            )

    return result


@admin_router.get("/tariffs")
async def list_admin_tariffs(session: SessionDep) -> list[dict[str, Any]]:
    """List club tariffs available for assignment."""
    tariffs = (await session.scalars(select(Tariff).where(Tariff.is_active == True))).all()  # noqa: E712
    return [
        {
            "id": str(t.id),
            "name": t.name,
            "zone": t.zone,
            "zone_name": t.zone,
            "duration_minutes": t.duration_minutes,
            "price_kzt": t.price_kzt,
            "is_package": t.duration_minutes >= 300 or "pack" in t.name.lower() or "night" in t.name.lower(),
        }
        for t in tariffs
    ]


@admin_router.get("/chat")
async def get_all_club_chat(
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> list[dict[str, Any]]:
    """Get all recent chat messages across all club stations."""
    return manager.get_chat_messages("ALL")


@admin_router.get("/orders")
async def list_snack_orders(
    session: SessionDep,
) -> list[dict[str, Any]]:
    """List snack bar orders (newest first)."""
    orders = (await session.scalars(select(SnackOrder).order_by(SnackOrder.created_at.desc()).limit(50))).all()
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


@admin_router.post("/orders/{order_id}/status")
async def update_snack_order_status(
    order_id: str,
    body: OrderStatusUpdateRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Update status of a snack bar order (DELIVERED, CANCELLED, PENDING) and notify station."""
    try:
        o_uuid = uuid.UUID(order_id)
        order = await session.get(SnackOrder, o_uuid)
    except Exception:
        order = None
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    order.status = body.status
    await session.commit()

    # Notify player kiosk via WebSocket and clear bar-order alert when delivered/cancelled
    await manager.send_command(
        order.pc_id,
        "ORDER_UPDATE",
        {
            "order_id": str(order.id),
            "status": body.status,
            "description": order.description,
            "amount_kzt": order.amount_kzt,
        },
    )
    if body.status in ("DELIVERED", "CANCELLED"):
        st = manager.get_pc_state(order.pc_id)
        if st.get("alert") and str(st.get("alert", "")).startswith("Order"):
            manager.clear_alert(order.pc_id)

    logger.info("Order %s updated to status: %s", order_id, body.status)
    return CommandResult(ok=True, detail=f"Order status updated to {body.status}")


@admin_router.get("/shift/current")
async def get_current_shift(
    session: SessionDep,
) -> dict[str, Any]:
    """Get active cashier shift stats and financial summary."""
    shift = await session.scalar(select(CashierShift).where(CashierShift.is_active == True).limit(1))  # noqa: E712
    if not shift:
        shift = CashierShift(cashier_name="Admin Cashier", is_active=True)
        session.add(shift)
        await session.commit()
    return {
        "id": str(shift.id),
        "cashier_name": shift.cashier_name,
        "opened_at": shift.opened_at.isoformat() if shift.opened_at else None,
        "total_sessions": shift.total_sessions,
        "session_revenue_kzt": shift.session_revenue_kzt,
        "total_orders": shift.total_orders,
        "order_revenue_kzt": shift.order_revenue_kzt,
        "total_revenue_kzt": shift.total_revenue_kzt,
        "notes": shift.notes,
        "is_active": shift.is_active,
    }


@admin_router.post("/shift/close")
async def close_shift_and_generate_z_report(
    body: ShiftCloseRequest,
    session: SessionDep,
) -> dict[str, Any]:
    """Close active shift, generate official Z-Report, and open a new shift."""
    shift = await session.scalar(select(CashierShift).where(CashierShift.is_active == True).limit(1))  # noqa: E712
    if not shift:
        shift = CashierShift(cashier_name=body.cashier_name or "Admin Cashier", is_active=True)
        session.add(shift)
        await session.flush()

    shift.closed_at = datetime.now(UTC)
    shift.is_active = False
    if body.notes:
        shift.notes = body.notes

    z_report = {
        "report_type": "Z-REPORT (DAILY SHIFT CLOSURE)",
        "shift_id": str(shift.id),
        "cashier_name": shift.cashier_name,
        "opened_at": shift.opened_at.isoformat() if shift.opened_at else None,
        "closed_at": shift.closed_at.isoformat(),
        "total_sessions": shift.total_sessions,
        "session_revenue_kzt": shift.session_revenue_kzt,
        "total_orders": shift.total_orders,
        "order_revenue_kzt": shift.order_revenue_kzt,
        "total_revenue_kzt": shift.total_revenue_kzt,
        "notes": shift.notes,
    }

    # Open fresh shift
    new_shift = CashierShift(
        cashier_name=body.cashier_name or shift.cashier_name,
        is_active=True,
    )
    session.add(new_shift)
    await session.commit()

    logger.info("Cashier shift %s closed. Z-Report generated: Total %d₸", shift.id, shift.total_revenue_kzt)
    return z_report


@admin_router.post("/pcs/{from_pc_id}/transfer/{to_pc_id}")
async def admin_transfer_pc_session(
    from_pc_id: str,
    to_pc_id: str,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> CommandResult:
    """Admin endpoint to transfer session from one PC to another."""
    return await transfer_pc_session(from_pc_id, to_pc_id, session, manager)


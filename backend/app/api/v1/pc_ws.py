"""WebSocket endpoint for PC kiosk clients."""

import hmac
import logging
import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.db import get_session
from app.models.club import Pc, PcStatus
from app.models.kiosk import GamingSession, SessionStatus
from app.models.user import User
from app.services.pc_session import PcSessionManager, get_pc_session_manager

router = APIRouter(tags=["pc-ws"])
logger = logging.getLogger("pcclub.pc_ws")


async def _resolve_pc(session: AsyncSession, pc_identifier: str) -> Pc | None:
    """Resolve PC by UUID or by flexible label/id (e.g. 'PC #1', 'pc-001', 'pc-1', '1')."""
    if not pc_identifier:
        return None
    try:
        pc_uuid = uuid.UUID(pc_identifier)
        pc = await session.get(Pc, pc_uuid)
        if pc is not None:
            return pc
    except (ValueError, TypeError):
        pass

    # Direct label match
    stmt = select(Pc).where(
        or_(
            Pc.label == pc_identifier,
            func.lower(Pc.label) == pc_identifier.lower(),
        )
    )
    result = (await session.scalars(stmt)).first()
    if result:
        return result

    # Flexible numeric pattern matching (e.g. 'pc-001' or 'pc-1' -> 'PC #1')
    import re
    m = re.search(r"\d+", pc_identifier)
    if m:
        num = int(m.group())
        possible_labels = [
            f"PC #{num}",
            f"PC #{num:02d}",
            f"PC #{num:03d}",
            f"PC-{num}",
            f"PC-{num:02d}",
            f"PC-{num:03d}",
            f"PC {num}",
            f"pc-{num}",
            f"pc-{num:02d}",
            f"pc-{num:03d}",
            str(num),
        ]
        stmt = select(Pc).where(
            or_(
                Pc.label.in_(possible_labels),
                func.lower(Pc.label).in_([p.lower() for p in possible_labels]),
            )
        )
        return (await session.scalars(stmt)).first()

    return None


@router.websocket("/ws/pc/{pc_id}")
async def pc_websocket(
    pc_id: str,
    ws: WebSocket,
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> None:
    await ws.accept()
    pc_key = str(pc_id)

    # ------------------------------------------------------------------
    # 1. Authenticate: first message must be {"type": "auth", "token": "..."}
    # ------------------------------------------------------------------
    try:
        auth_msg = await ws.receive_json()
    except WebSocketDisconnect, Exception:
        return

    token = auth_msg.get("token") if isinstance(auth_msg, dict) else None
    allowed_tokens = (
        [settings.pc_auth_token]
        if settings.environment == "prod"
        else [settings.pc_auth_token, "dev-pc-token", "pc-kiosk-secret-token"]
    )
    token_valid = isinstance(token, str) and any(
        hmac.compare_digest(token, allowed) for allowed in allowed_tokens if allowed
    )
    if not isinstance(auth_msg, dict) or auth_msg.get("type") != "auth" or not token_valid:
        logger.warning("PC %s: auth failed", pc_key)
        await ws.close(code=4001, reason="auth_failed")
        return

    # ------------------------------------------------------------------
    # 2. Validate the PC exists in DB (or allow in dev mode)
    # ------------------------------------------------------------------
    pc = None
    try:
        pc = await _resolve_pc(session, pc_key)
    except Exception as exc:
        logger.debug("PC %s: DB lookup bypassed in dev mode: %s", pc_key, exc)

    if pc is not None and pc.status == PcStatus.RETIRED:
        await ws.close(code=4004, reason="pc_retired")
        return

    if pc is None and settings.environment != "dev":
        await ws.close(code=4004, reason="pc_not_found")
        return

    # ------------------------------------------------------------------
    # 3. Register and keep alive
    # ------------------------------------------------------------------
    await manager.connect(pc_key, ws)
    if pc is not None:
        # Map DB UUID and label aliases -> canonical pc_key (never overwrite pc_key -> UUID!)
        canonical_key = manager._aliases.get(pc_key, pc_key)
        await manager.alias(str(pc.id), canonical_key)
        await manager.alias(pc.label, canonical_key)
        await manager.alias(pc.label.lower(), canonical_key)

    await ws.send_json({"type": "auth_ok"})
    logger.info("PC %s: authenticated and connected", pc_key)

    # ------------------------------------------------------------------
    # 4. Crash & Reboot Session Recovery check
    # ------------------------------------------------------------------
    recovered = False
    now_utc = datetime.now(UTC)
    if pc is not None:
        stmt = (
            select(GamingSession)
            .where(
                GamingSession.pc_id == pc.id,
                GamingSession.status.in_([SessionStatus.ACTIVE, SessionStatus.PAUSED]),
            )
            .order_by(GamingSession.start_time.desc())
            .limit(1)
        )
        active_sess = (await session.scalars(stmt)).first()
        if active_sess is not None:
            # Recalculate remaining seconds safely (SQLite stores offset-naive datetimes)
            def _to_utc(dt: datetime) -> datetime:
                return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)

            is_paused_sess = active_sess.status == SessionStatus.PAUSED
            if is_paused_sess:
                remaining_sec = max(0, int(active_sess.remaining_seconds))
            elif active_sess.end_time:
                remaining_sec = int((_to_utc(active_sess.end_time) - now_utc).total_seconds())
            else:
                elapsed = int((now_utc - _to_utc(active_sess.start_time)).total_seconds())
                remaining_sec = max(0, active_sess.remaining_seconds - elapsed)

            if remaining_sec > 5:
                user = await session.get(User, active_sess.user_id)
                uname = user.username if user else "Player"
                recovery_payload = {
                    "action": "UNLOCK",
                    "username": uname,
                    "remaining_seconds": remaining_sec,
                    "is_admin": (user.role == "admin") if user else False,
                    "balance": user.balance_kzt if user else 5000,
                    "is_recovery": True,
                    "is_paused": is_paused_sess,
                }
                await ws.send_json(recovery_payload)
                if is_paused_sess:
                    await ws.send_json({"action": "PAUSE", "remaining_seconds": remaining_sec})
                manager.update_telemetry(
                    pc_key,
                    {
                        "status": "PAUSED" if is_paused_sess else "BUSY",
                        "current_user": uname,
                        "remaining_seconds": remaining_sec,
                        "is_paused": is_paused_sess,
                    },
                )
                logger.info(
                    "PC %s: Session recovery dispatched for %s (%ds remaining)",
                    pc_key,
                    uname,
                    remaining_sec,
                )
                recovered = True
            else:
                active_sess.status = SessionStatus.COMPLETED
                pc.session_status = "FREE"
                pc.current_user_id = None
                pc.remaining_seconds = 0
                await session.commit()

    if not recovered:
        # Issue initial rotating anti-replay QR token for locked station
        initial_qr = manager.issue_qr_token(pc_key)
        await ws.send_json({
            "type": "qr_token_update",
            "pc_id": pc_key,
            "qr_token": initial_qr,
        })

    try:
        while True:
            data = await ws.receive_json()
            if not isinstance(data, dict):
                continue

            msg_type = data.get("type")
            if msg_type == "heartbeat":
                manager.update_telemetry(pc_key, data)
                hb_ack: dict[str, Any] = {
                    "type": "heartbeat_ack",
                    "timestamp": data.get("timestamp"),
                }
                if data.get("status") == "LOCKED":
                    hb_ack["qr_token"] = manager.get_or_issue_qr_token(pc_key)
                    res = manager.get_reservation(pc_key)
                    if res:
                        hb_ack["reservation"] = res
                await ws.send_json(hb_ack)
            elif msg_type == "call_admin":
                msg = data.get("message", "Player requested assistance at station")
                manager.set_alert(pc_key, msg)
                logger.info("PC %s: CALL ADMIN: %s", pc_key, msg)
                await ws.send_json({"type": "alert_received", "status": "acknowledged"})
            elif msg_type == "order_snack":
                desc = data.get("description", "Food/Drink order placed")
                manager.set_alert(pc_key, f"Order: {desc}")
                logger.info("PC %s: SNACK ORDER: %s", pc_key, desc)
                await ws.send_json({"type": "order_received", "status": "pending"})
            elif msg_type == "clear_alert":
                manager.clear_alert(pc_key)
                await ws.send_json({"type": "alert_cleared"})
            elif msg_type == "chat_message":
                text = data.get("text", "")
                sender = data.get("sender", "Player")
                recorded = manager.add_chat_message(pc_key, sender, text)
                logger.info("PC %s: CHAT [%s]: %s", pc_key, sender, text)
                await ws.send_json({"type": "chat_ack", "message": recorded})
            elif msg_type == "status":
                manager.update_telemetry(pc_key, data)
                logger.debug("PC %s: status update: %s", pc_key, data)
            else:
                logger.debug("PC %s: unknown message type: %s", pc_key, msg_type)
    except WebSocketDisconnect:
        logger.info("PC %s: client disconnected", pc_key)
    except Exception:
        logger.warning("PC %s: connection error", pc_key, exc_info=True)
    finally:
        await manager.disconnect(pc_key)

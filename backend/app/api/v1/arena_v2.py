"""Phase 2 & 3 Arena APIs: Promos, Loyalty, Bar POS, Kaspi QR, Curfew, Tournaments, Tickets & TV."""

import csv
import hmac
import io
import logging
import secrets
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select

from app.api.deps import SessionDep, SettingsDep
from app.api.v1.pc_ws import _resolve_pc
from app.core.security import verify_password
from app.domain.age_rule import can_play_at, is_minor_at
from app.domain.loyalty import (
    advance_bracket_winner,
    build_single_elimination_bracket,
    calculate_cashback_kzt,
    compute_loyalty_tier,
)
from app.models.club import DEFAULT_TIMEZONE, Club, Pc, PcStatus
from app.models.kiosk import (
    AuditLog,
    BarProduct,
    CashierShift,
    GamingSession,
    MaintenanceTicket,
    PromoCode,
    PromoRedemption,
    SessionStatus,
    SnackOrder,
    SquadPost,
    Tariff,
    Tournament,
    TournamentEntry,
    Transaction,
)
from app.models.user import User
from app.services.pc_session import PcSessionManager, get_pc_session_manager

public_v2_router = APIRouter(tags=["arena-v2"])
admin_v2_router = APIRouter(prefix="/admin", tags=["admin-arena-v2"])
logger = logging.getLogger("pcclub.arena_v2")

# In-memory pending Kaspi QR self-topup invoices (dev/LAN fast lookup)
_KASPI_INVOICES: dict[str, dict[str, Any]] = {}
_HAPPY_HOUR_STATE: dict[str, Any] = {
    "active": False,
    "discount_pct": 20,
    "label": "Cyber Flash Happy Hour",
    "updated_at": None,
}
_TV_BANNER_STATE: dict[str, Any] = {
    "active": False,
    "message": "",
    "accent": "cyan",
    "updated_at": None,
}
_DAILY_GOAL_STATE: dict[str, int] = {
    "target_revenue_kzt": 150000,
    "target_sessions": 40,
}
_BOOT_TIME = datetime.now(UTC)


async def record_audit(
    session: SessionDep,
    action: str,
    target: str,
    details: str,
    actor: str = "Admin",
) -> None:
    session.add(AuditLog(actor=actor, action=action, target=target, details=details))


async def get_user_lifetime_spend(session: SessionDep, user_id: uuid.UUID) -> int:
    """Compute lifetime deposit + session/bar spend in KZT for loyalty tier calculation."""
    deposits = (
        await session.scalar(
            select(func.coalesce(func.sum(Transaction.amount_kzt), 0)).where(
                Transaction.user_id == user_id,
                Transaction.type == "DEPOSIT",
                Transaction.amount_kzt > 0,
            )
        )
    ) or 0
    return int(deposits)


# ------------------------------------------------------------------
# Schemas
# ------------------------------------------------------------------


class PromoCreateRequest(BaseModel):
    code: str = Field(..., min_length=3, max_length=40)
    reward_type: str = Field("BONUS_KZT", description="BONUS_KZT or BONUS_MINUTES")
    value: int = Field(..., ge=1, le=500_000)
    max_uses: int = Field(100, ge=1, le=100_000)
    expires_days: int | None = Field(None, ge=1, le=365)


class RedeemPromoRequest(BaseModel):
    code: str = Field(..., min_length=2, max_length=40)
    username: str = Field(..., min_length=1, max_length=100)


class BarProductCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    category: str = Field("Drinks", min_length=2, max_length=40)
    price_kzt: int = Field(..., ge=50, le=200_000)
    stock_qty: int = Field(20, ge=0, le=10_000)
    low_stock_threshold: int = Field(5, ge=0, le=1000)
    emoji: str = Field("🥤", max_length=16)
    description: str = Field("", max_length=255)


class BarProductUpdateRequest(BaseModel):
    name: str | None = None
    category: str | None = None
    price_kzt: int | None = Field(None, ge=50, le=200_000)
    stock_qty: int | None = Field(None, ge=0, le=10_000)
    low_stock_threshold: int | None = Field(None, ge=0, le=1000)
    emoji: str | None = None
    description: str | None = None
    is_active: bool | None = None


class RestockRequest(BaseModel):
    delta_qty: int = Field(..., ge=-5000, le=5000)


class KaspiTopUpInitRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=100)
    amount_kzt: int = Field(..., ge=500, le=500_000)


class BirthDateUpdateRequest(BaseModel):
    birth_date: date | None = None


class TournamentCreateRequest(BaseModel):
    name: str = Field(..., min_length=3, max_length=140)
    game: str = Field("Counter-Strike 2", min_length=2, max_length=80)
    format: str = Field("5v5", min_length=2, max_length=20)
    entry_fee_kzt: int = Field(0, ge=0, le=500_000)
    prize_pool_kzt: int = Field(50_000, ge=0, le=50_000_000)
    max_teams: int = Field(8, ge=2, le=32)


class TournamentRegisterRequest(BaseModel):
    team_name: str = Field(..., min_length=2, max_length=100)
    captain_username: str = Field(..., min_length=1, max_length=80)


class AdvanceMatchRequest(BaseModel):
    match_id: str
    winner: str


class VerifyPinRequest(BaseModel):
    pin: str = Field(..., min_length=1, max_length=128)


class ReportIssueRequest(BaseModel):
    reported_by: str = Field("Player", min_length=1, max_length=100)
    category: str = Field("Hardware", min_length=2, max_length=40)
    description: str = Field(..., min_length=3, max_length=255)
    priority: str = Field("MEDIUM", description="LOW, MEDIUM, HIGH")


class TicketUpdateRequest(BaseModel):
    status: str = Field(..., description="OPEN, IN_PROGRESS, or RESOLVED")
    resolution_note: str | None = Field(None, max_length=255)


# ------------------------------------------------------------------
# 1. Promo Codes & Loyalty Tier Endpoints
# ------------------------------------------------------------------


@admin_v2_router.get("/promos")
async def list_promos(session: SessionDep) -> list[dict[str, Any]]:
    promos = (await session.scalars(select(PromoCode).order_by(PromoCode.created_at.desc()))).all()
    return [
        {
            "id": str(p.id),
            "code": p.code,
            "reward_type": p.reward_type,
            "value": p.value,
            "max_uses": p.max_uses,
            "used_count": p.used_count,
            "expires_at": p.expires_at.isoformat() if p.expires_at else None,
            "is_active": p.is_active,
            "created_at": p.created_at.isoformat() if p.created_at else None,
        }
        for p in promos
    ]


@admin_v2_router.post("/promos", status_code=201)
async def create_promo(body: PromoCreateRequest, session: SessionDep) -> dict[str, Any]:
    clean_code = body.code.strip().upper().replace(" ", "")
    if body.reward_type not in ("BONUS_KZT", "BONUS_MINUTES"):
        raise HTTPException(
            status_code=400, detail="reward_type must be BONUS_KZT or BONUS_MINUTES"
        )

    existing = await session.scalar(select(PromoCode).where(PromoCode.code == clean_code))
    if existing:
        raise HTTPException(status_code=409, detail=f"Promo code '{clean_code}' already exists.")

    expires_at = (
        datetime.now(UTC) + timedelta(days=body.expires_days) if body.expires_days else None
    )
    promo = PromoCode(
        code=clean_code,
        reward_type=body.reward_type,
        value=body.value,
        max_uses=body.max_uses,
        expires_at=expires_at,
        is_active=True,
    )
    session.add(promo)
    await record_audit(
        session,
        "PROMO_CREATED",
        clean_code,
        f"{body.reward_type}={body.value}, max_uses={body.max_uses}",
    )
    await session.commit()
    return {
        "id": str(promo.id),
        "code": promo.code,
        "reward_type": promo.reward_type,
        "value": promo.value,
        "max_uses": promo.max_uses,
        "used_count": promo.used_count,
        "is_active": promo.is_active,
    }


@admin_v2_router.delete("/promos/{promo_id}")
async def deactivate_promo(promo_id: str, session: SessionDep) -> dict[str, Any]:
    try:
        promo = await session.get(PromoCode, uuid.UUID(promo_id))
    except Exception:
        promo = None
    if not promo:
        raise HTTPException(status_code=404, detail="Promo code not found")
    promo.is_active = False
    await record_audit(session, "PROMO_DEACTIVATED", promo.code, "Deactivated by admin")
    await session.commit()
    return {"ok": True, "detail": f"Promo '{promo.code}' deactivated"}


@public_v2_router.post("/pc/{pc_id}/redeem-promo")
async def redeem_promo_code(
    pc_id: str,
    body: RedeemPromoRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Redeem a promo voucher code on a gaming station for wallet credit or bonus minutes."""
    clean_code = body.code.strip().upper().replace(" ", "")
    promo = await session.scalar(select(PromoCode).where(PromoCode.code == clean_code))
    if not promo or not promo.is_active:
        raise HTTPException(
            status_code=404, detail=f"Promo code '{clean_code}' is invalid or inactive."
        )

    if promo.expires_at:
        exp = promo.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=UTC)
        if datetime.now(UTC) > exp:
            raise HTTPException(status_code=400, detail=f"Promo code '{clean_code}' has expired.")

    if promo.used_count >= promo.max_uses:
        raise HTTPException(
            status_code=400, detail=f"Promo code '{clean_code}' usage limit reached."
        )

    user = await session.scalar(
        select(User)
        .where(or_(User.username == body.username, User.phone == body.username))
        .limit(1)
    )
    if not user:
        raise HTTPException(status_code=404, detail=f"User '{body.username}' not found.")

    already = await session.scalar(
        select(PromoRedemption).where(
            PromoRedemption.promo_id == promo.id, PromoRedemption.user_id == user.id
        )
    )
    if already:
        raise HTTPException(
            status_code=409, detail=f"You have already redeemed promo code '{clean_code}'."
        )

    promo.used_count += 1
    session.add(PromoRedemption(promo_id=promo.id, user_id=user.id))

    pc = await _resolve_pc(session, pc_id)
    result_data: dict[str, Any] = {
        "code": promo.code,
        "reward_type": promo.reward_type,
        "value": promo.value,
        "balance_kzt": user.balance_kzt,
    }

    if promo.reward_type == "BONUS_KZT":
        user.balance_kzt += promo.value
        session.add(
            Transaction(
                user_id=user.id,
                pc_id=pc.id if pc else None,
                amount_kzt=promo.value,
                type="PROMO",
                description=f"Promo voucher '{promo.code}' (+{promo.value:,} ₸)",
                status="SUCCEEDED",
            )
        )
        await record_audit(
            session,
            "PROMO_REDEEMED",
            user.username or user.phone,
            f"Code {promo.code} (+{promo.value} ₸)",
            actor=user.username or "Player",
        )
        await session.commit()
        result_data["balance_kzt"] = user.balance_kzt
        ws_payload = {
            "balance": user.balance_kzt,
            "added_kzt": promo.value,
            "method": f"PROMO {promo.code}",
        }
        sent = await manager.send_command(pc_id, "BALANCE_UPDATE", ws_payload)
        if not sent and pc:
            await manager.send_command(str(pc.id), "BALANCE_UPDATE", ws_payload)
        detail = f"Promo '{promo.code}' redeemed! +{promo.value:,} ₸ added to your wallet."
    else:
        added_sec = promo.value * 60
        state = manager.get_pc_state(pc_id)
        cur_rem = max(int(state.get("remaining_seconds", 0)), pc.remaining_seconds if pc else 0)
        new_rem = cur_rem + added_sec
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
                        seconds=added_sec
                    )
        await record_audit(
            session,
            "PROMO_REDEEMED",
            user.username or user.phone,
            f"Code {promo.code} (+{promo.value} min)",
            actor=user.username or "Player",
        )
        await session.commit()
        result_data["remaining_seconds"] = new_rem
        result_data["added_seconds"] = added_sec
        ext_payload = {"remaining_seconds": new_rem, "added_seconds": added_sec}
        sent = await manager.send_command(pc_id, "EXTEND", ext_payload)
        if not sent and pc:
            await manager.send_command(str(pc.id), "EXTEND", ext_payload)
        manager.update_telemetry(pc_id, {"remaining_seconds": new_rem})
        detail = (
            f"Promo '{promo.code}' redeemed! +{promo.value} bonus minutes added to your session."
        )

    return {"ok": True, "detail": detail, "data": result_data}


@public_v2_router.get("/pc/{pc_id}/loyalty/{username}")
async def get_player_loyalty(
    pc_id: str,
    username: str,
    session: SessionDep,
) -> dict[str, Any]:
    """Return a player's loyalty tier, cashback percentage, spend progress, and session count."""
    user = await session.scalar(
        select(User).where(or_(User.username == username, User.phone == username)).limit(1)
    )
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    lifetime_spend = await get_user_lifetime_spend(session, user.id)
    tier_info = compute_loyalty_tier(lifetime_spend)
    total_sessions = (
        await session.scalar(
            select(func.count(GamingSession.id)).where(GamingSession.user_id == user.id)
        )
    ) or 0

    return {
        "username": user.username or user.phone,
        "balance_kzt": user.balance_kzt,
        "tier": tier_info.tier,
        "cashback_pct": tier_info.cashback_pct,
        "badge_color": tier_info.badge_color,
        "lifetime_spend_kzt": tier_info.lifetime_spend_kzt,
        "next_tier": tier_info.next_tier,
        "next_threshold_kzt": tier_info.next_threshold_kzt,
        "progress_pct": tier_info.progress_pct,
        "total_sessions": int(total_sessions),
        "birth_date": user.birth_date.isoformat() if user.birth_date else None,
    }


# ------------------------------------------------------------------
# 2. Dynamic Bar Inventory & POS Stock Manager
# ------------------------------------------------------------------


@public_v2_router.get("/bar/menu")
async def get_live_bar_menu(session: SessionDep) -> list[dict[str, Any]]:
    """Return active snack bar products with real-time stock quantities."""
    products = (
        await session.scalars(
            select(BarProduct)
            .where(BarProduct.is_active == True)  # noqa: E712
            .order_by(BarProduct.category, BarProduct.name)
        )
    ).all()
    return [
        {
            "id": str(p.id),
            "name": p.name,
            "category": p.category,
            "price_kzt": p.price_kzt,
            "stock_qty": p.stock_qty,
            "low_stock": p.stock_qty <= p.low_stock_threshold,
            "in_stock": p.stock_qty > 0,
            "emoji": p.emoji,
            "description": p.description,
        }
        for p in products
    ]


@admin_v2_router.get("/bar/products")
async def list_admin_bar_products(session: SessionDep) -> list[dict[str, Any]]:
    products = (
        await session.scalars(select(BarProduct).order_by(BarProduct.category, BarProduct.name))
    ).all()
    return [
        {
            "id": str(p.id),
            "name": p.name,
            "category": p.category,
            "price_kzt": p.price_kzt,
            "stock_qty": p.stock_qty,
            "low_stock_threshold": p.low_stock_threshold,
            "low_stock": p.stock_qty <= p.low_stock_threshold,
            "emoji": p.emoji,
            "description": p.description,
            "is_active": p.is_active,
        }
        for p in products
    ]


@admin_v2_router.post("/bar/products", status_code=201)
async def create_bar_product(body: BarProductCreateRequest, session: SessionDep) -> dict[str, Any]:
    existing = await session.scalar(select(BarProduct).where(BarProduct.name == body.name.strip()))
    if existing:
        raise HTTPException(status_code=409, detail="A product with this name already exists.")
    prod = BarProduct(
        name=body.name.strip(),
        category=body.category.strip(),
        price_kzt=body.price_kzt,
        stock_qty=body.stock_qty,
        low_stock_threshold=body.low_stock_threshold,
        emoji=body.emoji.strip() or "🥤",
        description=body.description.strip(),
        is_active=True,
    )
    session.add(prod)
    await record_audit(
        session, "BAR_PRODUCT_CREATED", prod.name, f"{prod.price_kzt}₸, stock={prod.stock_qty}"
    )
    await session.commit()
    return {
        "id": str(prod.id),
        "name": prod.name,
        "category": prod.category,
        "price_kzt": prod.price_kzt,
        "stock_qty": prod.stock_qty,
        "low_stock_threshold": prod.low_stock_threshold,
        "low_stock": prod.stock_qty <= prod.low_stock_threshold,
        "emoji": prod.emoji,
        "description": prod.description,
        "is_active": prod.is_active,
    }


@admin_v2_router.put("/bar/products/{product_id}")
async def update_bar_product(
    product_id: str, body: BarProductUpdateRequest, session: SessionDep
) -> dict[str, Any]:
    try:
        prod = await session.get(BarProduct, uuid.UUID(product_id))
    except Exception:
        prod = None
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")

    if body.name is not None:
        prod.name = body.name.strip()
    if body.category is not None:
        prod.category = body.category.strip()
    if body.price_kzt is not None:
        prod.price_kzt = body.price_kzt
    if body.stock_qty is not None:
        prod.stock_qty = body.stock_qty
    if body.low_stock_threshold is not None:
        prod.low_stock_threshold = body.low_stock_threshold
    if body.emoji is not None:
        prod.emoji = body.emoji.strip()
    if body.description is not None:
        prod.description = body.description.strip()
    if body.is_active is not None:
        prod.is_active = body.is_active

    await session.commit()
    return {
        "id": str(prod.id),
        "name": prod.name,
        "category": prod.category,
        "price_kzt": prod.price_kzt,
        "stock_qty": prod.stock_qty,
        "low_stock_threshold": prod.low_stock_threshold,
        "low_stock": prod.stock_qty <= prod.low_stock_threshold,
        "emoji": prod.emoji,
        "description": prod.description,
        "is_active": prod.is_active,
    }


@admin_v2_router.post("/bar/products/{product_id}/restock")
async def restock_bar_product(
    product_id: str, body: RestockRequest, session: SessionDep
) -> dict[str, Any]:
    try:
        prod = await session.get(BarProduct, uuid.UUID(product_id))
    except Exception:
        prod = None
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")

    prod.stock_qty = max(0, prod.stock_qty + body.delta_qty)
    await record_audit(
        session,
        "BAR_RESTOCK",
        prod.name,
        f"Adjusted by {body.delta_qty:+d} -> stock={prod.stock_qty}",
    )
    await session.commit()
    return {
        "ok": True,
        "stock_qty": prod.stock_qty,
        "detail": f"{prod.name} stock updated to {prod.stock_qty}",
    }


@admin_v2_router.delete("/bar/products/{product_id}")
async def delete_bar_product(product_id: str, session: SessionDep) -> dict[str, Any]:
    try:
        prod = await session.get(BarProduct, uuid.UUID(product_id))
    except Exception:
        prod = None
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    prod.is_active = False
    await session.commit()
    return {"ok": True, "detail": f"Product '{prod.name}' archived"}


# ------------------------------------------------------------------
# 3. Self-Service Kaspi QR Wallet Top-Up (with Automatic Loyalty Cashback)
# ------------------------------------------------------------------


@public_v2_router.post("/pc/{pc_id}/kaspi-topup/init")
async def init_kaspi_qr_topup(
    pc_id: str, body: KaspiTopUpInitRequest, session: SessionDep
) -> dict[str, Any]:
    """Generate a dynamic Kaspi QR wallet top-up invoice for a player at their terminal."""
    user = await session.scalar(
        select(User)
        .where(or_(User.username == body.username, User.phone == body.username))
        .limit(1)
    )
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    lifetime = await get_user_lifetime_spend(session, user.id)
    tier_info = compute_loyalty_tier(lifetime)
    cashback = calculate_cashback_kzt(body.amount_kzt, lifetime)

    invoice_id = f"KASPI-{secrets.token_hex(6).upper()}"
    qr_payload = (
        f"https://kaspi.kz/pay/CyberArena?invoice={invoice_id}"
        f"&user={user.username}&amount={body.amount_kzt}"
    )
    _KASPI_INVOICES[invoice_id] = {
        "invoice_id": invoice_id,
        "pc_id": pc_id,
        "user_id": str(user.id),
        "username": user.username or user.phone,
        "amount_kzt": body.amount_kzt,
        "status": "PENDING",
        "created_at": datetime.now(UTC).isoformat(),
    }

    return {
        "ok": True,
        "invoice_id": invoice_id,
        "qr_payload": qr_payload,
        "amount_kzt": body.amount_kzt,
        "cashback_preview_kzt": cashback,
        "tier": tier_info.tier,
        "cashback_pct": tier_info.cashback_pct,
        "total_credit_kzt": body.amount_kzt + cashback,
    }


@public_v2_router.post("/pc/{pc_id}/kaspi-topup/{invoice_id}/confirm")
async def confirm_kaspi_qr_topup(
    pc_id: str,
    invoice_id: str,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Confirm a Kaspi QR top-up (mock/webhook), credit deposit + loyalty cashback, push WS."""
    inv = _KASPI_INVOICES.get(invoice_id)
    if not inv:
        raise HTTPException(status_code=404, detail="Kaspi QR invoice not found or expired.")
    if inv["status"] == "PAID":
        raise HTTPException(status_code=409, detail="Invoice already paid.")

    user = await session.get(User, uuid.UUID(inv["user_id"]))
    if not user:
        raise HTTPException(status_code=404, detail="User account not found.")

    amount_kzt = int(inv["amount_kzt"])
    lifetime = await get_user_lifetime_spend(session, user.id)
    tier_info = compute_loyalty_tier(lifetime)
    cashback_kzt = calculate_cashback_kzt(amount_kzt, lifetime)
    total_credit = amount_kzt + cashback_kzt

    inv["status"] = "PAID"
    user.balance_kzt += total_credit

    pc = await _resolve_pc(session, pc_id)
    session.add(
        Transaction(
            user_id=user.id,
            pc_id=pc.id if pc else None,
            amount_kzt=amount_kzt,
            type="DEPOSIT",
            description=f"Kaspi QR Self Top-Up ({invoice_id})",
            status="SUCCEEDED",
        )
    )
    if cashback_kzt > 0:
        session.add(
            Transaction(
                user_id=user.id,
                pc_id=pc.id if pc else None,
                amount_kzt=cashback_kzt,
                type="CASHBACK",
                description=f"{tier_info.tier} Loyalty Cashback (+{tier_info.cashback_pct}%)",
                status="SUCCEEDED",
            )
        )
    await record_audit(
        session,
        "KASPI_QR_TOPUP",
        user.username or user.phone,
        f"+{amount_kzt}₸ (+{cashback_kzt}₸ cashback) on {pc_id}",
        actor=user.username or "Player",
    )
    await session.commit()

    ws_payload = {
        "balance": user.balance_kzt,
        "added_kzt": total_credit,
        "method": "KASPI QR",
    }
    sent = await manager.send_command(pc_id, "BALANCE_UPDATE", ws_payload)
    if not sent and pc:
        await manager.send_command(str(pc.id), "BALANCE_UPDATE", ws_payload)

    return {
        "ok": True,
        "detail": (
            f"Kaspi QR paid! +{amount_kzt:,} ₸"
            + (f" (+{cashback_kzt:,} ₸ {tier_info.tier} cashback)" if cashback_kzt > 0 else "")
        ),
        "data": {
            "invoice_id": invoice_id,
            "balance_kzt": user.balance_kzt,
            "amount_kzt": amount_kzt,
            "cashback_kzt": cashback_kzt,
            "total_credit_kzt": total_credit,
        },
    }


# ------------------------------------------------------------------
# 4. Kazakhstan 22:00 Minor Curfew Compliance & Birth Date Update
# ------------------------------------------------------------------


@admin_v2_router.patch("/users/{user_id}/birth-date")
async def update_user_birth_date(
    user_id: str, body: BirthDateUpdateRequest, session: SessionDep
) -> dict[str, Any]:
    try:
        user = await session.get(User, uuid.UUID(user_id))
    except Exception:
        user = None
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.birth_date = body.birth_date
    await record_audit(
        session,
        "USER_BIRTHDATE_SET",
        user.username or user.phone,
        f"birth_date={body.birth_date.isoformat() if body.birth_date else 'cleared'}",
    )
    await session.commit()
    return {
        "ok": True,
        "birth_date": user.birth_date.isoformat() if user.birth_date else None,
    }


@admin_v2_router.get("/compliance/minors")
async def get_minor_curfew_status(
    session: SessionDep,
    settings: SettingsDep,
) -> dict[str, Any]:
    """Check Kazakhstan 22:00-06:00 minor curfew status and any seated underage players."""
    club = await session.scalar(select(Club).limit(1))
    tz_name = club.timezone if club else DEFAULT_TIMEZONE
    club_tz = ZoneInfo(tz_name)
    now_utc = datetime.now(UTC)
    now_local = now_utc.astimezone(club_tz)
    curfew_active = (
        now_local.time() >= settings.night_start or now_local.time() < settings.night_end
    )

    users_with_dob = (await session.scalars(select(User).where(User.birth_date.is_not(None)))).all()
    seated_pcs = (await session.scalars(select(Pc).where(Pc.current_user_id.is_not(None)))).all()
    pc_by_user = {p.current_user_id: p for p in seated_pcs}

    minors: list[dict[str, Any]] = []
    seated_minors: list[dict[str, Any]] = []
    for u in users_with_dob:
        if u.birth_date and is_minor_at(
            u.birth_date, now_utc, club_tz, adult_age=settings.adult_age
        ):
            pc = pc_by_user.get(u.id)
            can_play = can_play_at(
                u.birth_date,
                now_utc,
                club_tz,
                adult_age=settings.adult_age,
                night_start=settings.night_start,
                night_end=settings.night_end,
            )
            entry = {
                "user_id": str(u.id),
                "username": u.username or u.phone,
                "birth_date": u.birth_date.isoformat(),
                "can_play_now": can_play,
                "pc_label": pc.label if pc else None,
                "pc_id": (
                    f"pc-{int(''.join(filter(str.isdigit, pc.label)) or 1):03d}" if pc else None
                ),
            }
            minors.append(entry)
            if pc:
                seated_minors.append(entry)

    return {
        "timezone": tz_name,
        "club_local_time": now_local.strftime("%H:%M:%S"),
        "curfew_window": (
            f"{settings.night_start.strftime('%H:%M')} - {settings.night_end.strftime('%H:%M')}"
        ),
        "curfew_active": curfew_active,
        "total_registered_minors": len(minors),
        "seated_minors": seated_minors,
        "minors": minors,
    }


@admin_v2_router.post("/compliance/enforce-curfew")
async def enforce_minor_curfew(
    session: SessionDep,
    settings: SettingsDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Lock all stations currently occupied by minors and send legal curfew notice."""
    status = await get_minor_curfew_status(session, settings)
    locked_labels: list[str] = []
    now_utc = datetime.now(UTC)

    for m in status["seated_minors"]:
        pc_id = m["pc_id"]
        pc = await _resolve_pc(session, pc_id)
        if pc:
            active_sessions = (
                await session.scalars(
                    select(GamingSession).where(
                        GamingSession.pc_id == pc.id,
                        GamingSession.status.in_([SessionStatus.ACTIVE, SessionStatus.PAUSED]),
                    )
                )
            ).all()
            for s in active_sessions:
                s.status = SessionStatus.COMPLETED
                s.remaining_seconds = 0
                s.end_time = now_utc
            pc.session_status = "FREE"
            pc.current_user_id = None
            pc.remaining_seconds = 0
            pc.current_game = None
        await manager.send_command(
            pc_id,
            "BROADCAST_POPUP",
            {
                "title": "🛡️ KZ 22:00 CURFEW COMPLIANCE",
                "message": (
                    "Under Kazakhstan law, minors (<18) cannot play between 22:00 and 06:00. "
                    "Your station is being locked automatically."
                ),
            },
        )
        await manager.send_command(pc_id, "LOCK")
        manager.update_telemetry(
            pc_id,
            {"status": "FREE", "current_user": None, "remaining_seconds": 0, "is_paused": False},
        )
        locked_labels.append(m["pc_label"] or pc_id)

    await record_audit(
        session,
        "CURFEW_ENFORCED",
        ", ".join(locked_labels) if locked_labels else "No minors seated",
        f"Locked {len(locked_labels)} minor station(s)",
    )
    await session.commit()
    return {
        "ok": True,
        "locked_count": len(locked_labels),
        "locked_stations": locked_labels,
        "detail": (
            f"Curfew enforced: locked {len(locked_labels)} station(s)."
            if locked_labels
            else "Curfew check complete: 0 underage players currently seated."
        ),
    }


# ------------------------------------------------------------------
# 5. Esports Tournaments & Single-Elimination Brackets
# ------------------------------------------------------------------


@public_v2_router.get("/tournaments")
async def list_tournaments(session: SessionDep) -> list[dict[str, Any]]:
    tourns = (
        await session.scalars(select(Tournament).order_by(Tournament.created_at.desc()).limit(25))
    ).all()
    entries = (
        await session.scalars(select(TournamentEntry).order_by(TournamentEntry.seed.asc()))
    ).all()
    by_tourn: dict[uuid.UUID, list[dict[str, Any]]] = {}
    for e in entries:
        by_tourn.setdefault(e.tournament_id, []).append(
            {
                "id": str(e.id),
                "team_name": e.team_name,
                "captain_username": e.captain_username,
                "seed": e.seed,
            }
        )

    return [
        {
            "id": str(t.id),
            "name": t.name,
            "game": t.game,
            "format": t.format,
            "entry_fee_kzt": t.entry_fee_kzt,
            "prize_pool_kzt": t.prize_pool_kzt,
            "max_teams": t.max_teams,
            "status": t.status,
            "champion": t.champion,
            "entries": by_tourn.get(t.id, []),
            "bracket": t.bracket_json or [],
            "created_at": t.created_at.isoformat() if t.created_at else None,
        }
        for t in tourns
    ]


@admin_v2_router.post("/tournaments", status_code=201)
async def create_tournament(body: TournamentCreateRequest, session: SessionDep) -> dict[str, Any]:
    tourn = Tournament(
        name=body.name.strip(),
        game=body.game.strip(),
        format=body.format.strip(),
        entry_fee_kzt=body.entry_fee_kzt,
        prize_pool_kzt=body.prize_pool_kzt,
        max_teams=body.max_teams,
        status="REGISTRATION",
        bracket_json=[],
    )
    session.add(tourn)
    await record_audit(
        session,
        "TOURNAMENT_CREATED",
        tourn.name,
        f"{tourn.game} {tourn.format}, prize={tourn.prize_pool_kzt}₸",
    )
    await session.commit()
    return {"ok": True, "id": str(tourn.id), "name": tourn.name, "status": tourn.status}


@public_v2_router.post("/tournaments/{tournament_id}/register")
async def register_tournament_team(
    tournament_id: str,
    body: TournamentRegisterRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    try:
        tourn = await session.get(Tournament, uuid.UUID(tournament_id))
    except Exception:
        tourn = None
    if not tourn:
        raise HTTPException(status_code=404, detail="Tournament not found")
    if tourn.status != "REGISTRATION":
        raise HTTPException(status_code=400, detail="Tournament registration is closed.")

    existing_entries = (
        await session.scalars(
            select(TournamentEntry).where(TournamentEntry.tournament_id == tourn.id)
        )
    ).all()
    if len(existing_entries) >= tourn.max_teams:
        raise HTTPException(status_code=400, detail="Tournament is full.")
    if any(e.team_name.lower() == body.team_name.strip().lower() for e in existing_entries):
        raise HTTPException(status_code=409, detail="Team name already registered.")

    # Deduct entry fee from captain wallet if entry_fee_kzt > 0
    user = await session.scalar(
        select(User).where(User.username == body.captain_username.strip()).limit(1)
    )
    if tourn.entry_fee_kzt > 0:
        if not user:
            raise HTTPException(status_code=404, detail="Captain user account not found.")
        if user.balance_kzt < tourn.entry_fee_kzt and user.role != "admin":
            raise HTTPException(
                status_code=402,
                detail=(
                    f"Insufficient balance for tournament entry fee "
                    f"({tourn.entry_fee_kzt:,} ₸)."
                ),
            )
        user.balance_kzt -= tourn.entry_fee_kzt
        session.add(
            Transaction(
                user_id=user.id,
                amount_kzt=-tourn.entry_fee_kzt,
                type="TOURNAMENT",
                description=f"Entry fee: {tourn.name} ({body.team_name.strip()})",
                status="SUCCEEDED",
            )
        )

    entry = TournamentEntry(
        tournament_id=tourn.id,
        team_name=body.team_name.strip(),
        captain_username=body.captain_username.strip(),
        seed=len(existing_entries) + 1,
    )
    session.add(entry)
    await record_audit(
        session,
        "TOURNAMENT_REGISTER",
        tourn.name,
        f"Team '{entry.team_name}' (captain @{entry.captain_username})",
        actor=entry.captain_username,
    )
    await session.commit()

    if user and tourn.entry_fee_kzt > 0:
        seated_pcs = (await session.scalars(select(Pc).where(Pc.current_user_id == user.id))).all()
        for spc in seated_pcs:
            canonical = f"pc-{int(''.join(filter(str.isdigit, spc.label)) or 1):03d}"
            await manager.send_command(canonical, "BALANCE_UPDATE", {"balance": user.balance_kzt})

    return {
        "ok": True,
        "detail": f"Team '{entry.team_name}' registered in {tourn.name}!",
        "data": {
            "entry_id": str(entry.id),
            "balance_kzt": user.balance_kzt if user else None,
        },
    }


@admin_v2_router.post("/tournaments/{tournament_id}/start")
async def start_tournament(tournament_id: str, session: SessionDep) -> dict[str, Any]:
    try:
        tourn = await session.get(Tournament, uuid.UUID(tournament_id))
    except Exception:
        tourn = None
    if not tourn:
        raise HTTPException(status_code=404, detail="Tournament not found")

    entries = (
        await session.scalars(
            select(TournamentEntry)
            .where(TournamentEntry.tournament_id == tourn.id)
            .order_by(TournamentEntry.seed.asc())
        )
    ).all()
    if len(entries) < 2:
        raise HTTPException(status_code=400, detail="Need at least 2 registered teams to start.")

    bracket = build_single_elimination_bracket([e.team_name for e in entries])
    tourn.bracket_json = bracket
    tourn.status = "LIVE"
    tourn.starts_at = datetime.now(UTC)
    await record_audit(
        session, "TOURNAMENT_STARTED", tourn.name, f"Generated bracket for {len(entries)} teams"
    )
    await session.commit()
    return {"ok": True, "status": tourn.status, "bracket": bracket}


@admin_v2_router.post("/tournaments/{tournament_id}/advance")
async def advance_tournament_match(
    tournament_id: str,
    body: AdvanceMatchRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    try:
        tourn = await session.get(Tournament, uuid.UUID(tournament_id))
    except Exception:
        tourn = None
    if not tourn:
        raise HTTPException(status_code=404, detail="Tournament not found")
    if tourn.status != "LIVE":
        raise HTTPException(status_code=400, detail="Tournament is not currently LIVE.")

    try:
        updated_bracket, champion = advance_bracket_winner(
            tourn.bracket_json or [], body.match_id, body.winner
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    tourn.bracket_json = updated_bracket
    if champion:
        tourn.champion = champion
        tourn.status = "COMPLETED"
        await manager.broadcast_command(
            "BROADCAST_POPUP",
            {
                "title": f"🏆 CHAMPION CROWNED — {tourn.name}",
                "message": (
                    f"Congratulations to {champion} for winning {tourn.name} "
                    f"({tourn.prize_pool_kzt:,} ₸ prize pool)!"
                ),
            },
        )
    await record_audit(
        session,
        "TOURNAMENT_ADVANCE",
        tourn.name,
        f"Match {body.match_id} winner: {body.winner}" + (" (CHAMPION)" if champion else ""),
    )
    await session.commit()
    return {
        "ok": True,
        "status": tourn.status,
        "champion": tourn.champion,
        "bracket": updated_bracket,
    }


@admin_v2_router.delete("/tournaments/{tournament_id}")
async def delete_tournament(tournament_id: str, session: SessionDep) -> dict[str, Any]:
    try:
        tourn = await session.get(Tournament, uuid.UUID(tournament_id))
    except Exception:
        tourn = None
    if not tourn:
        raise HTTPException(status_code=404, detail="Tournament not found")
    name = tourn.name
    await session.delete(tourn)
    await record_audit(session, "TOURNAMENT_DELETED", name, "Removed by admin")
    await session.commit()
    return {"ok": True, "detail": f"Tournament '{name}' deleted"}


# ------------------------------------------------------------------
# 6. Audit Log & Bulk Arena Actions
# ------------------------------------------------------------------


@admin_v2_router.get("/audit-logs")
async def list_audit_logs(session: SessionDep) -> list[dict[str, Any]]:
    logs = (
        await session.scalars(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(100))
    ).all()
    return [
        {
            "id": str(entry.id),
            "actor": entry.actor,
            "action": entry.action,
            "target": entry.target,
            "details": entry.details,
            "created_at": entry.created_at.isoformat() if entry.created_at else None,
        }
        for entry in logs
    ]


@admin_v2_router.post("/bulk/wake-offline")
async def bulk_wake_offline_pcs(
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Send Wake-on-LAN magic packets to all offline PCs that have a recorded MAC address."""
    states = manager.get_all_states()
    woken: list[str] = []
    for pc_id, st in states.items():
        if (
            not st.get("online")
            and st.get("mac_address")
            and manager.send_wake_on_lan(st["mac_address"])
        ):
            woken.append(pc_id)
    await record_audit(
        session, "BULK_WAKE_LAN", "Offline Fleet", f"Sent WoL packets to {len(woken)} station(s)"
    )
    await session.commit()
    return {
        "ok": True,
        "woken_count": len(woken),
        "stations": woken,
        "detail": f"Dispatched Wake-on-LAN to {len(woken)} offline station(s).",
    }


@admin_v2_router.post("/bulk/lock-all")
async def bulk_lock_all_pcs(
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Emergency / Closing-Time Lock All active gaming stations."""
    now_utc = datetime.now(UTC)
    active_sessions = (
        await session.scalars(
            select(GamingSession).where(
                GamingSession.status.in_([SessionStatus.ACTIVE, SessionStatus.PAUSED])
            )
        )
    ).all()
    for s in active_sessions:
        s.status = SessionStatus.COMPLETED
        s.remaining_seconds = 0
        s.end_time = now_utc

    busy_pcs = (await session.scalars(select(Pc).where(Pc.session_status == "BUSY"))).all()
    for pc in busy_pcs:
        pc.session_status = "FREE"
        pc.current_user_id = None
        pc.remaining_seconds = 0
        pc.current_game = None

    dispatched = await manager.broadcast_command("LOCK")
    for pc_id in list(manager.get_all_states().keys()):
        manager.update_telemetry(
            pc_id,
            {"status": "FREE", "current_user": None, "remaining_seconds": 0, "is_paused": False},
        )
    await record_audit(
        session,
        "BULK_LOCK_ALL",
        "All Stations",
        f"Closed {len(active_sessions)} sessions, dispatched LOCK to {dispatched} connected PC(s)",
    )
    await session.commit()
    return {
        "ok": True,
        "closed_sessions": len(active_sessions),
        "dispatched": dispatched,
        "detail": f"All stations locked ({len(active_sessions)} sessions closed).",
    }


@admin_v2_router.post("/verify-pin")
async def verify_cashier_pin(
    body: VerifyPinRequest,
    session: SessionDep,
    settings: SettingsDep,
) -> dict[str, Any]:
    """Verify Technician / Cashier Desk PIN against configured pin or active admin accounts."""
    pin = body.pin.strip()
    authorized = False
    if settings.cashier_pin and hmac.compare_digest(pin, settings.cashier_pin):
        authorized = True
    else:
        admins = (
            await session.scalars(
                select(User).where(User.role == "admin", User.is_blocked == False)  # noqa: E712
            )
        ).all()
        for adm in admins:
            if adm.password_hash and verify_password(adm.password_hash, pin):
                authorized = True
                break

    if not authorized:
        await record_audit(
            session, "CASHIER_PIN_FAILED", "Cashier Desk", "Rejected PIN verification attempt"
        )
        await session.commit()
        raise HTTPException(status_code=401, detail="Invalid Cashier / Technician PIN.")

    await record_audit(
        session, "CASHIER_DESK_UNLOCK", "Cashier Desk", "Verified Technician/Cashier PIN"
    )
    await session.commit()
    return {"ok": True, "role": "admin", "detail": "Authorized"}


@public_v2_router.get("/system/security-status")
async def get_security_status(
    session: SessionDep,
    settings: SettingsDep,
) -> dict[str, Any]:
    """Return live backend security posture and audit telemetry count."""
    audit_count = (await session.scalar(select(func.count(AuditLog.id)))) or 0
    return {
        "environment": settings.environment,
        "version": "4.7.0",
        "security_headers": True,
        "rate_limiter": settings.environment != "test",
        "admin_token_enforced": bool(settings.admin_api_key),
        "ws_strict_token": settings.environment == "prod",
        "curfew_shield": True,
        "audit_events_count": int(audit_count),
    }


# ------------------------------------------------------------------
# 7. Arena v2.5: Hall of Fame Leaderboard, Live Board, Tickets & CSV
# ------------------------------------------------------------------


@public_v2_router.get("/leaderboard")
async def get_club_leaderboard(session: SessionDep) -> dict[str, Any]:
    """Return top club players ranked by lifetime spend & sessions with earned badges."""
    users = (
        await session.scalars(select(User).where(User.role != "admin", User.is_blocked == False))  # noqa: E712
    ).all()
    dep_rows = (
        await session.execute(
            select(Transaction.user_id, func.coalesce(func.sum(Transaction.amount_kzt), 0))
            .where(Transaction.type == "DEPOSIT", Transaction.amount_kzt > 0)
            .group_by(Transaction.user_id)
        )
    ).all()
    dep_map = {uid: int(total) for uid, total in dep_rows}

    sess_rows = (
        await session.execute(
            select(GamingSession.user_id, func.count(GamingSession.id)).group_by(
                GamingSession.user_id
            )
        )
    ).all()
    sess_map = {uid: int(cnt) for uid, cnt in sess_rows}

    champions = set(
        (
            await session.scalars(
                select(Tournament.champion).where(Tournament.champion.is_not(None))
            )
        ).all()
    )
    champ_captains = set(
        (
            await session.scalars(
                select(TournamentEntry.captain_username).where(
                    TournamentEntry.team_name.in_(champions)
                )
            )
        ).all()
    ) if champions else set()

    entries: list[dict[str, Any]] = []
    for u in users:
        uname = u.username or u.phone
        spend = dep_map.get(u.id, 0)
        sessions = sess_map.get(u.id, 0)
        tier = compute_loyalty_tier(spend)
        badges: list[str] = []
        if tier.tier == "Immortal VIP":
            badges.append("👑 VIP Legend")
        elif tier.tier == "Gold":
            badges.append("🥇 Gold Grinder")
        elif tier.tier == "Silver":
            badges.append("🥈 Silver Regular")
        if sessions >= 5:
            badges.append("🎮 Arena Veteran")
        if uname in champ_captains:
            badges.append("🏆 Cup Champion")

        score = spend + sessions * 250
        entries.append(
            {
                "username": uname,
                "tier": tier.tier,
                "cashback_pct": tier.cashback_pct,
                "badge_color": tier.badge_color,
                "lifetime_spend_kzt": spend,
                "total_sessions": sessions,
                "badges": badges,
                "score": score,
            }
        )

    entries.sort(key=lambda r: (r["score"], r["lifetime_spend_kzt"]), reverse=True)
    for idx, row in enumerate(entries[:15], start=1):
        row["rank"] = idx

    total_pcs = (await session.scalar(select(func.count(Pc.id)))) or 0
    busy_pcs = (
        await session.scalar(select(func.count(Pc.id)).where(Pc.session_status == "BUSY"))
    ) or 0
    return {
        "players": entries[:15],
        "summary": {
            "total_pcs": int(total_pcs),
            "active_sessions": int(busy_pcs),
            "free_pcs": max(0, int(total_pcs) - int(busy_pcs)),
            "total_members": len(users),
        },
    }


@public_v2_router.get("/arena/live-board")
async def get_public_live_board(
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Return privacy-safe live station availability and zone counts for lobby TV display."""
    pcs = (await session.scalars(select(Pc))).all()
    all_states = manager.get_all_states()

    stations: list[dict[str, Any]] = []
    free_count = 0
    busy_count = 0
    for pc in pcs:
        digits = "".join(filter(str.isdigit, pc.label))
        canonical = f"pc-{int(digits):03d}" if digits else pc.label.lower()
        tel = all_states.get(canonical, {})
        online = bool(tel.get("online", False))
        raw_status = str(tel.get("status") or pc.session_status or "FREE").upper()
        if raw_status == "LOCKED":
            raw_status = "FREE"
        if pc.session_status == "BUSY":
            status = "BUSY"
        elif online and raw_status in ("FREE", "BUSY", "PAUSED", "ALERT", "RESERVED"):
            status = raw_status
        elif not online:
            status = "OFFLINE"
        else:
            status = "FREE"

        if status in ("BUSY", "PAUSED"):
            busy_count += 1
        elif status == "FREE":
            free_count += 1

        is_vip = "vip" in (pc.label or "").lower() or (digits and int(digits) > 8)
        zone_name = "VIP" if is_vip else "Standard"
        stations.append(
            {
                "pc_id": canonical,
                "label": pc.label,
                "zone": zone_name,
                "status": status,
                "current_game": tel.get("active_game") or pc.current_game,
                "remaining_seconds": int(tel.get("remaining_seconds") or pc.remaining_seconds or 0),
                "online": online,
            }
        )

    stations.sort(key=lambda s: int("".join(filter(str.isdigit, s["label"])) or 0))
    open_squads_count = (
        await session.scalar(select(func.count(SquadPost.id)).where(SquadPost.status == "OPEN"))
    ) or 0
    return {
        "total_pcs": len(stations),
        "free_pcs": free_count,
        "busy_pcs": busy_count,
        "stations": stations,
        "tv_banner": dict(_TV_BANNER_STATE),
        "happy_hour": dict(_HAPPY_HOUR_STATE),
        "open_squads_count": int(open_squads_count),
    }


@public_v2_router.post("/pc/{pc_id}/report-issue", status_code=201)
async def report_station_issue(
    pc_id: str,
    body: ReportIssueRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Create a tracked hardware/peripheral maintenance ticket from a gaming station."""
    pc = await _resolve_pc(session, pc_id)
    digits = "".join(filter(str.isdigit, pc.label if pc else pc_id))
    canonical = f"pc-{int(digits):03d}" if digits else pc_id
    label = pc.label if pc else f"PC #{int(digits)}" if digits else pc_id
    prio = body.priority.upper() if body.priority.upper() in ("LOW", "MEDIUM", "HIGH") else "MEDIUM"

    ticket = MaintenanceTicket(
        pc_id=canonical,
        pc_label=label,
        reported_by=body.reported_by.strip(),
        category=body.category.strip(),
        description=body.description.strip(),
        priority=prio,
        status="OPEN",
    )
    session.add(ticket)
    manager.set_alert(canonical, f"[{prio} • {ticket.category}] {ticket.description}")
    await record_audit(
        session,
        "TICKET_CREATED",
        label,
        f"[{prio}] {ticket.category}: {ticket.description[:120]}",
        actor=ticket.reported_by,
    )
    await session.commit()
    return {
        "ok": True,
        "detail": f"Maintenance ticket logged for {label}. Technician notified!",
        "ticket": {
            "id": str(ticket.id),
            "pc_id": ticket.pc_id,
            "pc_label": ticket.pc_label,
            "category": ticket.category,
            "priority": ticket.priority,
            "status": ticket.status,
            "description": ticket.description,
        },
    }


@admin_v2_router.get("/tickets")
async def list_maintenance_tickets(session: SessionDep) -> list[dict[str, Any]]:
    """List hardware/peripheral maintenance tickets (newest first)."""
    rows = (
        await session.scalars(
            select(MaintenanceTicket).order_by(MaintenanceTicket.created_at.desc()).limit(100)
        )
    ).all()
    order_weight = {"OPEN": 0, "IN_PROGRESS": 1, "RESOLVED": 2}
    rows_sorted = sorted(rows, key=lambda t: order_weight.get(t.status, 3))
    return [
        {
            "id": str(t.id),
            "pc_id": t.pc_id,
            "pc_label": t.pc_label,
            "reported_by": t.reported_by,
            "category": t.category,
            "description": t.description,
            "priority": t.priority,
            "status": t.status,
            "resolution_note": t.resolution_note,
            "created_at": t.created_at.isoformat() if t.created_at else None,
            "resolved_at": t.resolved_at.isoformat() if t.resolved_at else None,
        }
        for t in rows_sorted
    ]


@admin_v2_router.patch("/tickets/{ticket_id}")
async def update_maintenance_ticket(
    ticket_id: str,
    body: TicketUpdateRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Advance or resolve a hardware maintenance ticket."""
    try:
        ticket = await session.get(MaintenanceTicket, uuid.UUID(ticket_id))
    except Exception:
        ticket = None
    if not ticket:
        raise HTTPException(status_code=404, detail="Maintenance ticket not found")

    next_status = body.status.upper()
    if next_status not in ("OPEN", "IN_PROGRESS", "RESOLVED"):
        raise HTTPException(status_code=400, detail="Status must be OPEN, IN_PROGRESS, or RESOLVED")

    ticket.status = next_status
    if body.resolution_note is not None:
        ticket.resolution_note = body.resolution_note.strip()
    if next_status == "RESOLVED":
        ticket.resolved_at = datetime.now(UTC)
        manager.clear_alert(ticket.pc_id)

    note_suffix = f" ({ticket.resolution_note})" if ticket.resolution_note else ""
    await record_audit(
        session,
        "TICKET_UPDATED",
        ticket.pc_label,
        f"Ticket -> {next_status}{note_suffix}",
    )
    await session.commit()
    return {
        "ok": True,
        "id": str(ticket.id),
        "status": ticket.status,
        "detail": f"Ticket on {ticket.pc_label} marked {ticket.status}",
    }


@admin_v2_router.get("/reports/export-csv")
async def export_financial_ledger_csv(session: SessionDep) -> Response:
    """Export financial transactions ledger as an Excel-ready UTF-8 BOM CSV file."""
    rows = (
        await session.execute(
            select(Transaction, User.username)
            .join(User, Transaction.user_id == User.id)
            .order_by(Transaction.created_at.desc())
            .limit(2000)
        )
    ).all()

    buf = io.StringIO()
    buf.write("\ufeff")
    writer = csv.writer(buf)
    writer.writerow(["Timestamp (UTC)", "Player", "Type", "Amount (KZT)", "Description", "Status"])
    for tx, uname in rows:
        writer.writerow(
            [
                tx.created_at.isoformat() if tx.created_at else "",
                uname or str(tx.user_id),
                tx.type,
                tx.amount_kzt,
                tx.description,
                tx.status,
            ]
        )

    return Response(
        content=buf.getvalue().encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="arena-financial-ledger.csv"',
        },
    )


# ------------------------------------------------------------------
# 8. Arena v2.6: Itemized Session Receipt & Bulk Zone Bonus Time
# ------------------------------------------------------------------


@public_v2_router.get("/pc/{pc_id}/active-receipt")
async def get_pc_active_receipt(
    pc_id: str,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Return itemized active session receipt (tariff, bar orders, wallet & loyalty tier)."""
    db_pc = await _resolve_pc(session, pc_id)
    if not db_pc:
        raise HTTPException(status_code=404, detail="PC station not found")

    active_sess = await session.scalar(
        select(GamingSession)
        .where(
            GamingSession.pc_id == db_pc.id,
            GamingSession.status.in_([SessionStatus.ACTIVE, SessionStatus.PAUSED]),
        )
        .order_by(GamingSession.start_time.desc())
    )

    telemetry = manager.get_all_states().get(pc_id, {})
    username = telemetry.get("current_user")
    user_obj = None
    if active_sess:
        user_obj = await session.get(User, active_sess.user_id)
        if user_obj:
            username = user_obj.username
    elif username:
        user_obj = await session.scalar(select(User).where(User.username == username))

    since_cutoff = (
        active_sess.start_time
        if active_sess and active_sess.start_time
        else datetime.now(UTC) - timedelta(hours=4)
    )
    if since_cutoff.tzinfo is None:
        since_cutoff = since_cutoff.replace(tzinfo=UTC)
    order_cutoff = since_cutoff - timedelta(seconds=60)

    orders = (
        await session.scalars(
            select(SnackOrder)
            .where(
                SnackOrder.pc_id.in_([pc_id, str(db_pc.id), db_pc.label]),
                SnackOrder.created_at >= order_cutoff,
            )
            .order_by(SnackOrder.created_at.desc())
            .limit(25)
        )
    ).all()

    bar_items = [
        {
            "id": str(o.id),
            "description": o.description,
            "amount_kzt": int(o.amount_kzt),
            "status": o.status,
            "created_at": o.created_at.isoformat() if o.created_at else None,
        }
        for o in orders
        if o.status != "CANCELLED"
    ]
    bar_total_kzt = sum(item["amount_kzt"] for item in bar_items)

    session_cost_kzt = 0
    if active_sess and active_sess.tariff:
        session_cost_kzt = int(active_sess.tariff.price_kzt)
    elif user_obj:
        session_tx = await session.scalar(
            select(func.coalesce(func.sum(func.abs(Transaction.amount_kzt)), 0)).where(
                Transaction.user_id == user_obj.id,
                Transaction.pc_id == db_pc.id,
                Transaction.type == "SESSION",
                Transaction.created_at >= since_cutoff,
            )
        )
        session_cost_kzt = int(session_tx or 0)

    loyalty_tier = "Guest"
    cashback_pct = 0
    balance_kzt = 0
    if user_obj:
        spend = await get_user_lifetime_spend(session, user_obj.id)
        tier_info = compute_loyalty_tier(spend)
        loyalty_tier = tier_info.tier
        cashback_pct = tier_info.cashback_pct
        balance_kzt = int(user_obj.balance_kzt or 0)

    rem_seconds = int(
        active_sess.remaining_seconds
        if active_sess
        else telemetry.get("remaining_seconds", 0)
    )
    sess_status = (
        active_sess.status
        if active_sess
        else telemetry.get("status", db_pc.session_status or "FREE")
    )

    return {
        "pc_id": pc_id,
        "pc_label": db_pc.label,
        "username": username or "guest",
        "session_id": str(active_sess.id) if active_sess else None,
        "started_at": active_sess.start_time.isoformat()
        if active_sess and active_sess.start_time
        else None,
        "remaining_seconds": rem_seconds,
        "status": sess_status,
        "loyalty_tier": loyalty_tier,
        "cashback_pct": cashback_pct,
        "balance_kzt": balance_kzt,
        "session_cost_kzt": session_cost_kzt,
        "bar_orders": bar_items,
        "bar_total_kzt": bar_total_kzt,
        "total_spent_kzt": session_cost_kzt + bar_total_kzt,
        "generated_at": datetime.now(UTC).isoformat(),
    }


class BulkExtendZoneRequest(BaseModel):
    zone: str = Field(default="ALL")
    minutes: int = Field(ge=1, le=180, default=15)
    reason: str = Field(default="Arena Bonus Compensation", max_length=200)


@admin_v2_router.post("/pcs/bulk-extend")
async def bulk_extend_zone_sessions(
    body: BulkExtendZoneRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Grant complimentary bonus minutes across ALL, Standard, or VIP active sessions."""
    zone_filter = body.zone.strip().upper()
    if zone_filter not in ("ALL", "STANDARD", "VIP"):
        raise HTTPException(status_code=400, detail="zone must be ALL, Standard, or VIP")

    added_seconds = body.minutes * 60
    rows = (
        await session.execute(
            select(GamingSession, Pc)
            .join(Pc, GamingSession.pc_id == Pc.id)
            .where(GamingSession.status.in_([SessionStatus.ACTIVE, SessionStatus.PAUSED]))
        )
    ).all()

    affected_pcs: list[str] = []
    for sess_row, pc_row in rows:
        digits = "".join(ch for ch in (pc_row.label or "") if ch.isdigit())
        is_vip = "vip" in (pc_row.label or "").lower() or (digits and int(digits) > 8)
        pc_zone = "VIP" if is_vip else "STANDARD"
        if zone_filter != "ALL" and pc_zone != zone_filter:
            continue

        sess_row.remaining_seconds = int(sess_row.remaining_seconds or 0) + added_seconds
        canonical_key = f"pc-{int(digits):03d}" if digits else str(pc_row.id)
        manager.update_telemetry(canonical_key, {"remaining_seconds": sess_row.remaining_seconds})
        await manager.send_command(
            canonical_key,
            "EXTEND",
            {"added_seconds": added_seconds, "remaining_seconds": sess_row.remaining_seconds},
        )
        await manager.send_command(
            canonical_key,
            "BROADCAST",
            {
                "title": f"+{body.minutes} MIN BONUS TIME",
                "message": body.reason,
            },
        )
        affected_pcs.append(pc_row.label)

    await record_audit(
        session,
        "BULK_COMPENSATION_EXTEND",
        f"ZONE:{zone_filter}",
        f"+{body.minutes}m across {len(affected_pcs)} station(s): {body.reason}",
    )
    await session.commit()
    return {
        "ok": True,
        "zone": zone_filter,
        "added_seconds": added_seconds,
        "affected_count": len(affected_pcs),
        "affected_pcs": affected_pcs,
        "detail": (
            f"Granted +{body.minutes}m to {len(affected_pcs)} active {zone_filter} station(s)"
        ),
    }


# ------------------------------------------------------------------
# 9. Arena v2.7: LAN Squad Finder (LFG), Self Seat Switch & Handover
# ------------------------------------------------------------------


def _serialize_squad(post: SquadPost) -> dict[str, Any]:
    members = list(post.members_json or [])
    return {
        "id": str(post.id),
        "creator_username": post.creator_username,
        "pc_label": post.pc_label,
        "game": post.game,
        "slots_needed": int(post.slots_needed),
        "rank_note": post.rank_note,
        "members": members,
        "status": post.status,
        "created_at": post.created_at.isoformat() if post.created_at else None,
    }


class SquadCreateRequest(BaseModel):
    creator_username: str = Field(min_length=1, max_length=80)
    pc_label: str = Field(default="PC #1", max_length=60)
    game: str = Field(default="Counter-Strike 2", max_length=60)
    slots_needed: int = Field(ge=2, le=5, default=5)
    rank_note: str = Field(default="Premier / Chill Queue", max_length=120)


class SquadJoinRequest(BaseModel):
    username: str = Field(min_length=1, max_length=80)


@public_v2_router.get("/lfg")
async def list_squad_posts(session: SessionDep) -> list[dict[str, Any]]:
    """List open and full LAN Squad Finder (LFG) posts across the club."""
    posts = (
        await session.scalars(
            select(SquadPost)
            .where(SquadPost.status != "CLOSED")
            .order_by(SquadPost.created_at.desc())
            .limit(40)
        )
    ).all()
    return [_serialize_squad(p) for p in posts]


@public_v2_router.post("/lfg", status_code=201)
async def create_squad_post(
    body: SquadCreateRequest,
    session: SessionDep,
) -> dict[str, Any]:
    """Create a new LAN Squad Finder lobby post from a gaming station."""
    creator = body.creator_username.strip()
    post = SquadPost(
        creator_username=creator,
        pc_label=body.pc_label.strip(),
        game=body.game.strip(),
        slots_needed=body.slots_needed,
        rank_note=body.rank_note.strip() or "Open Queue",
        members_json=[creator],
        status="OPEN",
    )
    session.add(post)
    await session.flush()
    await record_audit(
        session,
        "LFG_POST_CREATED",
        post.pc_label,
        f"@{creator} looking for squad in {post.game} ({post.slots_needed} slots)",
        actor=creator,
    )
    await session.commit()
    return {"ok": True, "post": _serialize_squad(post)}


@public_v2_router.post("/lfg/{post_id}/join")
async def join_squad_post(
    post_id: str,
    body: SquadJoinRequest,
    session: SessionDep,
) -> dict[str, Any]:
    """Join an existing open LAN Squad Finder lobby."""
    try:
        post = await session.get(SquadPost, uuid.UUID(post_id))
    except Exception:
        post = None
    if not post or post.status == "CLOSED":
        raise HTTPException(status_code=404, detail="Squad post not found or closed")

    player = body.username.strip()
    members = list(post.members_json or [])
    if player in members:
        return {"ok": True, "post": _serialize_squad(post), "detail": "Already in squad"}
    if len(members) >= post.slots_needed or post.status == "FULL":
        raise HTTPException(status_code=409, detail="Squad is already full")

    members.append(player)
    post.members_json = members
    if len(members) >= post.slots_needed:
        post.status = "FULL"
    await session.commit()
    return {
        "ok": True,
        "post": _serialize_squad(post),
        "detail": f"@{player} joined @{post.creator_username}'s {post.game} squad!",
    }


@public_v2_router.delete("/lfg/{post_id}")
async def close_squad_post(post_id: str, session: SessionDep) -> dict[str, Any]:
    """Close/remove a LAN Squad Finder post."""
    try:
        post = await session.get(SquadPost, uuid.UUID(post_id))
    except Exception:
        post = None
    if not post:
        raise HTTPException(status_code=404, detail="Squad post not found")
    post.status = "CLOSED"
    await session.commit()
    return {"ok": True, "detail": "Squad post closed"}


class SelfSwitchSeatRequest(BaseModel):
    target_pc_id: str = Field(min_length=1, max_length=64)


def _is_vip_label(label: str | None) -> bool:
    txt = (label or "").lower()
    digits = "".join(ch for ch in txt if ch.isdigit())
    return "vip" in txt or (bool(digits) and int(digits) > 8)


@public_v2_router.post("/pc/{pc_id}/self-switch")
async def self_switch_station(
    pc_id: str,
    body: SelfSwitchSeatRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Allow an active player to transfer themselves to a free station in the same zone."""
    src_pc = await _resolve_pc(session, pc_id)
    dst_pc = await _resolve_pc(session, body.target_pc_id.strip())
    if not src_pc or not dst_pc:
        raise HTTPException(status_code=404, detail="Source or target PC station not found")
    if src_pc.id == dst_pc.id:
        raise HTTPException(status_code=400, detail="Source and target stations must differ")

    active_sess = await session.scalar(
        select(GamingSession)
        .where(
            GamingSession.pc_id == src_pc.id,
            GamingSession.status.in_([SessionStatus.ACTIVE, SessionStatus.PAUSED]),
        )
        .order_by(GamingSession.start_time.desc())
    )
    if not active_sess:
        raise HTTPException(status_code=400, detail="No active session found on source station")

    src_is_vip = _is_vip_label(src_pc.label)
    dst_is_vip = _is_vip_label(dst_pc.label)
    if not src_is_vip and dst_is_vip:
        raise HTTPException(
            status_code=403,
            detail="Upgrading from Standard to VIP zone requires Cashier approval",
        )

    dst_key = body.target_pc_id.strip()
    dst_tel = manager.get_all_states().get(dst_key, {})
    if dst_pc.session_status in ("BUSY", "PAUSED", "RESERVED") or dst_tel.get("status") in (
        "BUSY",
        "PAUSED",
    ):
        raise HTTPException(status_code=409, detail=f"{dst_pc.label} is currently occupied")
    if manager.get_reservation(dst_key):
        raise HTTPException(status_code=409, detail=f"{dst_pc.label} has an active reservation")

    player = await session.get(User, active_sess.user_id)
    uname = player.username if player else "player"
    rem_sec = int(active_sess.remaining_seconds or 0)

    active_sess.pc_id = dst_pc.id
    src_pc.session_status = "FREE"
    src_pc.current_user_id = None
    src_pc.remaining_seconds = 0
    dst_pc.session_status = "BUSY"
    dst_pc.current_user_id = active_sess.user_id
    dst_pc.remaining_seconds = rem_sec

    await record_audit(
        session,
        "PLAYER_SELF_SWITCH",
        f"{src_pc.label} -> {dst_pc.label}",
        f"@{uname} switched seat with {rem_sec // 60}m remaining",
        actor=uname,
    )
    await session.commit()

    await manager.send_command(pc_id, "LOCK")
    await manager.send_command(
        dst_key,
        "UNLOCK",
        {
            "username": uname,
            "remaining_seconds": rem_sec,
            "is_admin": False,
        },
    )
    return {
        "ok": True,
        "from_pc": src_pc.label,
        "to_pc": dst_pc.label,
        "remaining_seconds": rem_sec,
        "detail": f"Switched from {src_pc.label} to {dst_pc.label}",
    }


class ShiftNoteRequest(BaseModel):
    notes: str = Field(min_length=1, max_length=255)
    cashier_name: str = Field(default="Admin Cashier", max_length=100)


@admin_v2_router.patch("/shift/notes")
async def update_active_shift_notes(
    body: ShiftNoteRequest,
    session: SessionDep,
) -> dict[str, Any]:
    """Append or save live Cashier Shift handover notes before Z-Report closure."""
    shift = await session.scalar(
        select(CashierShift).where(CashierShift.is_active == True).limit(1)  # noqa: E712
    )
    if not shift:
        shift = CashierShift(cashier_name=body.cashier_name, is_active=True)
        session.add(shift)
        await session.flush()

    stamp = datetime.now(UTC).strftime("%H:%M")
    entry = f"[{stamp} {body.cashier_name}] {body.notes.strip()}"
    combined = f"{shift.notes} | {entry}" if shift.notes else entry
    shift.notes = combined[-255:]

    await record_audit(
        session,
        "SHIFT_HANDOVER_NOTE",
        shift.cashier_name,
        body.notes.strip()[:200],
        actor=body.cashier_name,
    )
    await session.commit()
    return {"ok": True, "notes": shift.notes, "detail": "Shift handover note saved"}


# ------------------------------------------------------------------
# 10. Arena v2.8: Live Arena Ticker Feed
# ------------------------------------------------------------------


@public_v2_router.get("/arena/ticker")
async def get_arena_live_ticker(
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Return real-time arena ticker items (open squads, active cups, promos, free seats)."""
    items: list[dict[str, str]] = []
    if _HAPPY_HOUR_STATE.get("active"):
        lbl = _HAPPY_HOUR_STATE.get("label", "Happy Hour")
        pct = _HAPPY_HOUR_STATE.get("discount_pct", 20)
        items.append({"tag": "SALE", "text": f"{lbl} (-{pct}% OFF)"})

    pcs = (await session.scalars(select(Pc))).all()
    all_states = manager.get_all_states()
    free_count = 0
    for pc in pcs:
        digits = "".join(ch for ch in (pc.label or "") if ch.isdigit())
        c_key = f"pc-{int(digits):03d}" if digits else str(pc.id)
        tel = all_states.get(c_key) or {}
        st = tel.get("status", pc.session_status or "FREE")
        if st == "FREE":
            free_count += 1
    items.append({"tag": "ARENA", "text": f"{free_count} / {len(pcs)} Gaming Seats Ready Now"})

    squads = (
        await session.scalars(
            select(SquadPost)
            .where(SquadPost.status == "OPEN")
            .order_by(SquadPost.created_at.desc())
            .limit(3)
        )
    ).all()
    for sq in squads:
        m_cnt = len(sq.members_json or [])
        items.append(
            {
                "tag": "LFG",
                "text": (
                    f"{sq.game} ({m_cnt}/{sq.slots_needed}) @ {sq.pc_label} "
                    f"— @{sq.creator_username}"
                ),
            }
        )

    cups = (
        await session.scalars(
            select(Tournament)
            .where(Tournament.status.in_(["REGISTRATION", "LIVE"]))
            .order_by(Tournament.created_at.desc())
            .limit(2)
        )
    ).all()
    for cup in cups:
        items.append(
            {
                "tag": "CUP",
                "text": f"{cup.name} • Prize Pool {cup.prize_pool_kzt:,} KZT ({cup.status})",
            }
        )

    promos = (
        await session.scalars(
            select(PromoCode).where(PromoCode.is_active == True).limit(2)  # noqa: E712
        )
    ).all()
    for pr in promos:
        unit = "KZT" if pr.reward_type == "BONUS_KZT" else "MIN"
        items.append({"tag": "PROMO", "text": f"Use code {pr.code} (+{pr.value} {unit})"})

    return {"version": "2.8.0", "items": items}


# ------------------------------------------------------------------
# 11. Arena v2.9: Executive Owner Digest & Station Health Diagnostics
# ------------------------------------------------------------------


@admin_v2_router.get("/reports/executive-digest")
async def get_executive_owner_digest(
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Return executive summary: loyalty tier distribution, SLA tickets & active games."""
    users = (
        await session.scalars(select(User).where(User.role != "admin"))
    ).all()
    tier_counts = {"Bronze": 0, "Silver": 0, "Gold": 0, "Platinum": 0}
    for u in users:
        spend = await get_user_lifetime_spend(session, u.id)
        tier_name = compute_loyalty_tier(spend).tier
        tier_counts[tier_name] = tier_counts.get(tier_name, 0) + 1

    tickets = (await session.scalars(select(MaintenanceTicket))).all()
    open_cnt = sum(1 for t in tickets if t.status == "OPEN")
    in_prog_cnt = sum(1 for t in tickets if t.status == "IN_PROGRESS")
    resolved_cnt = sum(1 for t in tickets if t.status == "RESOLVED")

    pcs = (await session.scalars(select(Pc))).all()
    states = manager.get_all_states()
    game_counts: dict[str, int] = {}
    busy_cnt = 0
    for pc in pcs:
        digits = "".join(ch for ch in (pc.label or "") if ch.isdigit())
        c_key = f"pc-{int(digits):03d}" if digits else str(pc.id)
        tel = states.get(c_key) or {}
        st = tel.get("status", pc.session_status or "FREE")
        if st in ("BUSY", "PAUSED"):
            busy_cnt += 1
            game = tel.get("active_game") or pc.current_game or "SENET Launcher"
            game_counts[game] = game_counts.get(game, 0) + 1

    top_games = [
        {"game": g, "players": cnt}
        for g, cnt in sorted(game_counts.items(), key=lambda x: x[1], reverse=True)[:5]
    ]

    active_shift = await session.scalar(
        select(CashierShift).where(CashierShift.is_active == True).limit(1)  # noqa: E712
    )
    return {
        "version": "2.9.0",
        "members_total": len(users),
        "loyalty_tiers": tier_counts,
        "maintenance_sla": {
            "open": open_cnt,
            "in_progress": in_prog_cnt,
            "resolved": resolved_cnt,
        },
        "utilization_pct": round((busy_cnt / len(pcs)) * 100) if pcs else 0,
        "top_games": top_games,
        "active_shift_revenue_kzt": int(active_shift.total_revenue_kzt) if active_shift else 0,
        "generated_at": datetime.now(UTC).isoformat(),
    }


@public_v2_router.post("/pc/{pc_id}/diagnostics")
async def run_pc_health_diagnostics(
    pc_id: str,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Evaluate station online state, anti-cheat BIOS posture & load health grade."""
    db_pc = await _resolve_pc(session, pc_id)
    if not db_pc:
        raise HTTPException(status_code=404, detail="PC station not found")

    tel = manager.get_all_states().get(pc_id, {})
    is_online = manager.is_online(pc_id) or manager.is_online(db_pc.label)
    cpu = int(tel.get("cpu_usage", 12))
    ram = int(tel.get("memory_usage", 30))
    gpu = int(tel.get("gpu_usage", 15))
    thermal = bool(cpu >= 95 or ram >= 95 or gpu >= 98)
    sec = tel.get("security") or {
        "secureBoot": "ENABLED",
        "tpmPresent": True,
        "antiCheatReady": True,
    }
    ac_ready = bool(sec.get("antiCheatReady", True))

    if not is_online or thermal:
        grade = "CRITICAL"
    elif not ac_ready or cpu >= 85 or ram >= 88:
        grade = "WARNING"
    else:
        grade = "OPTIMAL"

    await record_audit(
        session,
        "STATION_DIAGNOSTICS",
        db_pc.label,
        f"Health={grade} (CPU={cpu}%, RAM={ram}%, AC={'OK' if ac_ready else 'WARN'})",
    )
    await session.commit()
    return {
        "ok": True,
        "pc_id": pc_id,
        "pc_label": db_pc.label,
        "online": is_online,
        "anti_cheat_ready": ac_ready,
        "cpu_usage": cpu,
        "memory_usage": ram,
        "gpu_usage": gpu,
        "thermal_alert": thermal,
        "health_grade": grade,
        "checked_at": datetime.now(UTC).isoformat(),
    }


@public_v2_router.get("/system/health-matrix")
async def get_system_health_matrix(
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Return cluster-wide Arena OS v3.0 infrastructure health matrix."""
    pcs = (await session.scalars(select(Pc))).all()
    online_pcs = 0
    for pc in pcs:
        digits = "".join(ch for ch in (pc.label or "") if ch.isdigit())
        c_key = f"pc-{int(digits):03d}" if digits else str(pc.id)
        if manager.is_online(c_key) or manager.is_online(pc.label):
            online_pcs += 1

    active_sessions = (
        await session.scalar(
            select(func.count(GamingSession.id)).where(
                GamingSession.status.in_([SessionStatus.ACTIVE, SessionStatus.PAUSED])
            )
        )
    ) or 0
    open_tickets = (
        await session.scalar(
            select(func.count(MaintenanceTicket.id)).where(MaintenanceTicket.status != "RESOLVED")
        )
    ) or 0
    audit_events = (await session.scalar(select(func.count(AuditLog.id)))) or 0

    return {
        "version": "3.0.0",
        "status": "HEALTHY",
        "db_connected": True,
        "uptime_seconds": max(0, int((datetime.now(UTC) - _BOOT_TIME).total_seconds())),
        "total_pcs": len(pcs),
        "online_pcs": online_pcs,
        "active_sessions": int(active_sessions),
        "open_tickets": int(open_tickets),
        "audit_events": int(audit_events),
        "checked_at": datetime.now(UTC).isoformat(),
    }


# ------------------------------------------------------------------
# 12. Arena v3.1: Live Happy Hour Flash Sale & Player Play History
# ------------------------------------------------------------------


class HappyHourRequest(BaseModel):
    active: bool = True
    discount_pct: int = Field(ge=5, le=50, default=20)
    label: str = Field(default="Cyber Flash Happy Hour", min_length=2, max_length=100)


@public_v2_router.get("/arena/happy-hour")
async def get_happy_hour_status() -> dict[str, Any]:
    """Return current club-wide Happy Hour / Flash Sale promotion banner state."""
    return dict(_HAPPY_HOUR_STATE)


@admin_v2_router.post("/happy-hour")
async def update_happy_hour_status(
    body: HappyHourRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Toggle club-wide Happy Hour flash sale banner and notify online kiosks."""
    _HAPPY_HOUR_STATE["active"] = bool(body.active)
    _HAPPY_HOUR_STATE["discount_pct"] = int(body.discount_pct)
    _HAPPY_HOUR_STATE["label"] = body.label.strip()
    _HAPPY_HOUR_STATE["updated_at"] = datetime.now(UTC).isoformat()

    status_word = "ACTIVE" if body.active else "OFF"
    await record_audit(
        session,
        "HAPPY_HOUR_UPDATED",
        "Club Arena",
        f"Happy Hour {status_word}: {body.label.strip()} (-{body.discount_pct}%)",
    )
    await session.commit()

    if body.active:
        await manager.broadcast_command(
            "BROADCAST",
            {
                "title": f"⚡ FLASH SALE (-{body.discount_pct}% OFF)",
                "message": f"{body.label.strip()} is now LIVE at all stations!",
            },
        )
    return {"ok": True, **_HAPPY_HOUR_STATE}


@public_v2_router.get("/players/{username}/history")
async def get_player_play_history(
    username: str,
    session: SessionDep,
) -> dict[str, Any]:
    """Return recent gaming sessions and wallet ledger entries for a club member."""
    user = await session.scalar(select(User).where(User.username == username.strip()))
    if not user:
        raise HTTPException(status_code=404, detail="Player not found")

    sess_rows = (
        await session.execute(
            select(GamingSession, Pc.label)
            .outerjoin(Pc, GamingSession.pc_id == Pc.id)
            .where(GamingSession.user_id == user.id)
            .order_by(GamingSession.start_time.desc())
            .limit(15)
        )
    ).all()
    tx_rows = (
        await session.scalars(
            select(Transaction)
            .where(Transaction.user_id == user.id)
            .order_by(Transaction.created_at.desc())
            .limit(15)
        )
    ).all()
    total_sessions = (
        await session.scalar(
            select(func.count(GamingSession.id)).where(GamingSession.user_id == user.id)
        )
    ) or 0

    return {
        "username": user.username,
        "total_sessions": int(total_sessions),
        "sessions": [
            {
                "id": str(s.id),
                "pc_label": pc_lbl or "PC Station",
                "start_time": s.start_time.isoformat() if s.start_time else None,
                "remaining_seconds": int(s.remaining_seconds or 0),
                "status": s.status,
                "active_game": s.active_game,
            }
            for s, pc_lbl in sess_rows
        ],
        "recent_transactions": [
            {
                "id": str(tx.id),
                "type": tx.type,
                "amount_kzt": int(tx.amount_kzt),
                "description": tx.description,
                "created_at": tx.created_at.isoformat() if tx.created_at else None,
            }
            for tx in tx_rows
        ],
    }


# ------------------------------------------------------------------
# 13. Arena v3.3: Club Members CRM CSV Export
# ------------------------------------------------------------------


@admin_v2_router.get("/players/export-csv")
async def export_players_crm_csv(session: SessionDep) -> Response:
    """Export non-admin club member roster & loyalty metrics as UTF-8 BOM Excel CSV."""
    users = (
        await session.scalars(
            select(User).where(User.role != "admin").order_by(User.created_at.desc())
        )
    ).all()

    buf = io.StringIO()
    buf.write("\ufeff")
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Username",
            "Phone",
            "Balance (KZT)",
            "Loyalty Tier",
            "Lifetime Spend (KZT)",
            "Cashback %",
            "Blocked",
            "Birth Date",
            "Joined At",
        ]
    )
    for u in users:
        spend = await get_user_lifetime_spend(session, u.id)
        tier = compute_loyalty_tier(spend)
        writer.writerow(
            [
                u.username or "",
                u.phone or "",
                int(u.balance_kzt or 0),
                tier.tier,
                spend,
                tier.cashback_pct,
                "YES" if u.is_blocked else "NO",
                u.birth_date.isoformat() if u.birth_date else "",
                u.created_at.isoformat() if u.created_at else "",
            ]
        )

    return Response(
        content=buf.getvalue().encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="arena-members-crm.csv"',
        },
    )


# ------------------------------------------------------------------
# 14. Arena v3.4: Promo Voucher Redemption Audit Ledger
# ------------------------------------------------------------------


@admin_v2_router.get("/promos/redemptions")
async def list_promo_redemptions(
    session: SessionDep,
    limit: int = Query(50, ge=1, le=200),
) -> list[dict[str, Any]]:
    """Return recent promo code redemptions joined with member username and reward details."""
    rows = (
        await session.execute(
            select(PromoRedemption, PromoCode, User)
            .join(PromoCode, PromoRedemption.promo_id == PromoCode.id)
            .join(User, PromoRedemption.user_id == User.id)
            .order_by(PromoRedemption.redeemed_at.desc())
            .limit(limit)
        )
    ).all()
    return [
        {
            "id": str(redemption.id),
            "code": promo.code,
            "reward_type": promo.reward_type,
            "value": promo.value,
            "username": user.username,
            "redeemed_at": redemption.redeemed_at.isoformat()
            if redemption.redeemed_at
            else None,
        }
        for redemption, promo, user in rows
    ]


# ------------------------------------------------------------------
# 15. Arena v3.5: Bar POS Low-Stock Watch & Valuation Summary
# ------------------------------------------------------------------


@admin_v2_router.get("/bar/low-stock")
async def get_bar_low_stock_report(
    session: SessionDep,
    threshold: int = Query(5, ge=0, le=100),
) -> dict[str, Any]:
    """Return low-stock/out-of-stock Bar POS SKUs and total active stock valuation in KZT."""
    products = (
        await session.scalars(
            select(BarProduct)
            .where(BarProduct.is_active == True)  # noqa: E712
            .order_by(BarProduct.stock_qty.asc(), BarProduct.name.asc())
        )
    ).all()

    total_inventory_kzt = sum(
        int(p.price_kzt or 0) * max(0, int(p.stock_qty or 0)) for p in products
    )
    flagged = [
        p
        for p in products
        if int(p.stock_qty or 0) <= max(threshold, int(p.low_stock_threshold or 0))
    ]
    out_of_stock_count = sum(1 for p in flagged if int(p.stock_qty or 0) == 0)

    return {
        "version": "3.5.0",
        "threshold": threshold,
        "total_skus": len(products),
        "low_stock_count": len(flagged),
        "out_of_stock_count": out_of_stock_count,
        "total_inventory_kzt": total_inventory_kzt,
        "items": [
            {
                "id": str(p.id),
                "name": p.name,
                "category": p.category,
                "emoji": p.emoji,
                "price_kzt": int(p.price_kzt or 0),
                "stock_qty": int(p.stock_qty or 0),
                "low_stock_threshold": int(p.low_stock_threshold or 5),
            }
            for p in flagged
        ],
    }


# ------------------------------------------------------------------
# 16. Arena v3.6: 24-Hour Peak Activity Heatmap
# ------------------------------------------------------------------


@admin_v2_router.get("/analytics/hourly-activity")
async def get_hourly_activity_heatmap(session: SessionDep) -> dict[str, Any]:
    """Aggregate club sessions and revenue across 24 local hours for peak planning."""
    club_tz = ZoneInfo(DEFAULT_TIMEZONE)
    buckets: list[dict[str, Any]] = [
        {"hour": h, "label": f"{h:02d}:00", "sessions": 0, "revenue_kzt": 0}
        for h in range(24)
    ]

    sessions = (await session.scalars(select(GamingSession))).all()
    for gs in sessions:
        dt = gs.start_time
        if dt is None:
            continue
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        h = dt.astimezone(club_tz).hour
        buckets[h]["sessions"] += 1

    txs = (await session.scalars(select(Transaction))).all()
    for tx in txs:
        if int(tx.amount_kzt or 0) <= 0 or tx.created_at is None:
            continue
        dt = tx.created_at
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        h = dt.astimezone(club_tz).hour
        buckets[h]["revenue_kzt"] += int(tx.amount_kzt or 0)

    peak_bucket = max(buckets, key=lambda b: (b["sessions"], b["revenue_kzt"]))
    return {
        "version": "3.6.0",
        "timezone": DEFAULT_TIMEZONE,
        "total_sessions": len(sessions),
        "peak_hour": peak_bucket["label"],
        "peak_sessions": peak_bucket["sessions"],
        "hours": buckets,
    }


# ------------------------------------------------------------------
# 17. Arena v3.7: P2P KZT Gift Transfer & Cashier Refund/Adjustment
# ------------------------------------------------------------------


class GiftBalanceRequest(BaseModel):
    sender_username: str = Field(min_length=2, max_length=80)
    recipient_username: str = Field(min_length=2, max_length=80)
    amount_kzt: int = Field(ge=100, le=50000)
    note: str = Field(default="", max_length=120)


class AdminRefundRequest(BaseModel):
    amount_kzt: int = Field(ge=100, le=500000)
    mode: str = Field(default="DEDUCT_REFUND", pattern="^(DEDUCT_REFUND|COMPENSATION_CREDIT)$")
    reason: str = Field(default="Cashier wallet adjustment", min_length=2, max_length=160)


async def _push_user_balance_ws(
    session: SessionDep,
    manager: PcSessionManager,
    user: User,
    delta_kzt: int,
    method: str,
) -> None:
    pcs = (
        await session.scalars(
            select(Pc).where(Pc.current_user_id == user.id, Pc.session_status == "BUSY")
        )
    ).all()
    payload = {"balance": user.balance_kzt, "added_kzt": delta_kzt, "method": method}
    for pc in pcs:
        sent = await manager.send_command(pc.label, "BALANCE_UPDATE", payload)
        if not sent:
            await manager.send_command(str(pc.id), "BALANCE_UPDATE", payload)


@public_v2_router.post("/players/gift-balance")
async def gift_player_balance(
    body: GiftBalanceRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Transfer KZT wallet balance atomically from one club member to another."""
    sender_key = body.sender_username.strip()
    recipient_key = body.recipient_username.strip()
    sender = await session.scalar(
        select(User).where(or_(User.username == sender_key, User.phone == sender_key)).limit(1)
    )
    recipient = await session.scalar(
        select(User)
        .where(or_(User.username == recipient_key, User.phone == recipient_key))
        .limit(1)
    )
    if not sender:
        raise HTTPException(status_code=404, detail=f"Sender '{sender_key}' not found.")
    if not recipient:
        raise HTTPException(status_code=404, detail=f"Recipient '{recipient_key}' not found.")
    if sender.id == recipient.id:
        raise HTTPException(status_code=400, detail="Cannot transfer balance to yourself.")
    if sender.is_blocked or recipient.is_blocked:
        raise HTTPException(status_code=403, detail="Blocked accounts cannot participate in gifts.")
    if int(sender.balance_kzt or 0) < body.amount_kzt:
        raise HTTPException(status_code=400, detail="Insufficient balance for gift transfer.")

    sender.balance_kzt = int(sender.balance_kzt or 0) - body.amount_kzt
    recipient.balance_kzt = int(recipient.balance_kzt or 0) + body.amount_kzt
    memo = f" ({body.note.strip()})" if body.note.strip() else ""
    session.add_all(
        [
            Transaction(
                user_id=sender.id,
                amount_kzt=-body.amount_kzt,
                type="GIFT_OUT",
                description=f"Gift sent to @{recipient.username}{memo}",
                status="SUCCEEDED",
            ),
            Transaction(
                user_id=recipient.id,
                amount_kzt=body.amount_kzt,
                type="GIFT_IN",
                description=f"Gift received from @{sender.username}{memo}",
                status="SUCCEEDED",
            ),
        ]
    )
    await record_audit(
        session,
        "PLAYER_GIFT_TRANSFER",
        f"{sender.username} -> {recipient.username}",
        f"{body.amount_kzt} KZT{memo}",
        actor=sender.username or "Player",
    )
    await session.commit()
    await _push_user_balance_ws(session, manager, sender, -body.amount_kzt, "GIFT_OUT")
    await _push_user_balance_ws(session, manager, recipient, body.amount_kzt, "GIFT_IN")
    return {
        "ok": True,
        "amount_kzt": body.amount_kzt,
        "sender_balance_kzt": int(sender.balance_kzt),
        "recipient_balance_kzt": int(recipient.balance_kzt),
        "detail": f"Sent {body.amount_kzt:,} ₸ gift to @{recipient.username}!",
    }


@admin_v2_router.post("/users/{user_id}/refund")
async def admin_wallet_adjustment(
    user_id: str,
    body: AdminRefundRequest,
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Process a cashier wallet refund deduction or goodwill compensation credit."""
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="Player not found.") from None
    user = await session.get(User, uid)
    if not user:
        raise HTTPException(status_code=404, detail="Player not found.")

    if body.mode == "DEDUCT_REFUND":
        if int(user.balance_kzt or 0) < body.amount_kzt:
            raise HTTPException(
                status_code=400, detail="Balance lower than requested refund amount."
            )
        delta = -body.amount_kzt
        tx_type = "REFUND"
    else:
        delta = body.amount_kzt
        tx_type = "COMPENSATION"

    user.balance_kzt = int(user.balance_kzt or 0) + delta
    session.add(
        Transaction(
            user_id=user.id,
            amount_kzt=delta,
            type=tx_type,
            description=f"{tx_type}: {body.reason.strip()}",
            status="SUCCEEDED",
        )
    )
    await record_audit(
        session,
        "WALLET_ADJUSTMENT",
        user.username or user.phone,
        f"{tx_type} {delta:+} KZT ({body.reason.strip()})",
    )
    await session.commit()
    await _push_user_balance_ws(session, manager, user, delta, tx_type)
    return {
        "ok": True,
        "balance_kzt": int(user.balance_kzt),
        "mode": body.mode,
        "detail": f"{tx_type} {delta:+,} ₸ applied to @{user.username}",
    }


# ------------------------------------------------------------------
# 18. Arena v3.8: Lobby TV v2 Interactive Marquee Banner Engine
# ------------------------------------------------------------------


class TvBannerRequest(BaseModel):
    active: bool = True
    message: str = Field(default="", max_length=220)
    accent: str = Field(default="cyan", pattern="^(cyan|gold|crimson)$")


@public_v2_router.get("/arena/tv-banner")
async def get_tv_banner() -> dict[str, Any]:
    """Return current Lobby /tv spectator banner configuration."""
    return {"version": "3.8.0", **_TV_BANNER_STATE}


@admin_v2_router.post("/tv-banner")
async def update_tv_banner(
    body: TvBannerRequest,
    session: SessionDep,
) -> dict[str, Any]:
    """Set or clear the live Lobby 65-inch TV spectator announcement banner."""
    _TV_BANNER_STATE["active"] = bool(body.active and body.message.strip())
    _TV_BANNER_STATE["message"] = body.message.strip()
    _TV_BANNER_STATE["accent"] = body.accent
    _TV_BANNER_STATE["updated_at"] = datetime.now(UTC).isoformat()
    await record_audit(
        session,
        "TV_BANNER_UPDATED",
        "LOBBY_TV",
        f"active={_TV_BANNER_STATE['active']} accent={body.accent} msg={body.message.strip()[:80]}",
    )
    await session.commit()
    return {"ok": True, "version": "3.8.0", **_TV_BANNER_STATE}


# ------------------------------------------------------------------
# 19. Arena v3.9: Daily Arena Revenue Goal Tracker & Fleet Readiness
# ------------------------------------------------------------------


class DailyGoalUpdateRequest(BaseModel):
    target_revenue_kzt: int = Field(ge=1000, le=10000000)
    target_sessions: int = Field(ge=1, le=5000)


async def _compute_daily_goal(session: SessionDep) -> dict[str, Any]:
    club_tz = ZoneInfo(DEFAULT_TIMEZONE)
    now_local = datetime.now(club_tz)
    today_date = now_local.date()

    txs = (await session.scalars(select(Transaction))).all()
    today_revenue = 0
    for tx in txs:
        if int(tx.amount_kzt or 0) <= 0 or tx.created_at is None:
            continue
        dt = tx.created_at
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        if dt.astimezone(club_tz).date() == today_date:
            today_revenue += int(tx.amount_kzt or 0)

    sessions = (await session.scalars(select(GamingSession))).all()
    today_sessions = 0
    for gs in sessions:
        dt = gs.start_time
        if dt is None:
            continue
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        if dt.astimezone(club_tz).date() == today_date:
            today_sessions += 1

    target_rev = max(1, int(_DAILY_GOAL_STATE["target_revenue_kzt"]))
    target_sess = max(1, int(_DAILY_GOAL_STATE["target_sessions"]))
    rev_pct = min(100, round((today_revenue / target_rev) * 100))
    sess_pct = min(100, round((today_sessions / target_sess) * 100))
    remaining_kzt = max(0, target_rev - today_revenue)
    status = "ACHIEVED" if rev_pct >= 100 else ("ON_TRACK" if rev_pct >= 50 else "PUSH")
    return {
        "version": "3.9.0",
        "date": today_date.isoformat(),
        "timezone": DEFAULT_TIMEZONE,
        "current_revenue_kzt": today_revenue,
        "target_revenue_kzt": target_rev,
        "revenue_pct": rev_pct,
        "current_sessions": today_sessions,
        "target_sessions": target_sess,
        "sessions_pct": sess_pct,
        "remaining_kzt": remaining_kzt,
        "status": status,
    }


@admin_v2_router.get("/daily-goal")
async def get_daily_goal(session: SessionDep) -> dict[str, Any]:
    """Return today's local revenue & session goal progress."""
    return await _compute_daily_goal(session)


@admin_v2_router.post("/daily-goal")
async def update_daily_goal(
    body: DailyGoalUpdateRequest,
    session: SessionDep,
) -> dict[str, Any]:
    """Update daily arena revenue and session targets with audit log entry."""
    _DAILY_GOAL_STATE["target_revenue_kzt"] = body.target_revenue_kzt
    _DAILY_GOAL_STATE["target_sessions"] = body.target_sessions
    await record_audit(
        session,
        "DAILY_GOAL_UPDATED",
        "ARENA_TARGET",
        f"rev={body.target_revenue_kzt} KZT, sessions={body.target_sessions}",
    )
    await session.commit()
    return await _compute_daily_goal(session)


@admin_v2_router.get("/maintenance/readiness")
async def get_fleet_readiness(session: SessionDep) -> dict[str, Any]:
    """Compute overall station fleet readiness score (0-100) from PC states & open tickets."""
    pcs = (await session.scalars(select(Pc))).all()
    total_pcs = len(pcs)
    maintenance_pcs = sum(1 for p in pcs if str(p.status or "").lower() == "maintenance")
    ready_pcs = max(0, total_pcs - maintenance_pcs)

    open_tickets_rows = (
        await session.scalars(
            select(MaintenanceTicket).where(MaintenanceTicket.status != "RESOLVED")
        )
    ).all()
    open_tickets = len(open_tickets_rows)
    high_prio = sum(
        1 for t in open_tickets_rows if str(t.priority or "").upper() == "HIGH"
    )

    if total_pcs == 0:
        score = 100
    else:
        base_pct = round((ready_pcs / total_pcs) * 100)
        penalty = min(40, open_tickets * 4 + high_prio * 6)
        score = max(0, base_pct - penalty)

    return {
        "version": "3.9.0",
        "readiness_score_pct": score,
        "total_pcs": total_pcs,
        "ready_pcs": ready_pcs,
        "maintenance_pcs": maintenance_pcs,
        "open_tickets": open_tickets,
        "high_priority_tickets": high_prio,
    }


# ------------------------------------------------------------------
# 20. Arena v4.0: Compliance Audit Report & Player Cyber Rank Card
# ------------------------------------------------------------------


@admin_v2_router.get("/security/compliance-report")
async def get_security_compliance_report(
    session: SessionDep,
    settings: SettingsDep,
) -> dict[str, Any]:
    """Generate a structured compliance & security audit report for operators."""
    now = datetime.now(UTC)
    cutoff_24h = now - timedelta(hours=24)
    logs = (await session.scalars(select(AuditLog))).all()
    action_counts: dict[str, int] = {}
    events_24h = 0
    for lg in logs:
        ts = lg.created_at
        if ts is not None:
            if ts.tzinfo is None:
                ts = ts.replace(tzinfo=UTC)
            if ts >= cutoff_24h:
                events_24h += 1
                action_counts[lg.action] = action_counts.get(lg.action, 0) + 1

    club_tz = ZoneInfo(DEFAULT_TIMEZONE)
    local_now = datetime.now(club_tz)
    curfew_active = local_now.hour >= 22 or local_now.hour < 6
    readiness = await get_fleet_readiness(session)
    uptime_s = max(0, int((now - _BOOT_TIME).total_seconds()))

    return {
        "version": "4.0.0",
        "generated_at": now.isoformat(),
        "uptime_seconds": uptime_s,
        "security_posture": {
            "environment": settings.environment,
            "security_headers": True,
            "rate_limiter": settings.environment != "test",
            "admin_token_enforced": bool(settings.admin_api_key),
            "ws_strict_token": settings.environment == "prod",
        },
        "curfew_compliance": {
            "timezone": DEFAULT_TIMEZONE,
            "club_local_time": local_now.strftime("%H:%M:%S"),
            "curfew_window": "22:00-06:00",
            "curfew_active": curfew_active,
        },
        "audit_summary_24h": {
            "total_all_time": len(logs),
            "events_last_24h": events_24h,
            "by_action": action_counts,
        },
        "fleet_readiness": readiness,
    }


@public_v2_router.get("/players/{username}/rank-card")
async def get_player_rank_card(username: str, session: SessionDep) -> dict[str, Any]:
    """Return player progression rank badge, next milestone %, and favorite arena game."""
    clean = username.strip()
    user = await session.scalar(
        select(User).where(or_(User.username == clean, User.phone == clean)).limit(1)
    )
    if not user:
        raise HTTPException(status_code=404, detail=f"Player '{clean}' not found.")

    spend = await get_user_lifetime_spend(session, user.id)
    tier = compute_loyalty_tier(spend)
    sess_rows = (
        await session.scalars(select(GamingSession).where(GamingSession.user_id == user.id))
    ).all()
    total_sessions = len(sess_rows)
    game_counts: dict[str, int] = {}
    for gs in sess_rows:
        g = gs.active_game or "SENET Arena"
        game_counts[g] = game_counts.get(g, 0) + 1
    favorite_game = max(game_counts, key=lambda k: game_counts[k]) if game_counts else "CS2"

    ranks = [
        (0, "Rookie"),
        (5000, "Cyber Knight"),
        (25000, "Neon Striker"),
        (75000, "Arena Legend"),
        (150000, "Grandmaster"),
    ]
    rank_title = "Rookie"
    next_rank: str | None = "Cyber Knight"
    prev_floor = 0
    next_ceil = 5000
    for idx, (threshold, title) in enumerate(ranks):
        if spend >= threshold:
            rank_title = title
            prev_floor = threshold
            if idx + 1 < len(ranks):
                next_ceil, next_rank = ranks[idx + 1]
            else:
                next_rank = None
                next_ceil = threshold

    if next_rank is None or next_ceil <= prev_floor:
        progress_pct = 100
    else:
        span = next_ceil - prev_floor
        progress_pct = min(100, max(0, round(((spend - prev_floor) / span) * 100)))

    return {
        "version": "4.0.0",
        "username": user.username,
        "rank_title": rank_title,
        "next_rank": next_rank,
        "progress_pct": progress_pct,
        "total_sessions": total_sessions,
        "lifetime_spend_kzt": spend,
        "favorite_game": favorite_game,
        "loyalty_tier": tier.tier,
        "cashback_pct": tier.cashback_pct,
    }


# ------------------------------------------------------------------
# 21. Arena v4.1: Bar POS Category Sales Breakdown & Revenue Analytics
# ------------------------------------------------------------------


@admin_v2_router.get("/bar/sales-breakdown")
async def get_bar_sales_breakdown(session: SessionDep) -> dict[str, Any]:
    """Aggregate Bar POS revenue and unit velocity across menu categories."""
    products = (await session.scalars(select(BarProduct))).all()
    cat_by_name = {p.name.lower(): p.category for p in products}
    price_by_name = {p.name.lower(): int(p.price_kzt or 0) for p in products}

    orders = (
        await session.scalars(select(SnackOrder).where(SnackOrder.status != "CANCELLED"))
    ).all()

    cat_stats: dict[str, dict[str, int]] = {}
    item_stats: dict[str, dict[str, Any]] = {}
    total_revenue = 0

    for order in orders:
        amt = int(order.amount_kzt or 0)
        total_revenue += amt
        raw_items = order.items if isinstance(order.items, list) else []
        seen_cats: set[str] = set()
        if not raw_items:
            bucket = cat_stats.setdefault("Other", {"orders": 0, "units": 0, "rev": 0})
            bucket["orders"] += 1
            bucket["units"] += 1
            bucket["rev"] += amt
            continue

        for entry in raw_items:
            if not isinstance(entry, dict):
                continue
            nm = str(entry.get("name") or "Combo Item").strip()
            qty = max(1, int(entry.get("qty") or entry.get("quantity") or 1))
            unit_p = int(entry.get("price_kzt") or price_by_name.get(nm.lower(), 0))
            line_rev = int(entry.get("subtotal_kzt") or (unit_p * qty))
            cat = str(entry.get("category") or cat_by_name.get(nm.lower(), "Other"))

            cb = cat_stats.setdefault(cat, {"orders": 0, "units": 0, "rev": 0})
            if cat not in seen_cats:
                cb["orders"] += 1
                seen_cats.add(cat)
            cb["units"] += qty
            cb["rev"] += line_rev

            ib = item_stats.setdefault(nm, {"name": nm, "units": 0, "revenue_kzt": 0})
            ib["units"] += qty
            ib["revenue_kzt"] += line_rev

    categories = [
        {
            "category": cat,
            "orders_count": st["orders"],
            "units_sold": st["units"],
            "revenue_kzt": st["rev"],
            "share_pct": min(100, round((st["rev"] / total_revenue) * 100))
            if total_revenue > 0
            else 0,
        }
        for cat, st in sorted(cat_stats.items(), key=lambda kv: kv[1]["rev"], reverse=True)
    ]
    top_items = sorted(item_stats.values(), key=lambda x: x["revenue_kzt"], reverse=True)[:5]

    return {
        "version": "4.1.0",
        "total_orders": len(orders),
        "total_revenue_kzt": total_revenue,
        "categories": categories,
        "top_items": top_items,
    }


# ------------------------------------------------------------------
# 22. Arena v4.2: Tournament Quick-Clone & Rematch Generator
# ------------------------------------------------------------------


@admin_v2_router.post("/tournaments/{tournament_id}/clone")
async def clone_tournament(tournament_id: str, session: SessionDep) -> dict[str, Any]:
    """Duplicate an existing club tournament as a fresh Rematch cup ready for sign-ups."""
    try:
        orig = await session.get(Tournament, uuid.UUID(tournament_id))
    except Exception:
        orig = None
    if not orig:
        raise HTTPException(status_code=404, detail="Tournament not found.")

    rematch_name = f"{orig.name} (Rematch)"[:140]
    cloned = Tournament(
        name=rematch_name,
        game=orig.game,
        format=orig.format,
        entry_fee_kzt=orig.entry_fee_kzt,
        prize_pool_kzt=orig.prize_pool_kzt,
        max_teams=orig.max_teams,
        status="REGISTRATION",
        champion=None,
        bracket_json=[],
    )
    session.add(cloned)
    await record_audit(
        session,
        "TOURNAMENT_CLONED",
        rematch_name,
        f"Cloned from {orig.name} ({orig.game}, {orig.format})",
    )
    await session.commit()
    await session.refresh(cloned)
    return {
        "ok": True,
        "version": "4.2.0",
        "tournament": {
            "id": str(cloned.id),
            "name": cloned.name,
            "game": cloned.game,
            "format": cloned.format,
            "entry_fee_kzt": cloned.entry_fee_kzt,
            "prize_pool_kzt": cloned.prize_pool_kzt,
            "max_teams": cloned.max_teams,
            "status": cloned.status,
            "champion": cloned.champion,
            "bracket": cloned.bracket_json,
            "entries": [],
        },
    }


# ------------------------------------------------------------------
# 23. Arena v4.3: Shift Cash Drawer Variance & Payment Breakdown
# ------------------------------------------------------------------


@admin_v2_router.get("/shift/summary")
async def get_shift_cash_summary(session: SessionDep) -> dict[str, Any]:
    """Compute active shift payment-method totals & expected physical cash drawer."""
    shift = await session.scalar(
        select(CashierShift).where(CashierShift.is_active == True).limit(1)  # noqa: E712
    )
    opened_at = shift.opened_at if shift and shift.opened_at else None
    cutoff = None
    if opened_at is not None:
        ref = opened_at if opened_at.tzinfo is not None else opened_at.replace(tzinfo=UTC)
        cutoff = ref - timedelta(seconds=60)

    txs = (await session.scalars(select(Transaction))).all()
    cash_kzt = 0
    kaspi_kzt = 0
    card_kzt = 0
    bonus_kzt = 0
    refunds_kzt = 0

    for tx in txs:
        if cutoff is not None and tx.created_at is not None:
            ts = (
                tx.created_at
                if tx.created_at.tzinfo is not None
                else tx.created_at.replace(tzinfo=UTC)
            )
            if ts < cutoff:
                continue

        amt = int(tx.amount_kzt or 0)
        ttype = str(tx.type or "").upper()
        desc = str(tx.description or "").upper()

        if ttype == "REFUND":
            refunds_kzt += abs(amt)
        elif ttype in ("PROMO", "CASHBACK", "COMPENSATION") or (
            ttype == "DEPOSIT" and "BONUS" in desc
        ):
            if amt > 0:
                bonus_kzt += amt
        elif ttype == "DEPOSIT" and amt > 0:
            if "KASPI" in desc:
                kaspi_kzt += amt
            elif "CARD" in desc:
                card_kzt += amt
            else:
                cash_kzt += amt

    expected_drawer = max(0, cash_kzt - refunds_kzt)
    net_rev = int(shift.total_revenue_kzt or 0) if shift else 0
    return {
        "version": "4.3.0",
        "shift_id": str(shift.id) if shift else None,
        "cashier_name": shift.cashier_name if shift else "Admin Cashier",
        "cash_kzt": cash_kzt,
        "kaspi_kzt": kaspi_kzt,
        "card_kzt": card_kzt,
        "bonus_kzt": bonus_kzt,
        "refunds_kzt": refunds_kzt,
        "expected_drawer_cash_kzt": expected_drawer,
        "net_revenue_kzt": net_rev,
    }


# ------------------------------------------------------------------
# 24. Arena v4.4: Tariff Zone Pricing Estimator (Happy Hour & Loyalty)
# ------------------------------------------------------------------


@public_v2_router.get("/tariffs/estimate")
async def estimate_tariff_price(
    session: SessionDep,
    zone: str = "Standard",
    minutes: int = Query(60, ge=15, le=1440),
    username: str | None = None,
) -> dict[str, Any]:
    """Quote session pricing for a zone & duration with Happy Hour and loyalty cashback."""
    active_tariffs = (
        await session.scalars(select(Tariff).where(Tariff.is_active == True))  # noqa: E712
    ).all()
    zone_clean = zone.strip().lower()
    matching = [t for t in active_tariffs if zone_clean in str(t.zone or "").lower()]
    pool = matching or list(active_tariffs)

    matched_name = f"{zone.title()} Prorated"
    if not pool:
        hourly = 1200 if "vip" in zone_clean else 800
        base_price = round((hourly * minutes) / 60 / 10) * 10
    else:
        exact = next((t for t in pool if int(t.duration_minutes or 0) == minutes), None)
        if exact is not None:
            matched_name = exact.name
            base_price = int(exact.price_kzt)
        else:
            ref = min(pool, key=lambda t: int(t.duration_minutes or 60))
            per_min = float(ref.price_kzt) / max(1, int(ref.duration_minutes or 60))
            base_price = max(100, round((per_min * minutes) / 10) * 10)
            matched_name = f"{ref.name} (x{minutes}m)"

    hh_pct = (
        int(_HAPPY_HOUR_STATE.get("discount_pct") or 0)
        if _HAPPY_HOUR_STATE.get("active")
        else 0
    )
    final_price = max(100, round(base_price * (100 - hh_pct) / 100))

    cashback_preview = 0
    if username and username.strip():
        clean_u = username.strip()
        user = await session.scalar(
            select(User).where(or_(User.username == clean_u, User.phone == clean_u)).limit(1)
        )
        if user:
            spend = await get_user_lifetime_spend(session, user.id)
            cashback_preview = calculate_cashback_kzt(final_price, spend)

    return {
        "version": "4.4.0",
        "zone": zone,
        "minutes": minutes,
        "matched_tariff": matched_name,
        "base_price_kzt": base_price,
        "happy_hour_discount_pct": hh_pct,
        "final_price_kzt": final_price,
        "cashback_preview_kzt": cashback_preview,
    }


# ------------------------------------------------------------------
# 25. Arena v4.5: Top Played Arena Games Telemetry Leaderboard
# ------------------------------------------------------------------


@admin_v2_router.get("/analytics/top-games")
async def get_top_played_games(
    session: SessionDep,
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Rank most-played games across historical sessions plus live active players."""
    sessions = (await session.scalars(select(GamingSession))).all()
    total_sessions = len(sessions)
    counts: dict[str, int] = {}
    for gs in sessions:
        g_name = str(gs.active_game or "SENET Arena Launcher").strip()
        counts[g_name] = counts.get(g_name, 0) + 1

    pcs = (await session.scalars(select(Pc))).all()
    all_states = manager.get_all_states()
    live_counts: dict[str, int] = {}
    live_gamers = 0
    for pc in pcs:
        digits = "".join(filter(str.isdigit, pc.label))
        canonical = f"pc-{int(digits):03d}" if digits else pc.label.lower()
        tel = all_states.get(canonical, {})
        if pc.session_status == "BUSY" or str(tel.get("status") or "").upper() == "BUSY":
            live_gamers += 1
            lg = str(tel.get("active_game") or pc.current_game or "SENET Arena Launcher").strip()
            live_counts[lg] = live_counts.get(lg, 0) + 1

    games = [
        {
            "game": name,
            "sessions_count": cnt,
            "share_pct": min(100, round((cnt / total_sessions) * 100))
            if total_sessions > 0
            else 0,
            "live_now": live_counts.get(name, 0),
        }
        for name, cnt in sorted(counts.items(), key=lambda kv: kv[1], reverse=True)[:8]
    ]

    return {
        "version": "4.5.0",
        "total_sessions": total_sessions,
        "live_gamers": live_gamers,
        "games": games,
    }


# ------------------------------------------------------------------
# 26. Arena v4.6: Member Birthday Perks Scanner & 1-Click Gift
# ------------------------------------------------------------------


def _next_birthday_date(dob: date, ref_today: date) -> date:
    """Compute the next calendar birthday on or after ref_today, handling Feb 29."""
    for yr in (ref_today.year, ref_today.year + 1):
        try:
            cand = date(yr, dob.month, dob.day)
        except ValueError:
            cand = date(yr, 2, 28)
        if cand >= ref_today:
            return cand
    return ref_today


@admin_v2_router.get("/players/birthdays")
async def list_upcoming_birthdays(
    session: SessionDep,
    days_ahead: int = Query(30, ge=1, le=365),
) -> dict[str, Any]:
    """Return club members whose birthday falls within the next N days."""
    club_tz = ZoneInfo(DEFAULT_TIMEZONE)
    today_local = datetime.now(club_tz).date()
    users = (
        await session.scalars(
            select(User).where(User.role != "admin", User.birth_date.is_not(None))
        )
    ).all()

    upcoming: list[dict[str, Any]] = []
    for u in users:
        if u.birth_date is None:
            continue
        nxt = _next_birthday_date(u.birth_date, today_local)
        delta = (nxt - today_local).days
        if 0 <= delta <= days_ahead:
            upcoming.append(
                {
                    "id": str(u.id),
                    "username": u.username,
                    "phone": u.phone,
                    "birth_date": u.birth_date.isoformat(),
                    "days_until": delta,
                    "is_today": delta == 0,
                    "balance_kzt": int(u.balance_kzt or 0),
                }
            )

    upcoming.sort(key=lambda item: (item["days_until"], item["username"] or ""))
    return {
        "version": "4.6.0",
        "window_days": days_ahead,
        "count": len(upcoming),
        "upcoming": upcoming,
    }


# ---------------------------------------------------------------------------
# 27. Arena v4.7: Bulk Maintenance Recovery
# ---------------------------------------------------------------------------


@admin_v2_router.post("/maintenance/clear-all")
async def clear_all_maintenance(
    session: SessionDep,
    resolve_open_tickets: bool = Query(False),
    manager: PcSessionManager = Depends(get_pc_session_manager),
) -> dict[str, Any]:
    """Restore all maintenance PCs back to ACTIVE and optionally resolve open tickets."""
    pcs = (
        await session.scalars(select(Pc).where(Pc.status == PcStatus.MAINTENANCE))
    ).all()

    restored_labels: list[str] = []
    for pc in pcs:
        pc.status = PcStatus.ACTIVE
        label = pc.label or str(pc.id)
        restored_labels.append(label)
        digits = "".join(filter(str.isdigit, label))
        canonical = f"pc-{int(digits):03d}" if digits else str(pc.id)
        await manager.send_command(canonical, "SET_MAINTENANCE", {"enabled": False})
        if str(pc.id) != canonical:
            await manager.send_command(str(pc.id), "SET_MAINTENANCE", {"enabled": False})

    resolved_tickets = 0
    if resolve_open_tickets:
        open_tickets = (
            await session.scalars(
                select(MaintenanceTicket).where(MaintenanceTicket.status != "RESOLVED")
            )
        ).all()
        now = datetime.now(UTC)
        for ticket in open_tickets:
            ticket.status = "RESOLVED"
            ticket.resolution_note = ticket.resolution_note or "Bulk maintenance recovery"
            ticket.resolved_at = ticket.resolved_at or now
            resolved_tickets += 1

    await record_audit(
        session,
        "MAINTENANCE_CLEAR_ALL",
        "fleet",
        (
            f"Restored {len(restored_labels)} maintenance PC(s)"
            + (f"; resolved {resolved_tickets} ticket(s)" if resolve_open_tickets else "")
        ),
    )
    await session.commit()

    return {
        "version": "4.7.0",
        "restored_pcs": len(restored_labels),
        "restored_labels": restored_labels,
        "resolved_tickets": resolved_tickets,
    }

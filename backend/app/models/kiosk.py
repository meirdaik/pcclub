import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import JSON, Boolean, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, created_at_column, tz_datetime, uuid_fk_type, uuid_pk


class SessionStatus(StrEnum):
    ACTIVE = "ACTIVE"
    PAUSED = "PAUSED"
    COMPLETED = "COMPLETED"


class Tariff(Base):
    """Tariff packages available for PC Club customers (e.g. 1 hour, 3 hours, Night Pack)."""

    __tablename__ = "tariffs"

    id: Mapped[uuid.UUID] = uuid_pk()
    club_id: Mapped[uuid.UUID | None] = mapped_column(
        uuid_fk_type, ForeignKey("clubs.id", ondelete="CASCADE"), nullable=True, index=True
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    zone: Mapped[str] = mapped_column(
        String(50), nullable=False, default="Standard"
    )  # "Standard", "VIP"
    duration_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=60)
    price_kzt: Mapped[int] = mapped_column(Integer, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = created_at_column()

    @property
    def price(self) -> int:
        return self.price_kzt


class GamingSession(Base):
    """Real-time active gaming session on a physical PC kiosk."""

    __tablename__ = "gaming_sessions"

    id: Mapped[uuid.UUID] = uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(
        uuid_fk_type, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    pc_id: Mapped[uuid.UUID] = mapped_column(
        uuid_fk_type, ForeignKey("pcs.id", ondelete="CASCADE"), nullable=False, index=True
    )
    tariff_id: Mapped[uuid.UUID | None] = mapped_column(
        uuid_fk_type, ForeignKey("tariffs.id", ondelete="SET NULL"), nullable=True
    )
    start_time: Mapped[datetime] = mapped_column(tz_datetime, nullable=False)
    end_time: Mapped[datetime | None] = mapped_column(tz_datetime, nullable=True)
    remaining_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=3600)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default=SessionStatus.ACTIVE)
    active_game: Mapped[str | None] = mapped_column(String(100), nullable=True)
    created_at: Mapped[datetime] = created_at_column()

    tariff: Mapped[Tariff | None] = relationship(lazy="joined")


class Transaction(Base):
    """User balance ledger or payment record."""

    __tablename__ = "transactions"

    id: Mapped[uuid.UUID] = uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(
        uuid_fk_type, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    pc_id: Mapped[uuid.UUID | None] = mapped_column(
        uuid_fk_type, ForeignKey("pcs.id", ondelete="SET NULL"), nullable=True
    )
    amount_kzt: Mapped[int] = mapped_column(Integer, nullable=False)
    type: Mapped[str] = mapped_column(
        String(50), nullable=False, default="DEPOSIT"
    )  # DEPOSIT, SESSION, SNACK
    description: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="SUCCEEDED")
    created_at: Mapped[datetime] = created_at_column()

    @property
    def amount(self) -> int:
        return self.amount_kzt


class SnackOrder(Base):
    """Food and beverage order placed from desktop kiosk or mobile."""

    __tablename__ = "snack_orders"

    id: Mapped[uuid.UUID] = uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(
        uuid_fk_type, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    pc_id: Mapped[str] = mapped_column(String(50), nullable=False, default="pc-001")
    items: Mapped[dict[str, Any] | list[Any]] = mapped_column(JSON, nullable=False, default=list)
    amount_kzt: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    description: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="PENDING"
    )  # PENDING, DELIVERED, CANCELLED
    created_at: Mapped[datetime] = created_at_column()

    @property
    def amount(self) -> int:
        return self.amount_kzt


class CashierShift(Base):
    """Cashier work shift (Z-Report) tracking revenue, sessions, and orders."""

    __tablename__ = "cashier_shifts"

    id: Mapped[uuid.UUID] = uuid_pk()
    cashier_name: Mapped[str] = mapped_column(String(100), nullable=False, default="Admin Cashier")
    opened_at: Mapped[datetime] = created_at_column()
    closed_at: Mapped[datetime | None] = mapped_column(tz_datetime, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    total_sessions: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    session_revenue_kzt: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_orders: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    order_revenue_kzt: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_revenue_kzt: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    notes: Mapped[str | None] = mapped_column(String(255), nullable=True)


class PromoCode(Base):
    """Promotional voucher codes redeemable by players for bonus balance or extra time."""

    __tablename__ = "promo_codes"

    id: Mapped[uuid.UUID] = uuid_pk()
    code: Mapped[str] = mapped_column(String(40), nullable=False, unique=True, index=True)
    reward_type: Mapped[str] = mapped_column(
        String(30), nullable=False, default="BONUS_KZT"
    )  # BONUS_KZT, BONUS_MINUTES
    value: Mapped[int] = mapped_column(Integer, nullable=False, default=500)
    max_uses: Mapped[int] = mapped_column(Integer, nullable=False, default=100)
    used_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    expires_at: Mapped[datetime | None] = mapped_column(tz_datetime, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = created_at_column()


class PromoRedemption(Base):
    """Tracks which user redeemed which promo code (one redemption per user per code)."""

    __tablename__ = "promo_redemptions"

    id: Mapped[uuid.UUID] = uuid_pk()
    promo_id: Mapped[uuid.UUID] = mapped_column(
        uuid_fk_type, ForeignKey("promo_codes.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        uuid_fk_type, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    redeemed_at: Mapped[datetime] = created_at_column()


class BarProduct(Base):
    """Inventory-tracked food, drink, and combo items sold at the club snack bar."""

    __tablename__ = "bar_products"

    id: Mapped[uuid.UUID] = uuid_pk()
    name: Mapped[str] = mapped_column(String(120), nullable=False, unique=True)
    category: Mapped[str] = mapped_column(String(40), nullable=False, default="Drinks")
    price_kzt: Mapped[int] = mapped_column(Integer, nullable=False, default=1000)
    stock_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=20)
    low_stock_threshold: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    emoji: Mapped[str] = mapped_column(String(16), nullable=False, default="🥤")
    description: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = created_at_column()


class Tournament(Base):
    """Local club esports tournament with registration and single-elimination bracket."""

    __tablename__ = "tournaments"

    id: Mapped[uuid.UUID] = uuid_pk()
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    game: Mapped[str] = mapped_column(String(80), nullable=False, default="Counter-Strike 2")
    format: Mapped[str] = mapped_column(String(20), nullable=False, default="5v5")
    entry_fee_kzt: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    prize_pool_kzt: Mapped[int] = mapped_column(Integer, nullable=False, default=50000)
    max_teams: Mapped[int] = mapped_column(Integer, nullable=False, default=8)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="REGISTRATION"
    )  # REGISTRATION, LIVE, COMPLETED
    champion: Mapped[str | None] = mapped_column(String(100), nullable=True)
    starts_at: Mapped[datetime | None] = mapped_column(tz_datetime, nullable=True)
    bracket_json: Mapped[list[Any]] = mapped_column(JSON, nullable=False, default=list)
    created_at: Mapped[datetime] = created_at_column()


class TournamentEntry(Base):
    """Registered player or team in a club tournament."""

    __tablename__ = "tournament_entries"

    id: Mapped[uuid.UUID] = uuid_pk()
    tournament_id: Mapped[uuid.UUID] = mapped_column(
        uuid_fk_type, ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False, index=True
    )
    team_name: Mapped[str] = mapped_column(String(100), nullable=False)
    captain_username: Mapped[str] = mapped_column(String(80), nullable=False)
    seed: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = created_at_column()


class AuditLog(Base):
    """Immutable operator & kiosk activity audit trail for club owners."""

    __tablename__ = "audit_logs"

    id: Mapped[uuid.UUID] = uuid_pk()
    actor: Mapped[str] = mapped_column(String(80), nullable=False, default="Admin")
    action: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    target: Mapped[str] = mapped_column(String(120), nullable=False, default="Club")
    details: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    created_at: Mapped[datetime] = created_at_column()


class MaintenanceTicket(Base):
    """Hardware, peripheral, or network issue report submitted from a station or cashier."""

    __tablename__ = "maintenance_tickets"

    id: Mapped[uuid.UUID] = uuid_pk()
    pc_id: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    pc_label: Mapped[str] = mapped_column(String(60), nullable=False, default="PC #1")
    reported_by: Mapped[str] = mapped_column(String(100), nullable=False, default="Player")
    category: Mapped[str] = mapped_column(String(40), nullable=False, default="Hardware")
    description: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    priority: Mapped[str] = mapped_column(String(20), nullable=False, default="MEDIUM")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="OPEN", index=True)
    resolution_note: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = created_at_column()
    resolved_at: Mapped[datetime | None] = mapped_column(tz_datetime, nullable=True)


class SquadPost(Base):
    """Player LAN Squad Finder (LFG) post for teammates in the club."""

    __tablename__ = "squad_posts"

    id: Mapped[uuid.UUID] = uuid_pk()
    creator_username: Mapped[str] = mapped_column(String(80), nullable=False)
    pc_label: Mapped[str] = mapped_column(String(60), nullable=False, default="PC #1")
    game: Mapped[str] = mapped_column(String(60), nullable=False, default="Counter-Strike 2")
    slots_needed: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    rank_note: Mapped[str] = mapped_column(String(120), nullable=False, default="Chill Premier")
    members_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="OPEN", index=True)
    created_at: Mapped[datetime] = created_at_column()

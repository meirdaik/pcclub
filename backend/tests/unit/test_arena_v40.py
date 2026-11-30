"""Unit tests for Arena OS v4.0: Compliance Report Export & Player Cyber Rank Card."""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_session
from app.core.config import Settings
from app.core.db import Base
from app.main import create_app
from app.models.club import DEFAULT_TIMEZONE, Club, Pc, Zone
from app.models.kiosk import AuditLog, GamingSession, SessionStatus, Transaction
from app.models.organization import Organization
from app.models.user import IdentityStatus, User


@pytest.fixture
async def v40_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v40_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    now_utc = datetime.now(UTC)
    async with session_factory() as s:
        org = Organization(name="Rank Org")
        s.add(org)
        await s.flush()
        club = Club(
            organization_id=org.id,
            name="Arena Prime",
            city="Almaty",
            address="Satpayev 5",
            timezone=DEFAULT_TIMEZONE,
        )
        user = User(
            username="pro_striker",
            phone="+77041112233",
            password_hash="x",
            balance_kzt=10000,
            role="player",
            identity_status=IdentityStatus.UNVERIFIED,
        )
        s.add_all([club, user])
        await s.flush()
        zone = Zone(club_id=club.id, name="VIP", price_per_hour_kzt=1200)
        s.add(zone)
        await s.flush()
        pc = Pc(club_id=club.id, zone_id=zone.id, label="VIP-09")
        s.add(pc)
        await s.flush()
        s.add_all(
            [
                GamingSession(
                    user_id=user.id,
                    pc_id=pc.id,
                    start_time=now_utc,
                    remaining_seconds=3600,
                    status=SessionStatus.COMPLETED,
                    active_game="Counter-Strike 2",
                ),
                Transaction(
                    id=uuid.uuid4(),
                    user_id=user.id,
                    pc_id=pc.id,
                    amount_kzt=30000,
                    type="DEPOSIT",
                    description="Rank seed",
                    status="SUCCEEDED",
                    created_at=now_utc,
                ),
                AuditLog(
                    action="SECURITY_CHECK",
                    target="SYSTEM",
                    actor="Admin",
                    details="v4.0 audit event",
                ),
            ]
        )
        await s.commit()

    custom_settings = Settings(_env_file=None, environment="test")
    app = create_app(custom_settings)

    async def _override_session() -> AsyncIterator[AsyncSession]:
        async with session_factory() as s:
            yield s

    app.dependency_overrides[get_session] = _override_session
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
    await engine.dispose()


@pytest.mark.asyncio
async def test_compliance_report_and_rank_card(v40_client: httpx.AsyncClient) -> None:
    """Verify security compliance report JSON and player rank progression card."""
    rep = await v40_client.get("/api/admin/security/compliance-report")
    assert rep.status_code == 200
    rdata = rep.json()
    assert rdata["version"] == "4.0.0"
    assert rdata["security_posture"]["security_headers"] is True
    assert rdata["audit_summary_24h"]["events_last_24h"] >= 1
    assert "readiness_score_pct" in rdata["fleet_readiness"]

    card = await v40_client.get("/api/players/pro_striker/rank-card")
    assert card.status_code == 200
    cdata = card.json()
    assert cdata["version"] == "4.0.0"
    assert cdata["rank_title"] == "Neon Striker"
    assert cdata["next_rank"] == "Arena Legend"
    assert cdata["favorite_game"] == "Counter-Strike 2"
    assert cdata["total_sessions"] == 1

"""Unit tests for Arena OS v3.9: Daily Arena Goal Tracker & Fleet Readiness Index."""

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
from app.models.club import DEFAULT_TIMEZONE, Club, Pc, PcStatus, Zone
from app.models.kiosk import GamingSession, MaintenanceTicket, SessionStatus, Transaction
from app.models.organization import Organization
from app.models.user import IdentityStatus, User


@pytest.fixture
async def v39_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v39_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    now_utc = datetime.now(UTC)
    async with session_factory() as s:
        org = Organization(name="Goal Org")
        s.add(org)
        await s.flush()
        club = Club(
            organization_id=org.id,
            name="Goal Arena",
            city="Almaty",
            address="Dostyk 10",
            timezone=DEFAULT_TIMEZONE,
        )
        user = User(
            username="goal_player",
            phone="+77031112233",
            password_hash="x",
            balance_kzt=5000,
            role="player",
            identity_status=IdentityStatus.UNVERIFIED,
        )
        s.add_all([club, user])
        await s.flush()
        zone = Zone(club_id=club.id, name="Standard", price_per_hour_kzt=800)
        s.add(zone)
        await s.flush()
        pc1 = Pc(club_id=club.id, zone_id=zone.id, label="PC-01", status=PcStatus.ACTIVE)
        pc2 = Pc(club_id=club.id, zone_id=zone.id, label="PC-02", status=PcStatus.MAINTENANCE)
        s.add_all([pc1, pc2])
        await s.flush()
        s.add_all(
            [
                GamingSession(
                    user_id=user.id,
                    pc_id=pc1.id,
                    start_time=now_utc,
                    remaining_seconds=1800,
                    status=SessionStatus.COMPLETED,
                ),
                Transaction(
                    id=uuid.uuid4(),
                    user_id=user.id,
                    pc_id=pc1.id,
                    amount_kzt=20000,
                    type="DEPOSIT",
                    description="Goal seed",
                    status="SUCCEEDED",
                    created_at=now_utc,
                ),
                MaintenanceTicket(
                    pc_id=str(pc2.id),
                    pc_label="PC-02",
                    category="Hardware",
                    priority="HIGH",
                    description="GPU fan noise",
                    status="OPEN",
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
async def test_daily_goal_and_fleet_readiness(v39_client: httpx.AsyncClient) -> None:
    """Verify daily revenue/session goal updates and maintenance fleet readiness scoring."""
    upd = await v39_client.post(
        "/api/admin/daily-goal",
        json={"target_revenue_kzt": 40000, "target_sessions": 2},
    )
    assert upd.status_code == 200
    g = upd.json()
    assert g["version"] == "3.9.0"
    assert g["current_revenue_kzt"] == 20000
    assert g["revenue_pct"] == 50
    assert g["status"] == "ON_TRACK"

    r = await v39_client.get("/api/admin/maintenance/readiness")
    assert r.status_code == 200
    rd = r.json()
    assert rd["total_pcs"] == 2
    assert rd["maintenance_pcs"] == 1
    assert rd["high_priority_tickets"] == 1
    assert rd["readiness_score_pct"] == 40

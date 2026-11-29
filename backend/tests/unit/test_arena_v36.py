"""Unit tests for Arena OS v3.6: 24-Hour Peak Activity Heatmap."""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_session
from app.core.config import Settings
from app.core.db import Base
from app.main import create_app
from app.models.club import DEFAULT_TIMEZONE, Club, Pc, Zone
from app.models.kiosk import GamingSession, SessionStatus, Transaction
from app.models.organization import Organization
from app.models.user import IdentityStatus, User


@pytest.fixture
async def v36_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v36_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    tz = ZoneInfo(DEFAULT_TIMEZONE)
    peak_dt = datetime(2026, 6, 15, 20, 30, tzinfo=tz).astimezone(UTC)
    off_dt = datetime(2026, 6, 15, 11, 15, tzinfo=tz).astimezone(UTC)

    async with session_factory() as s:
        org = Organization(name="Arena Org")
        s.add(org)
        await s.flush()
        club = Club(
            organization_id=org.id,
            name="Arena Heat",
            city="Almaty",
            address="Abay 1",
            timezone=DEFAULT_TIMEZONE,
        )
        user = User(
            username="heat_player",
            phone="+77029998877",
            password_hash="x",
            balance_kzt=3000,
            role="player",
            identity_status=IdentityStatus.UNVERIFIED,
        )
        s.add_all([club, user])
        await s.flush()
        zone = Zone(club_id=club.id, name="Standard", price_per_hour_kzt=800)
        s.add(zone)
        await s.flush()
        pc = Pc(club_id=club.id, zone_id=zone.id, label="PC-01")
        s.add(pc)
        await s.flush()
        s.add_all(
            [
                GamingSession(
                    user_id=user.id,
                    pc_id=pc.id,
                    start_time=peak_dt,
                    remaining_seconds=1800,
                    status=SessionStatus.COMPLETED,
                ),
                GamingSession(
                    user_id=user.id,
                    pc_id=pc.id,
                    start_time=peak_dt,
                    remaining_seconds=1800,
                    status=SessionStatus.COMPLETED,
                ),
                GamingSession(
                    user_id=user.id,
                    pc_id=pc.id,
                    start_time=off_dt,
                    remaining_seconds=1800,
                    status=SessionStatus.COMPLETED,
                ),
                Transaction(
                    id=uuid.uuid4(),
                    user_id=user.id,
                    pc_id=pc.id,
                    amount_kzt=2500,
                    type="DEPOSIT",
                    description="Peak Hour Deposit",
                    status="SUCCEEDED",
                    created_at=peak_dt,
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
async def test_hourly_activity_heatmap(v36_client: httpx.AsyncClient) -> None:
    """Verify 24-hour bucketing, peak hour detection, and local revenue aggregation."""
    res = await v36_client.get("/api/admin/analytics/hourly-activity")
    assert res.status_code == 200
    data = res.json()
    assert data["version"] == "3.6.0"
    assert len(data["hours"]) == 24
    assert data["total_sessions"] == 3
    assert data["peak_hour"] == "20:00"
    assert data["peak_sessions"] == 2
    assert data["hours"][20]["revenue_kzt"] == 2500
    assert data["hours"][11]["sessions"] == 1

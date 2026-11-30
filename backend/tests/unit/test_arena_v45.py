"""Unit tests for Arena OS v4.5: Top Played Arena Games Telemetry Leaderboard."""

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
from app.models.kiosk import GamingSession, SessionStatus
from app.models.organization import Organization
from app.models.user import IdentityStatus, User


@pytest.fixture
async def v45_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v45_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    now_utc = datetime.now(UTC)
    async with session_factory() as s:
        org = Organization(name="GameStats Org")
        s.add(org)
        await s.flush()
        club = Club(
            organization_id=org.id,
            name="Arena Esports",
            city="Almaty",
            address="Gagarin 12",
            timezone=DEFAULT_TIMEZONE,
        )
        user = User(
            username="cs2_fan",
            phone="+77081112233",
            password_hash="x",
            balance_kzt=4000,
            role="player",
            identity_status=IdentityStatus.UNVERIFIED,
        )
        s.add_all([club, user])
        await s.flush()
        zone = Zone(club_id=club.id, name="Standard", price_per_hour_kzt=800)
        s.add(zone)
        await s.flush()
        pc = Pc(
            club_id=club.id,
            zone_id=zone.id,
            label="PC-01",
            session_status="BUSY",
            current_game="Counter-Strike 2",
        )
        s.add(pc)
        await s.flush()
        for game in ("Counter-Strike 2", "Counter-Strike 2", "Dota 2"):
            s.add(
                GamingSession(
                    user_id=user.id,
                    pc_id=pc.id,
                    start_time=now_utc,
                    remaining_seconds=1800,
                    status=SessionStatus.COMPLETED,
                    active_game=game,
                )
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
async def test_top_played_games_telemetry(v45_client: httpx.AsyncClient) -> None:
    """Verify Top Played Games ranks sessions, share %, and live station count."""
    res = await v45_client.get("/api/admin/analytics/top-games")
    assert res.status_code == 200
    data = res.json()
    assert data["version"] == "4.5.0"
    assert data["total_sessions"] == 3
    assert data["live_gamers"] == 1
    assert data["games"][0]["game"] == "Counter-Strike 2"
    assert data["games"][0]["sessions_count"] == 2
    assert data["games"][0]["live_now"] == 1

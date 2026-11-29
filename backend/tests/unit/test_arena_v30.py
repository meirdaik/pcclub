"""Unit & API tests for Arena OS v3.0 infrastructure health matrix."""

from collections.abc import AsyncIterator
from datetime import datetime
from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_session
from app.core.config import Settings
from app.core.db import Base
from app.main import create_app
from app.models.club import Club, Pc, Zone
from app.models.organization import Organization


@pytest.fixture
async def v30_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v30_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as s:
        org = Organization(name="Arena Pro")
        s.add(org)
        await s.flush()
        club = Club(
            organization_id=org.id,
            name="Cyber Arena",
            city="Almaty",
            address="Abay 150",
            timezone="Asia/Almaty",
            is_active=True,
        )
        s.add(club)
        await s.flush()
        zone = Zone(club_id=club.id, name="Standard", price_per_hour_kzt=1000, is_active=True)
        s.add(zone)
        await s.flush()
        s.add(
            Pc(
                club_id=club.id,
                zone_id=zone.id,
                label="PC #1",
                name="PC-01",
                session_status="FREE",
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


async def test_system_health_matrix_v30(v30_client: httpx.AsyncClient) -> None:
    res = await v30_client.get("/api/system/health-matrix")
    assert res.status_code == 200
    data = res.json()
    assert data["version"] == "3.0.0"
    assert data["status"] == "HEALTHY"
    assert data["db_connected"] is True
    assert data["uptime_seconds"] >= 0
    assert data["total_pcs"] == 1
    assert datetime.fromisoformat(data["checked_at"])

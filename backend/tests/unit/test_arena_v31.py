"""Unit & API tests for Arena OS v3.1: Happy Hour Flash Sale & Player Play History."""

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_session
from app.core.config import Settings
from app.core.db import Base
from app.core.security import hash_password
from app.main import create_app
from app.models.club import Club, Pc, Zone
from app.models.kiosk import GamingSession, SessionStatus, Transaction
from app.models.organization import Organization
from app.models.user import IdentityStatus, User


@pytest.fixture
async def v31_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v31_test.db"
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
        pc1 = Pc(
            club_id=club.id,
            zone_id=zone.id,
            label="PC #1",
            name="PC-01",
            session_status="BUSY",
        )
        s.add(pc1)

        p1 = User(
            username="history_ace",
            phone="+77014445566",
            password_hash=hash_password("pass1234"),
            balance_kzt=3000,
            role="player",
            identity_status=IdentityStatus.UNVERIFIED,
        )
        s.add(p1)
        await s.flush()
        s.add_all(
            [
                GamingSession(
                    user_id=p1.id,
                    pc_id=pc1.id,
                    start_time=datetime.now(UTC),
                    remaining_seconds=3600,
                    status=SessionStatus.ACTIVE,
                    active_game="Counter-Strike 2",
                ),
                Transaction(
                    user_id=p1.id,
                    amount_kzt=3000,
                    type="DEPOSIT",
                    description="Initial Top-Up",
                    status="SUCCEEDED",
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


async def test_happy_hour_flash_sale_and_player_history(
    v31_client: httpx.AsyncClient,
) -> None:
    on_res = await v31_client.post(
        "/api/admin/happy-hour",
        json={"active": True, "discount_pct": 25, "label": "Night Frag Sale"},
    )
    assert on_res.status_code == 200
    assert on_res.json()["active"] is True
    assert on_res.json()["discount_pct"] == 25

    hh = await v31_client.get("/api/arena/happy-hour")
    assert hh.status_code == 200 and hh.json()["active"] is True

    ticker = await v31_client.get("/api/arena/ticker")
    assert any(it["tag"] == "SALE" for it in ticker.json()["items"])

    # Disable after check so global in-memory state returns clean
    off_res = await v31_client.post(
        "/api/admin/happy-hour",
        json={"active": False, "discount_pct": 20, "label": "Cyber Flash Happy Hour"},
    )
    assert off_res.status_code == 200 and off_res.json()["active"] is False

    hist = await v31_client.get("/api/players/history_ace/history")
    assert hist.status_code == 200
    h_data = hist.json()
    assert h_data["total_sessions"] == 1
    assert h_data["sessions"][0]["pc_label"] == "PC #1"
    assert len(h_data["recent_transactions"]) == 1

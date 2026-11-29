"""Unit & API tests for Arena OS v2.7: LAN Squad LFG, Self Seat Switch & Shift Notes."""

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
from app.models.kiosk import GamingSession, SessionStatus
from app.models.organization import Organization
from app.models.user import IdentityStatus, User
from app.services.pc_session import PcSessionManager, get_pc_session_manager


@pytest.fixture
async def v27_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v27_test.db"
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
        std_zone = Zone(club_id=club.id, name="Standard", price_per_hour_kzt=1000, is_active=True)
        vip_zone = Zone(club_id=club.id, name="VIP", price_per_hour_kzt=1500, is_active=True)
        s.add_all([std_zone, vip_zone])
        await s.flush()

        pc1 = Pc(
            club_id=club.id,
            zone_id=std_zone.id,
            label="PC #1",
            name="PC-01",
            session_status="BUSY",
        )
        pc2 = Pc(
            club_id=club.id,
            zone_id=std_zone.id,
            label="PC #2",
            name="PC-02",
            session_status="FREE",
        )
        pc9 = Pc(
            club_id=club.id,
            zone_id=vip_zone.id,
            label="PC #9",
            name="PC-09",
            session_status="FREE",
        )
        s.add_all([pc1, pc2, pc9])
        await s.flush()

        p1 = User(
            username="squad_cap",
            phone="+77015551122",
            password_hash=hash_password("pass1234"),
            balance_kzt=5000,
            role="player",
            identity_status=IdentityStatus.UNVERIFIED,
        )
        s.add(p1)
        await s.flush()

        s.add(
            GamingSession(
                user_id=p1.id,
                pc_id=pc1.id,
                start_time=datetime.now(UTC),
                remaining_seconds=3600,
                status=SessionStatus.ACTIVE,
            )
        )
        await s.commit()

    custom_settings = Settings(_env_file=None, environment="test")
    local_mgr = PcSessionManager()
    app = create_app(custom_settings)

    async def _override_session() -> AsyncIterator[AsyncSession]:
        async with session_factory() as s:
            yield s

    app.dependency_overrides[get_session] = _override_session
    app.dependency_overrides[get_pc_session_manager] = lambda: local_mgr
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
    await engine.dispose()


async def test_lfg_squad_board_self_switch_and_shift_notes(
    v27_client: httpx.AsyncClient,
) -> None:
    # 1. LAN Squad LFG create, join, full, close
    created = await v27_client.post(
        "/api/lfg",
        json={
            "creator_username": "squad_cap",
            "pc_label": "PC #1",
            "game": "Counter-Strike 2",
            "slots_needed": 2,
            "rank_note": "Faceit LvL 7+",
        },
    )
    assert created.status_code == 201
    post_id = created.json()["post"]["id"]

    joined = await v27_client.post(
        f"/api/lfg/{post_id}/join",
        json={"username": "awp_star"},
    )
    assert joined.status_code == 200
    assert joined.json()["post"]["status"] == "FULL"
    assert len(joined.json()["post"]["members"]) == 2

    listing = await v27_client.get("/api/lfg")
    assert listing.status_code == 200 and len(listing.json()) == 1

    # 2. Player self seat switch: reject Standard -> VIP (403), allow Standard -> Standard (200)
    vip_denied = await v27_client.post(
        "/api/pc/pc-001/self-switch",
        json={"target_pc_id": "pc-009"},
    )
    assert vip_denied.status_code == 403

    moved = await v27_client.post(
        "/api/pc/pc-001/self-switch",
        json={"target_pc_id": "pc-002"},
    )
    assert moved.status_code == 200
    assert moved.json()["to_pc"] == "PC #2"

    # 3. Cashier live shift handover note save
    note_res = await v27_client.patch(
        "/api/admin/shift/notes",
        json={"notes": "Cashier verified POS float 50,000 KZT", "cashier_name": "Asel"},
    )
    assert note_res.status_code == 200
    assert "POS float 50,000 KZT" in note_res.json()["notes"]

    # 4. Arena Live Ticker feed v2.8
    ticker_res = await v27_client.get("/api/arena/ticker")
    assert ticker_res.status_code == 200
    ticker_data = ticker_res.json()
    assert ticker_data["version"] == "2.8.0"
    assert len(ticker_data["items"]) >= 1
    assert any(it["tag"] == "ARENA" for it in ticker_data["items"])

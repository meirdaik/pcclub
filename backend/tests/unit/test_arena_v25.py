"""Unit and API tests for Arena OS v2.5: Leaderboard, Live Board, Tickets, CSV Export, TV."""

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
from app.services.pc_session import PcSessionManager, get_pc_session_manager


@pytest.fixture
async def v25_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v25_test.db"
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
            session_status="FREE",
        )
        s.add(pc1)

        p1 = User(
            username="pro_gamer",
            phone="+77011112233",
            password_hash=hash_password("pass1234"),
            balance_kzt=5000,
            role="player",
            identity_status=IdentityStatus.UNVERIFIED,
        )
        s.add(p1)
        await s.flush()
        s.add(
            Transaction(
                user_id=p1.id,
                pc_id=pc1.id,
                amount_kzt=35_000,
                type="DEPOSIT",
                description="Kaspi Deposit",
                status="SUCCEEDED",
            )
        )
        s.add(
            GamingSession(
                user_id=p1.id,
                pc_id=pc1.id,
                remaining_seconds=0,
                status=SessionStatus.COMPLETED,
                start_time=datetime.now(UTC),
            )
        )
        await s.commit()

    app = create_app(Settings(_env_file=None, environment="test"))
    manager = PcSessionManager()

    async def _override_session() -> AsyncIterator[AsyncSession]:
        async with session_factory() as s:
            yield s

    app.dependency_overrides[get_session] = _override_session
    app.dependency_overrides[get_pc_session_manager] = lambda: manager

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
    await engine.dispose()


async def test_leaderboard_and_live_board(v25_client: httpx.AsyncClient) -> None:
    hof = await v25_client.get("/api/leaderboard")
    assert hof.status_code == 200
    body = hof.json()
    assert body["summary"]["total_pcs"] == 1
    assert body["players"][0]["username"] == "pro_gamer"
    assert body["players"][0]["tier"] == "Gold"
    assert "🥇 Gold Grinder" in body["players"][0]["badges"]

    board = await v25_client.get("/api/arena/live-board")
    assert board.status_code == 200
    assert board.json()["total_pcs"] == 1
    assert board.json()["stations"][0]["label"] == "PC #1"


async def test_maintenance_ticket_lifecycle_and_csv_export_and_tv(
    v25_client: httpx.AsyncClient,
) -> None:
    rep = await v25_client.post(
        "/api/pc/pc-001/report-issue",
        json={
            "reported_by": "pro_gamer",
            "category": "Peripherals",
            "description": "Mouse scroll wheel double clicking",
            "priority": "HIGH",
        },
    )
    assert rep.status_code == 201
    tid = rep.json()["ticket"]["id"]

    tickets = await v25_client.get("/api/admin/tickets")
    assert tickets.status_code == 200
    assert tickets.json()[0]["status"] == "OPEN"

    upd = await v25_client.patch(
        f"/api/admin/tickets/{tid}",
        json={"status": "RESOLVED", "resolution_note": "Swapped spare Logi mouse"},
    )
    assert upd.status_code == 200 and upd.json()["status"] == "RESOLVED"

    csv_res = await v25_client.get("/api/admin/reports/export-csv")
    assert csv_res.status_code == 200
    assert "text/csv" in csv_res.headers["content-type"]
    assert csv_res.content.startswith(b"\xef\xbb\xbf")
    text = csv_res.content.decode("utf-8-sig")
    assert "pro_gamer" in text and "35000" in text

    tv_res = await v25_client.get("/tv")
    assert tv_res.status_code == 200
    assert "LIVE SPECTATOR BOARD" in tv_res.text

"""Unit and API tests for Arena OS v2.9: Executive Digest & Station Health Diagnostics."""

from collections.abc import AsyncIterator
from datetime import datetime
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
from app.models.kiosk import MaintenanceTicket, Transaction
from app.models.organization import Organization
from app.models.user import IdentityStatus, User
from app.services.pc_session import PcSessionManager, get_pc_session_manager


@pytest.fixture
async def v29_client(
    tmp_path: Path,
) -> AsyncIterator[tuple[httpx.AsyncClient, PcSessionManager]]:
    db_file = tmp_path / "arena_v29_test.db"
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
            username="gold_star",
            phone="+77013334455",
            password_hash=hash_password("pass1234"),
            balance_kzt=2000,
            role="player",
            identity_status=IdentityStatus.UNVERIFIED,
        )
        s.add(p1)
        await s.flush()
        s.add(
            Transaction(
                user_id=p1.id,
                amount_kzt=60000,
                type="DEPOSIT",
                description="Gold Tier Deposit",
                status="SUCCEEDED",
            )
        )
        s.add(
            MaintenanceTicket(
                pc_id="pc-001",
                pc_label="PC #1",
                reported_by="gold_star",
                category="Audio",
                description="Test open ticket",
                priority="LOW",
                status="OPEN",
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
        yield client, local_mgr
    await engine.dispose()


async def test_executive_digest_and_station_diagnostics(
    v29_client: tuple[httpx.AsyncClient, PcSessionManager],
) -> None:
    client, local_mgr = v29_client

    digest_res = await client.get("/api/admin/reports/executive-digest")
    assert digest_res.status_code == 200
    digest = digest_res.json()
    assert digest["version"] == "2.9.0"
    assert digest["loyalty_tiers"]["Gold"] >= 1
    assert digest["maintenance_sla"]["open"] >= 1

    # Simulate overheating CPU -> health_grade CRITICAL
    local_mgr.update_telemetry("pc-001", {"cpu_usage": 98, "memory_usage": 50, "gpu_usage": 70})
    diag = await client.post("/api/pc/pc-001/diagnostics")
    assert diag.status_code == 200
    d_data = diag.json()
    assert d_data["thermal_alert"] is True
    assert d_data["health_grade"] == "CRITICAL"
    assert datetime.fromisoformat(d_data["checked_at"])

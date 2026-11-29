"""Unit and API tests for Arena OS v2.6: Active Receipt, Bulk Extend, Thermal Alerts."""

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_session
from app.core.config import Settings
from app.core.db import Base
from app.core.security import hash_password
from app.main import create_app
from app.models.club import Club, Pc, Zone
from app.models.kiosk import (
    AuditLog,
    GamingSession,
    SessionStatus,
    SnackOrder,
    Tariff,
    Transaction,
)
from app.models.organization import Organization
from app.models.user import IdentityStatus, User
from app.services.pc_session import PcSessionManager, get_pc_session_manager


@pytest.fixture
async def v26_client(
    tmp_path: Path,
) -> AsyncIterator[tuple[httpx.AsyncClient, async_sessionmaker[AsyncSession], PcSessionManager]]:
    db_file = tmp_path / "arena_v26_test.db"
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
        pc9 = Pc(
            club_id=club.id,
            zone_id=vip_zone.id,
            label="PC #9",
            name="PC-09",
            session_status="BUSY",
        )
        s.add_all([pc1, pc9])
        await s.flush()

        tariff = Tariff(
            club_id=club.id,
            name="1H Std",
            zone="Standard",
            duration_minutes=60,
            price_kzt=1000,
        )
        s.add(tariff)
        await s.flush()

        p1 = User(
            username="receipt_pro",
            phone="+77012223344",
            password_hash=hash_password("pass1234"),
            balance_kzt=4000,
            role="player",
            identity_status=IdentityStatus.UNVERIFIED,
        )
        p2 = User(
            username="vip_pro",
            phone="+77019998877",
            password_hash=hash_password("pass1234"),
            balance_kzt=8000,
            role="player",
            identity_status=IdentityStatus.UNVERIFIED,
        )
        s.add_all([p1, p2])
        await s.flush()

        s.add_all(
            [
                Transaction(
                    user_id=p1.id,
                    pc_id=pc1.id,
                    amount_kzt=6000,
                    type="DEPOSIT",
                    description="Kaspi Deposit",
                    status="SUCCEEDED",
                ),
                GamingSession(
                    user_id=p1.id,
                    pc_id=pc1.id,
                    tariff_id=tariff.id,
                    start_time=datetime.now(UTC),
                    remaining_seconds=3600,
                    status=SessionStatus.ACTIVE,
                ),
                GamingSession(
                    user_id=p2.id,
                    pc_id=pc9.id,
                    start_time=datetime.now(UTC),
                    remaining_seconds=1800,
                    status=SessionStatus.ACTIVE,
                ),
                SnackOrder(
                    user_id=p1.id,
                    pc_id="pc-001",
                    items=[{"name": "Red Bull", "quantity": 1, "price_kzt": 1200}],
                    amount_kzt=1200,
                    description="1x Red Bull",
                    status="DELIVERED",
                ),
            ]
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
        yield client, session_factory, local_mgr
    await engine.dispose()


async def test_active_session_receipt_and_bulk_zone_extend_and_thermal_alert(
    v26_client: tuple[
        httpx.AsyncClient, async_sessionmaker[AsyncSession], PcSessionManager
    ],
) -> None:
    client, session_factory, local_mgr = v26_client

    receipt_res = await client.get("/api/pc/pc-001/active-receipt")
    assert receipt_res.status_code == 200
    receipt = receipt_res.json()
    assert receipt["username"] == "receipt_pro"
    assert receipt["session_cost_kzt"] == 1000
    assert receipt["bar_total_kzt"] == 1200
    assert receipt["total_spent_kzt"] == 2200
    assert len(receipt["bar_orders"]) == 1

    # VIP-only bulk compensation extend should affect PC #9 but not PC #1
    vip_ext = await client.post(
        "/api/admin/pcs/bulk-extend",
        json={"zone": "VIP", "minutes": 15, "reason": "VIP server lag gift"},
    )
    assert vip_ext.status_code == 200
    vip_data = vip_ext.json()
    assert vip_data["affected_count"] == 1
    assert vip_data["affected_pcs"] == ["PC #9"]

    async with session_factory() as s:
        sess1 = await s.scalar(
            select(GamingSession).where(GamingSession.remaining_seconds == 3600)
        )
        sess9 = await s.scalar(
            select(GamingSession).where(GamingSession.remaining_seconds == 2700)
        )
        assert sess1 is not None and sess9 is not None
        audit = await s.scalar(
            select(AuditLog).where(AuditLog.action == "BULK_COMPENSATION_EXTEND")
        )
        assert audit is not None

    # Thermal high-load alert detection on CPU >= 95
    local_mgr.update_telemetry("pc-001", {"cpu_usage": 97, "memory_usage": 60, "gpu_usage": 80})
    pcs_res = await client.get("/api/admin/pcs")
    assert pcs_res.status_code == 200
    pc1_row = next(p for p in pcs_res.json() if p["pc_id"] == "pc-001")
    assert pc1_row["thermal_alert"] is True

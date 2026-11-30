"""Unit tests for Arena OS v4.7: Bulk Maintenance Recovery."""

from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_session
from app.core.config import Settings
from app.core.db import Base
from app.main import create_app
from app.models.club import Club, Pc, PcStatus, Zone
from app.models.kiosk import AuditLog, MaintenanceTicket
from app.models.organization import Organization


@pytest.fixture
async def v47_client(tmp_path: Path) -> AsyncIterator[tuple[httpx.AsyncClient, async_sessionmaker]]:
    db_file = tmp_path / "arena_v47_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as s:
        org = Organization(name="ArenaTestOrg")
        s.add(org)
        await s.flush()

        club = Club(
            organization_id=org.id,
            name="Arena Main",
            city="Almaty",
            address="Abay 1",
        )
        s.add(club)
        await s.flush()

        zone = Zone(club_id=club.id, name="Standard", price_per_hour_kzt=800)
        s.add(zone)
        await s.flush()

        pc1 = Pc(club_id=club.id, zone_id=zone.id, label="PC #1", status=PcStatus.MAINTENANCE)
        pc2 = Pc(club_id=club.id, zone_id=zone.id, label="PC #2", status=PcStatus.MAINTENANCE)
        pc3 = Pc(club_id=club.id, zone_id=zone.id, label="PC #3", status=PcStatus.ACTIVE)
        s.add_all([pc1, pc2, pc3])
        await s.flush()

        ticket = MaintenanceTicket(
            pc_id=str(pc1.id),
            pc_label="PC #1",
            reported_by="player1",
            category="Peripherals",
            description="Mouse double clicking",
            priority="HIGH",
            status="OPEN",
        )
        s.add(ticket)
        await s.commit()

    app = create_app(Settings(_env_file=None, environment="test"))  # type: ignore[arg-type]

    async def _override() -> AsyncIterator[AsyncSession]:
        async with session_factory() as s:
            yield s

    app.dependency_overrides[get_session] = _override
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client, session_factory
    await engine.dispose()


async def test_bulk_maintenance_recovery(
    v47_client: tuple[httpx.AsyncClient, async_sessionmaker],
) -> None:
    client, session_factory = v47_client
    res = await client.post("/api/admin/maintenance/clear-all?resolve_open_tickets=true")
    assert res.status_code == 200
    data = res.json()
    assert data["version"] == "4.7.0"
    assert data["restored_pcs"] == 2
    assert set(data["restored_labels"]) == {"PC #1", "PC #2"}
    assert data["resolved_tickets"] == 1

    async with session_factory() as s:
        pcs = (await s.scalars(select(Pc))).all()
        assert all(pc.status == PcStatus.ACTIVE for pc in pcs)
        logs = (
            await s.scalars(
                select(AuditLog).where(AuditLog.action == "MAINTENANCE_CLEAR_ALL")
            )
        ).all()
        assert len(logs) == 1

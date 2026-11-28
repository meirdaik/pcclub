"""Automated API tests for club operations: CRM, wallet top-up, pause/resume, tariffs, analytics."""

from collections.abc import AsyncIterator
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
from app.models.kiosk import Tariff
from app.models.organization import Organization
from app.models.user import IdentityStatus, User
from app.services.pc_session import PcSessionManager, get_pc_session_manager


@pytest.fixture
async def ops_client(tmp_path: Path) -> AsyncIterator[tuple[httpx.AsyncClient, PcSessionManager]]:
    db_file = tmp_path / "ops_test.db"
    engine = create_async_engine(
        f"sqlite+aiosqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_maker = async_sessionmaker(engine, expire_on_commit=False)

    # Seed minimal baseline club, 10 PCs, users, and tariffs
    async with session_maker() as s:
        org = Organization(name="Test Arena Org")
        s.add(org)
        await s.flush()
        club = Club(
            organization_id=org.id,
            name="Test Arena",
            city="Almaty",
            address="Abay 1",
            timezone="Asia/Almaty",
            is_active=True,
        )
        s.add(club)
        await s.flush()
        std_zone = Zone(club_id=club.id, name="Standard", price_per_hour_kzt=1000, is_active=True)
        vip_zone = Zone(club_id=club.id, name="VIP", price_per_hour_kzt=1500, is_active=True)
        s.add_all([std_zone, vip_zone])
        await s.flush()

        for i in range(1, 11):
            s.add(
                Pc(
                    club_id=club.id,
                    zone_id=vip_zone.id if i > 8 else std_zone.id,
                    label=f"PC #{i}",
                    name=f"PC-{i:02d}",
                    session_status="FREE",
                    remaining_seconds=0,
                    specs={"cpu": "i7-14700K"},
                )
            )

        s.add_all(
            [
                User(
                    username="player1",
                    phone="+77011111111",
                    password_hash=hash_password("player123"),
                    balance_kzt=3000,
                    role="player",
                    identity_status=IdentityStatus.UNVERIFIED,
                ),
                User(
                    username="admin",
                    phone="+77000000000",
                    password_hash=hash_password("admin123"),
                    balance_kzt=99999,
                    role="admin",
                    identity_status=IdentityStatus.UNVERIFIED,
                ),
                Tariff(
                    club_id=club.id,
                    name="1 Hour Standard",
                    zone="Standard",
                    duration_minutes=60,
                    price_kzt=1000,
                    is_active=True,
                ),
            ]
        )
        await s.commit()

    manager = PcSessionManager()
    app = create_app(Settings(_env_file=None, environment="dev"))

    async def _override_session() -> AsyncIterator[AsyncSession]:
        async with session_maker() as s:
            yield s

    app.dependency_overrides[get_session] = _override_session
    app.dependency_overrides[get_pc_session_manager] = lambda: manager

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client, manager

    await engine.dispose()


async def test_natural_pc_sorting_order(
    ops_client: tuple[httpx.AsyncClient, PcSessionManager],
) -> None:
    client, _ = ops_client
    res = await client.get("/api/admin/pcs")
    assert res.status_code == 200
    labels = [pc["label"] for pc in res.json()]
    assert labels == [f"PC #{i}" for i in range(1, 11)]


async def test_player_crm_registration_topup_and_block(
    ops_client: tuple[httpx.AsyncClient, PcSessionManager],
) -> None:
    client, _ = ops_client

    # Register walk-in gamer
    create_res = await client.post(
        "/api/admin/users",
        json={
            "username": "s1mple_kz",
            "phone": "+77075551234",
            "password": "secret",
            "first_name": "Oleksandr",
            "initial_balance_kzt": 2000,
            "payment_method": "KASPI",
        },
    )
    assert create_res.status_code == 201
    user_id = create_res.json()["user"]["id"]
    assert create_res.json()["user"]["balance_kzt"] == 2000

    # Duplicate username rejected with 409
    dup_res = await client.post(
        "/api/admin/users",
        json={"username": "s1mple_kz", "phone": "+77075559999", "password": "secret"},
    )
    assert dup_res.status_code == 409

    # Top up balance via Cashier
    topup_res = await client.post(
        f"/api/admin/users/{user_id}/topup",
        json={"amount_kzt": 3500, "method": "CASH", "note": "Desk cash"},
    )
    assert topup_res.status_code == 200
    assert topup_res.json()["data"]["balance_kzt"] == 5500

    # Transactions ledger reflects both initial deposit and cashier top-up
    tx_res = await client.get(f"/api/admin/users/{user_id}/transactions")
    assert tx_res.status_code == 200
    assert len(tx_res.json()) == 2

    # Block user prevents unlock
    blk_res = await client.post(f"/api/admin/users/{user_id}/block", json={"is_blocked": True})
    assert blk_res.status_code == 200
    blocked_unlock = await client.post(
        "/api/pc/pc-001/unlock",
        json={"username": "s1mple_kz", "password": "secret", "remaining_seconds": 3600},
    )
    assert blocked_unlock.status_code == 403


async def test_balance_deduction_pause_resume_extend_and_lock(
    ops_client: tuple[httpx.AsyncClient, PcSessionManager],
) -> None:
    client, _ = ops_client

    # Unlock with balance deduction (3000 - 1000 = 2000)
    unlock = await client.post(
        "/api/pc/pc-001/unlock",
        json={
            "username": "player1",
            "password": "player123",
            "remaining_seconds": 3600,
            "charge_balance": True,
        },
    )
    assert unlock.status_code == 200
    assert unlock.json()["data"]["balance_kzt"] == 2000

    # Pause session
    pause = await client.post("/api/pc/pc-001/pause")
    assert pause.status_code == 200
    assert pause.json()["data"]["status"] == "PAUSED"

    pcs = (await client.get("/api/admin/pcs")).json()
    pc1 = next(p for p in pcs if p["pc_id"] == "pc-001")
    assert pc1["status"] == "PAUSED"

    # Resume session
    resume = await client.post("/api/pc/pc-001/resume")
    assert resume.status_code == 200
    assert resume.json()["data"]["status"] == "BUSY"

    # Self-extend from wallet balance (+30m = 500 KZT -> balance 1500)
    ext = await client.post(
        "/api/pc/pc-001/extend",
        json={"additional_seconds": 1800, "charge_balance": True},
    )
    assert ext.status_code == 200
    assert ext.json()["data"]["balance_kzt"] == 1500
    assert ext.json()["data"]["remaining_seconds"] >= 5300

    # Insufficient balance self-extend returns 402
    poor_ext = await client.post(
        "/api/pc/pc-001/extend",
        json={"additional_seconds": 36000, "charge_balance": True},
    )
    assert poor_ext.status_code == 402

    # Lock closes session cleanly
    lock = await client.post("/api/pc/pc-001/lock")
    assert lock.status_code == 200
    pcs_after = (await client.get("/api/admin/pcs")).json()
    pc1_after = next(p for p in pcs_after if p["pc_id"] == "pc-001")
    assert pc1_after["remaining_seconds"] == 0


async def test_tariff_crud_reservations_orders_and_analytics(
    ops_client: tuple[httpx.AsyncClient, PcSessionManager],
) -> None:
    client, _ = ops_client

    # Create tariff
    created = await client.post(
        "/api/admin/tariffs",
        json={
            "name": "Morning Bootcamp 4h",
            "zone": "VIP",
            "duration_minutes": 240,
            "price_kzt": 4800,
        },
    )
    assert created.status_code == 201
    t_id = created.json()["id"]

    # Update tariff
    updated = await client.put(f"/api/admin/tariffs/{t_id}", json={"price_kzt": 4500})
    assert updated.status_code == 200
    assert updated.json()["price_kzt"] == 4500

    # Delete (deactivate) tariff
    deleted = await client.delete(f"/api/admin/tariffs/{t_id}")
    assert deleted.status_code == 200
    tariffs = (await client.get("/api/admin/tariffs")).json()
    assert all(t["id"] != t_id for t in tariffs)

    # Reserve & cancel reservation on PC #3
    res = await client.post(
        "/api/pc/pc-003/reserve",
        json={"username": "player1", "duration_minutes": 30},
    )
    assert res.status_code == 200
    pcs = (await client.get("/api/admin/pcs")).json()
    pc3 = next(p for p in pcs if p["pc_id"] == "pc-003")
    assert pc3["status"] == "RESERVED"

    cancel_res = await client.delete("/api/pc/pc-003/reserve")
    assert cancel_res.status_code == 200

    # Order snack & check station orders + analytics + shift history
    order_res = await client.post(
        "/api/pc/pc-002/order",
        json={
            "items": [{"name": "Red Bull", "quantity": 2, "price_kzt": 1200}],
            "total_kzt": 2400,
            "username": "player1",
            "pay_from_balance": True,
        },
    )
    assert order_res.status_code == 200
    assert order_res.json()["data"]["balance_kzt"] == 600
    order_id = order_res.json()["data"]["order_id"]

    st_orders = (await client.get("/api/pc/pc-002/orders")).json()
    assert len(st_orders) == 1
    assert st_orders[0]["id"] == order_id

    deliver = await client.post(
        f"/api/admin/orders/{order_id}/status", json={"status": "DELIVERED"}
    )
    assert deliver.status_code == 200

    analytics = (await client.get("/api/admin/analytics")).json()
    assert analytics["totals"]["delivered_orders"] == 1
    assert analytics["totals"]["order_revenue_kzt"] >= 2400
    assert len(analytics["top_snacks"]) == 1
    assert analytics["occupancy"]["total_pcs"] == 10

    shifts = (await client.get("/api/admin/shifts")).json()
    assert len(shifts) >= 1

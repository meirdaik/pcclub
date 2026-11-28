"""Unit & API tests for Phase 2 Esports Arena OS features:
Loyalty Tiers & Cashback, Promo Vouchers, Bar POS Inventory, Kaspi QR Top-Up,
KZ 22:00 Minor Curfew Compliance, Esports Tournament Brackets, Audit Logs & Bulk Actions.
"""

from collections.abc import AsyncIterator
from datetime import date
from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_session
from app.core.config import Settings
from app.core.db import Base
from app.core.security import hash_password
from app.domain.loyalty import (
    advance_bracket_winner,
    build_single_elimination_bracket,
    calculate_cashback_kzt,
    compute_loyalty_tier,
)
from app.main import create_app
from app.models.club import Club, Pc, Zone
from app.models.kiosk import BarProduct, PromoCode, Transaction
from app.models.organization import Organization
from app.models.user import IdentityStatus, User
from app.services.pc_session import PcSessionManager, get_pc_session_manager

# ------------------------------------------------------------------
# Pure Domain Unit Tests
# ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("spend", "expected_tier", "expected_pct"),
    [
        (0, "Bronze", 0),
        (9_999, "Bronze", 0),
        (10_000, "Silver", 5),
        (29_999, "Silver", 5),
        (30_000, "Gold", 10),
        (79_999, "Gold", 10),
        (80_000, "Immortal VIP", 15),
        (250_000, "Immortal VIP", 15),
    ],
)
def test_loyalty_tier_boundaries(spend: int, expected_tier: str, expected_pct: int) -> None:
    info = compute_loyalty_tier(spend)
    assert info.tier == expected_tier
    assert info.cashback_pct == expected_pct
    if expected_tier == "Immortal VIP":
        assert info.next_tier is None
        assert info.progress_pct == 100
    else:
        assert info.next_tier is not None
        assert 0 <= info.progress_pct <= 100


def test_cashback_calculation() -> None:
    assert calculate_cashback_kzt(5000, 0) == 0
    assert calculate_cashback_kzt(5000, 10_000) == 250  # 5%
    assert calculate_cashback_kzt(5000, 30_000) == 500  # 10%
    assert calculate_cashback_kzt(4000, 100_000) == 600  # 15%
    assert calculate_cashback_kzt(-1000, 100_000) == 0


def test_single_elimination_bracket_with_bye_and_advancement() -> None:
    rounds = build_single_elimination_bracket(["Alpha", "Bravo", "Charlie"])
    assert len(rounds) == 2
    assert rounds[0]["round_name"] == "Semifinals"
    assert rounds[1]["round_name"] == "Grand Final"
    # Alpha vs None -> BYE auto-advanced into Grand Final team_a
    assert rounds[0]["matches"][0]["status"] == "BYE"
    assert rounds[1]["matches"][0]["team_a"] == "Alpha"

    # Advance Bravo in Semifinal 2
    rounds, champ = advance_bracket_winner(rounds, "r0-m1", "Bravo")
    assert champ is None
    assert rounds[1]["matches"][0]["team_b"] == "Bravo"
    assert rounds[1]["matches"][0]["status"] == "READY"

    # Advance Alpha in Grand Final -> Crowned Champion!
    rounds, champ = advance_bracket_winner(rounds, "r1-m0", "Alpha")
    assert champ == "Alpha"

    with pytest.raises(ValueError, match="not a participant"):
        advance_bracket_winner(rounds, "r1-m0", "Outsider")


# ------------------------------------------------------------------
# Isolated API Test Fixture
# ------------------------------------------------------------------


@pytest.fixture
async def v2_client(tmp_path: Path) -> AsyncIterator[tuple[httpx.AsyncClient, PcSessionManager]]:
    db_file = tmp_path / "arena_v2_test.db"
    engine = create_async_engine(
        f"sqlite+aiosqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_maker = async_sessionmaker(engine, expire_on_commit=False)

    async with session_maker() as s:
        org = Organization(name="Arena V2 Org")
        s.add(org)
        await s.flush()
        club = Club(
            organization_id=org.id,
            name="Cyber Arena V2",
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

        for i in range(1, 5):
            s.add(
                Pc(
                    club_id=club.id,
                    zone_id=zone.id,
                    label=f"PC #{i}",
                    name=f"PC-{i:02d}",
                    session_status="FREE",
                    remaining_seconds=0,
                    specs={"cpu": "i7-14700K"},
                )
            )

        player = User(
            username="player1",
            phone="+77011111111",
            password_hash=hash_password("player123"),
            balance_kzt=5000,
            role="player",
            birth_date=date(2000, 5, 10),
            identity_status=IdentityStatus.UNVERIFIED,
        )
        minor = User(
            username="kid_gamer",
            phone="+77019998877",
            password_hash=hash_password("123456"),
            balance_kzt=5000,
            role="player",
            birth_date=date(2012, 3, 15),
            identity_status=IdentityStatus.UNVERIFIED,
        )
        s.add_all([player, minor])
        await s.flush()

        # Give player1 30,000 KZT lifetime deposits -> Gold tier (10% cashback!)
        s.add(
            Transaction(
                user_id=player.id,
                amount_kzt=30_000,
                type="DEPOSIT",
                description="Lifetime deposit seed",
                status="SUCCEEDED",
            )
        )
        s.add(
            BarProduct(
                name="Red Bull 250ml",
                category="Drinks",
                price_kzt=1200,
                stock_qty=3,
                low_stock_threshold=2,
                emoji="🥫",
                description="Cold energy drink",
            )
        )
        s.add(
            PromoCode(
                code="GOLD500",
                reward_type="BONUS_KZT",
                value=500,
                max_uses=10,
            )
        )
        s.add(
            PromoCode(
                code="TIME30",
                reward_type="BONUS_MINUTES",
                value=30,
                max_uses=10,
            )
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


async def test_promos_and_loyalty_kaspi_cashback(
    v2_client: tuple[httpx.AsyncClient, PcSessionManager],
) -> None:
    client, _ = v2_client

    # Verify Gold tier loyalty profile
    loy = (await client.get("/api/pc/pc-001/loyalty/player1")).json()
    assert loy["tier"] == "Gold"
    assert loy["cashback_pct"] == 10

    # Redeem BONUS_KZT promo once -> succeeds (+500 -> 5500)
    r1 = await client.post(
        "/api/pc/pc-001/redeem-promo", json={"code": "gold500", "username": "player1"}
    )
    assert r1.status_code == 200
    assert r1.json()["data"]["balance_kzt"] == 5500

    # Double redemption rejected with 409
    r_dup = await client.post(
        "/api/pc/pc-001/redeem-promo", json={"code": "GOLD500", "username": "player1"}
    )
    assert r_dup.status_code == 409

    # Unlock PC #1 then redeem BONUS_MINUTES promo (+30m -> 5400s)
    await client.post(
        "/api/pc/pc-001/unlock", json={"username": "player1", "remaining_seconds": 3600}
    )
    r_time = await client.post(
        "/api/pc/pc-001/redeem-promo", json={"code": "TIME30", "username": "player1"}
    )
    assert r_time.status_code == 200
    assert r_time.json()["data"]["remaining_seconds"] == 5400

    # Self-Service Kaspi QR Top-Up (+2,000 KZT + 10% Gold cashback = +2,200 -> 7,700 KZT!)
    init_res = await client.post(
        "/api/pc/pc-001/kaspi-topup/init", json={"username": "player1", "amount_kzt": 2000}
    )
    assert init_res.status_code == 200
    inv_id = init_res.json()["invoice_id"]
    assert init_res.json()["cashback_preview_kzt"] == 200

    conf_res = await client.post(f"/api/pc/pc-001/kaspi-topup/{inv_id}/confirm")
    assert conf_res.status_code == 200
    assert conf_res.json()["data"]["cashback_kzt"] == 200
    assert conf_res.json()["data"]["balance_kzt"] == 7700


async def test_bar_inventory_deduction_and_restock(
    v2_client: tuple[httpx.AsyncClient, PcSessionManager],
) -> None:
    client, _ = v2_client

    menu = (await client.get("/api/bar/menu")).json()
    assert len(menu) == 1
    prod_id = menu[0]["id"]
    assert menu[0]["stock_qty"] == 3

    # Order 2 cans -> stock becomes 1
    ord1 = await client.post(
        "/api/pc/pc-001/order",
        json={
            "items": [{"name": "Red Bull 250ml", "quantity": 2, "price_kzt": 1200}],
            "total_kzt": 2400,
            "username": "player1",
            "pay_from_balance": True,
        },
    )
    assert ord1.status_code == 200

    # Ordering 2 more exceeds remaining stock (1) -> 400 Out of stock!
    ord2 = await client.post(
        "/api/pc/pc-001/order",
        json={
            "items": [{"name": "Red Bull 250ml", "quantity": 2, "price_kzt": 1200}],
            "total_kzt": 2400,
            "username": "player1",
            "pay_from_balance": True,
        },
    )
    assert ord2.status_code == 400

    # Restock +10 -> stock becomes 11
    restock = await client.post(
        f"/api/admin/bar/products/{prod_id}/restock", json={"delta_qty": 10}
    )
    assert restock.status_code == 200
    assert restock.json()["stock_qty"] == 11


async def test_tournaments_curfew_audit_and_bulk_lock(
    v2_client: tuple[httpx.AsyncClient, PcSessionManager],
) -> None:
    client, _ = v2_client

    # Create tournament with 500 KZT entry fee
    t_res = await client.post(
        "/api/admin/tournaments",
        json={
            "name": "Night CS2 Cup",
            "game": "Counter-Strike 2",
            "format": "1v1",
            "entry_fee_kzt": 500,
            "prize_pool_kzt": 20000,
            "max_teams": 4,
        },
    )
    assert t_res.status_code == 201
    tid = t_res.json()["id"]

    # Register 2 teams
    reg1 = await client.post(
        f"/api/tournaments/{tid}/register",
        json={"team_name": "Team Phoenix", "captain_username": "player1"},
    )
    assert reg1.status_code == 200
    assert reg1.json()["data"]["balance_kzt"] == 4500

    reg2 = await client.post(
        f"/api/tournaments/{tid}/register",
        json={"team_name": "Team Mirage", "captain_username": "kid_gamer"},
    )
    assert reg2.status_code == 200

    # Start bracket & crown Champion
    st_res = await client.post(f"/api/admin/tournaments/{tid}/start")
    assert st_res.status_code == 200
    assert len(st_res.json()["bracket"]) == 1

    adv = await client.post(
        f"/api/admin/tournaments/{tid}/advance",
        json={"match_id": "r0-m0", "winner": "Team Phoenix"},
    )
    assert adv.status_code == 200
    assert adv.json()["champion"] == "Team Phoenix"
    assert adv.json()["status"] == "COMPLETED"

    # Compliance endpoint lists registered minor
    comp = (await client.get("/api/admin/compliance/minors")).json()
    assert comp["total_registered_minors"] == 1
    assert comp["minors"][0]["username"] == "kid_gamer"

    # Bulk lock & audit logs
    bulk = await client.post("/api/admin/bulk/lock-all")
    assert bulk.status_code == 200

    logs = (await client.get("/api/admin/audit-logs")).json()
    actions = {entry["action"] for entry in logs}
    assert "TOURNAMENT_CREATED" in actions
    assert "TOURNAMENT_ADVANCE" in actions
    assert "BULK_LOCK_ALL" in actions

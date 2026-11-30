"""Unit tests for Arena OS v3.7: P2P KZT Gift Transfer & Cashier Wallet Adjustments."""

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
from app.models.user import IdentityStatus, User


@pytest.fixture
async def v37_ctx(tmp_path: Path) -> AsyncIterator[tuple[httpx.AsyncClient, str]]:
    db_file = tmp_path / "arena_v37_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as s:
        alice = User(
            username="alice_v37",
            phone="+77011112233",
            password_hash=hash_password("pass1234"),
            balance_kzt=3000,
            role="player",
            identity_status=IdentityStatus.UNVERIFIED,
        )
        bob = User(
            username="bob_v37",
            phone="+77014445566",
            password_hash=hash_password("pass1234"),
            balance_kzt=500,
            role="player",
            identity_status=IdentityStatus.UNVERIFIED,
        )
        s.add_all([alice, bob])
        await s.commit()
        alice_id = str(alice.id)

    custom_settings = Settings(_env_file=None, environment="test")
    app = create_app(custom_settings)

    async def _override_session() -> AsyncIterator[AsyncSession]:
        async with session_factory() as s:
            yield s

    app.dependency_overrides[get_session] = _override_session
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client, alice_id
    await engine.dispose()


@pytest.mark.asyncio
async def test_p2p_gift_transfer_and_guards(v37_ctx: tuple[httpx.AsyncClient, str]) -> None:
    """Verify valid P2P gift transfer, self-transfer guard, and insufficient balance guard."""
    client, _ = v37_ctx

    self_res = await client.post(
        "/api/players/gift-balance",
        json={
            "sender_username": "alice_v37",
            "recipient_username": "alice_v37",
            "amount_kzt": 500,
        },
    )
    assert self_res.status_code == 400

    over_res = await client.post(
        "/api/players/gift-balance",
        json={
            "sender_username": "bob_v37",
            "recipient_username": "alice_v37",
            "amount_kzt": 2000,
        },
    )
    assert over_res.status_code == 400

    ok_res = await client.post(
        "/api/players/gift-balance",
        json={
            "sender_username": "alice_v37",
            "recipient_username": "bob_v37",
            "amount_kzt": 1200,
            "note": "GLHF match",
        },
    )
    assert ok_res.status_code == 200
    data = ok_res.json()
    assert data["ok"] is True
    assert data["sender_balance_kzt"] == 1800
    assert data["recipient_balance_kzt"] == 1700


@pytest.mark.asyncio
async def test_admin_refund_and_compensation(v37_ctx: tuple[httpx.AsyncClient, str]) -> None:
    """Verify admin compensation credit and refund deduction respect balance rules."""
    client, alice_id = v37_ctx

    comp = await client.post(
        f"/api/admin/users/{alice_id}/refund",
        json={"amount_kzt": 1000, "mode": "COMPENSATION_CREDIT", "reason": "Match lag"},
    )
    assert comp.status_code == 200
    assert comp.json()["balance_kzt"] == 4000

    refund = await client.post(
        f"/api/admin/users/{alice_id}/refund",
        json={"amount_kzt": 1500, "mode": "DEDUCT_REFUND", "reason": "Cash refund"},
    )
    assert refund.status_code == 200
    assert refund.json()["balance_kzt"] == 2500

    too_much = await client.post(
        f"/api/admin/users/{alice_id}/refund",
        json={"amount_kzt": 9000, "mode": "DEDUCT_REFUND", "reason": "Invalid over-refund"},
    )
    assert too_much.status_code == 400

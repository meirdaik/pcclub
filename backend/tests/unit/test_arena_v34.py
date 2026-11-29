"""Unit tests for Arena OS v3.4: Promo Voucher Redemption Audit Ledger."""

import uuid
from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_session
from app.core.config import Settings
from app.core.db import Base
from app.main import create_app


@pytest.fixture
async def v34_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v34_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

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


@pytest.mark.asyncio
async def test_promo_redemption_audit_ledger(v34_client: httpx.AsyncClient) -> None:
    """Creating and redeeming a promo surfaces the player in /api/admin/promos/redemptions."""
    code_name = f"LEDGER{uuid.uuid4().hex[:6].upper()}"
    created = await v34_client.post(
        "/api/admin/promos",
        json={
            "code": code_name,
            "reward_type": "BONUS_KZT",
            "value": 750,
            "max_uses": 5,
        },
    )
    assert created.status_code in (200, 201)

    username = f"promo_{uuid.uuid4().hex[:6]}"
    reg = await v34_client.post(
        "/api/admin/users",
        json={
            "username": username,
            "phone": f"+7707{uuid.uuid4().int % 10_000_000:07d}",
            "password": "Pass!1234",
            "initial_balance_kzt": 500,
            "payment_method": "cash",
        },
    )
    assert reg.status_code in (200, 201)

    redeem = await v34_client.post(
        "/api/pc/pc-01/redeem-promo",
        json={"username": username, "code": code_name},
    )
    assert redeem.status_code == 200

    ledger = await v34_client.get("/api/admin/promos/redemptions")
    assert ledger.status_code == 200
    rows = ledger.json()
    assert any(
        r["code"] == code_name
        and r["username"] == username
        and r["value"] == 750
        and r["reward_type"] == "BONUS_KZT"
        for r in rows
    )

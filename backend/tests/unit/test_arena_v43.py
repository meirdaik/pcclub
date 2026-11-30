"""Unit tests for Arena OS v4.3: Shift Cash Drawer Variance & Payment Breakdown."""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_session
from app.core.config import Settings
from app.core.db import Base
from app.main import create_app
from app.models.kiosk import CashierShift, Transaction
from app.models.user import IdentityStatus, User


@pytest.fixture
async def v43_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v43_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    now = datetime.now(UTC)
    async with session_factory() as s:
        shift = CashierShift(
            cashier_name="Shift Lead",
            opened_at=now,
            is_active=True,
            total_revenue_kzt=12500,
        )
        user = User(
            username="drawer_gamer",
            phone="+77061112233",
            password_hash="x",
            balance_kzt=6000,
            role="player",
            identity_status=IdentityStatus.UNVERIFIED,
        )
        s.add_all([shift, user])
        await s.flush()
        s.add_all(
            [
                Transaction(
                    id=uuid.uuid4(),
                    user_id=user.id,
                    amount_kzt=5000,
                    type="DEPOSIT",
                    description="Cash Register Top-Up (CASH)",
                    status="SUCCEEDED",
                    created_at=now,
                ),
                Transaction(
                    id=uuid.uuid4(),
                    user_id=user.id,
                    amount_kzt=3000,
                    type="DEPOSIT",
                    description="Kaspi QR Self Top-Up",
                    status="SUCCEEDED",
                    created_at=now,
                ),
                Transaction(
                    id=uuid.uuid4(),
                    user_id=user.id,
                    amount_kzt=2000,
                    type="DEPOSIT",
                    description="Bank Card POS Deposit",
                    status="SUCCEEDED",
                    created_at=now,
                ),
                Transaction(
                    id=uuid.uuid4(),
                    user_id=user.id,
                    amount_kzt=500,
                    type="CASHBACK",
                    description="Loyalty reward",
                    status="SUCCEEDED",
                    created_at=now,
                ),
                Transaction(
                    id=uuid.uuid4(),
                    user_id=user.id,
                    amount_kzt=-1000,
                    type="REFUND",
                    description="REFUND: Cash returned",
                    status="SUCCEEDED",
                    created_at=now,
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


@pytest.mark.asyncio
async def test_shift_cash_drawer_summary(v43_client: httpx.AsyncClient) -> None:
    """Verify shift payment buckets and expected physical cash drawer calculation."""
    res = await v43_client.get("/api/admin/shift/summary")
    assert res.status_code == 200
    d = res.json()
    assert d["version"] == "4.3.0"
    assert d["cash_kzt"] == 5000
    assert d["kaspi_kzt"] == 3000
    assert d["card_kzt"] == 2000
    assert d["bonus_kzt"] == 500
    assert d["refunds_kzt"] == 1000
    assert d["expected_drawer_cash_kzt"] == 4000

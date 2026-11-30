"""Unit tests for Arena OS v4.1: Bar POS Category Sales Breakdown."""

from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_session
from app.core.config import Settings
from app.core.db import Base
from app.main import create_app
from app.models.kiosk import BarProduct, SnackOrder
from app.models.user import IdentityStatus, User


@pytest.fixture
async def v41_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v41_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as s:
        user = User(
            username="bar_buyer",
            phone="+77051112233",
            password_hash="x",
            balance_kzt=5000,
            role="player",
            identity_status=IdentityStatus.UNVERIFIED,
        )
        s.add(user)
        await s.flush()
        s.add_all(
            [
                BarProduct(name="Cola Zero", category="Drinks", price_kzt=700, stock_qty=15),
                BarProduct(name="Club Burger", category="Hot Meals", price_kzt=2200, stock_qty=8),
                SnackOrder(
                    user_id=user.id,
                    pc_id="pc-001",
                    items=[{"name": "Cola Zero", "qty": 2, "price_kzt": 700}],
                    amount_kzt=1400,
                    description="Cola x2",
                    status="DELIVERED",
                ),
                SnackOrder(
                    user_id=user.id,
                    pc_id="pc-002",
                    items=[{"name": "Club Burger", "qty": 1, "price_kzt": 2200}],
                    amount_kzt=2200,
                    description="Burger x1",
                    status="PENDING",
                ),
                SnackOrder(
                    user_id=user.id,
                    pc_id="pc-003",
                    items=[{"name": "Cola Zero", "qty": 1, "price_kzt": 700}],
                    amount_kzt=700,
                    description="Cancelled cola",
                    status="CANCELLED",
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
async def test_bar_sales_breakdown(v41_client: httpx.AsyncClient) -> None:
    """Verify Bar POS breakdown aggregates active orders by category and excludes cancelled."""
    res = await v41_client.get("/api/admin/bar/sales-breakdown")
    assert res.status_code == 200
    data = res.json()
    assert data["version"] == "4.1.0"
    assert data["total_orders"] == 2
    assert data["total_revenue_kzt"] == 3600
    by_cat = {c["category"]: c for c in data["categories"]}
    assert by_cat["Hot Meals"]["revenue_kzt"] == 2200
    assert by_cat["Drinks"]["units_sold"] == 2

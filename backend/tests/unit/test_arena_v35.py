"""Unit tests for Arena OS v3.5: Bar POS Low-Stock Watch & Valuation Summary."""

from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_session
from app.core.config import Settings
from app.core.db import Base
from app.main import create_app
from app.models.kiosk import BarProduct


@pytest.fixture
async def v35_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v35_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as s:
        s.add_all(
            [
                BarProduct(
                    name="Critical Soda",
                    category="Drinks",
                    price_kzt=500,
                    stock_qty=2,
                    low_stock_threshold=5,
                ),
                BarProduct(
                    name="SoldOut Ramen",
                    category="Hot Meals",
                    price_kzt=1500,
                    stock_qty=0,
                    low_stock_threshold=5,
                ),
                BarProduct(
                    name="Healthy Chips",
                    category="Snacks",
                    price_kzt=800,
                    stock_qty=20,
                    low_stock_threshold=5,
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
async def test_bar_low_stock_report(v35_client: httpx.AsyncClient) -> None:
    """Verify /api/admin/bar/low-stock returns low/zero SKUs and accurate total KZT value."""
    res = await v35_client.get("/api/admin/bar/low-stock")
    assert res.status_code == 200
    data = res.json()
    assert data["version"] == "3.5.0"
    assert data["total_skus"] == 3
    assert data["low_stock_count"] == 2
    assert data["out_of_stock_count"] == 1
    assert data["total_inventory_kzt"] == (500 * 2 + 1500 * 0 + 800 * 20)
    names = [item["name"] for item in data["items"]]
    assert names == ["SoldOut Ramen", "Critical Soda"]

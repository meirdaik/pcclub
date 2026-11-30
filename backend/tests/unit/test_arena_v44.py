"""Unit tests for Arena OS v4.4: Tariff Zone Pricing Estimator."""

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
from app.models.kiosk import Tariff, Transaction
from app.models.user import IdentityStatus, User


@pytest.fixture
async def v44_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v44_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as s:
        u = User(
            username="vip_quote_user",
            phone="+77075556677",
            password_hash="x",
            balance_kzt=5000,
            role="player",
            identity_status=IdentityStatus.UNVERIFIED,
        )
        t1 = Tariff(name="Standard 1h", zone="Standard", duration_minutes=60, price_kzt=800)
        t2 = Tariff(name="VIP 3h Pack", zone="VIP", duration_minutes=180, price_kzt=3000)
        s.add_all([u, t1, t2])
        await s.flush()
        s.add(
            Transaction(
                id=uuid.uuid4(),
                user_id=u.id,
                amount_kzt=60000,
                type="DEPOSIT",
                description="Gold tier qualifier",
                status="SUCCEEDED",
            )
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
async def test_tariff_zone_price_estimator(v44_client: httpx.AsyncClient) -> None:
    """Verify exact tariff matching, prorating, Happy Hour discount, and loyalty preview."""
    exact = await v44_client.get(
        "/api/tariffs/estimate?zone=VIP&minutes=180&username=vip_quote_user"
    )
    assert exact.status_code == 200
    d = exact.json()
    assert d["version"] == "4.4.0"
    assert d["base_price_kzt"] == 3000
    assert d["final_price_kzt"] == 3000
    assert d["cashback_preview_kzt"] == 300

    prorated = await v44_client.get("/api/tariffs/estimate?zone=Standard&minutes=120")
    assert prorated.status_code == 200
    assert prorated.json()["final_price_kzt"] == 1600

    await v44_client.post(
        "/api/admin/happy-hour",
        json={"active": True, "discount_pct": 25, "label": "Flash Test"},
    )
    disc = await v44_client.get("/api/tariffs/estimate?zone=Standard&minutes=60")
    assert disc.status_code == 200
    assert disc.json()["happy_hour_discount_pct"] == 25
    assert disc.json()["final_price_kzt"] == 600
    await v44_client.post(
        "/api/admin/happy-hour",
        json={"active": False, "discount_pct": 20, "label": "Cyber Flash Happy Hour"},
    )

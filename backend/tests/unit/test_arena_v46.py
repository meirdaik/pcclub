"""Unit tests for Arena OS v4.6: Member Birthday Perks Scanner."""

from collections.abc import AsyncIterator
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_session
from app.core.config import Settings
from app.core.db import Base
from app.main import create_app
from app.models.club import DEFAULT_TIMEZONE
from app.models.user import IdentityStatus, User


@pytest.fixture
async def v46_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v46_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    today = datetime.now(ZoneInfo(DEFAULT_TIMEZONE)).date()
    in_5d = today + timedelta(days=5)
    far_day = today + timedelta(days=120)

    def _safe_dob(ref: date, age: int = 20) -> date:
        try:
            return date(ref.year - age, ref.month, ref.day)
        except ValueError:
            return date(ref.year - age, 2, 28)

    async with session_factory() as s:
        s.add_all(
            [
                User(
                    username="bday_soon",
                    phone="+77091112233",
                    password_hash="x",
                    balance_kzt=1500,
                    role="player",
                    identity_status=IdentityStatus.UNVERIFIED,
                    birth_date=_safe_dob(in_5d),
                ),
                User(
                    username="bday_today",
                    phone="+77094445566",
                    password_hash="x",
                    balance_kzt=2000,
                    role="player",
                    identity_status=IdentityStatus.UNVERIFIED,
                    birth_date=_safe_dob(today),
                ),
                User(
                    username="bday_far",
                    phone="+77097778899",
                    password_hash="x",
                    balance_kzt=1000,
                    role="player",
                    identity_status=IdentityStatus.UNVERIFIED,
                    birth_date=_safe_dob(far_day),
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
async def test_upcoming_birthdays_scanner(v46_client: httpx.AsyncClient) -> None:
    """Verify birthday scanner sorts today's birthday first and filters outside window."""
    res = await v46_client.get("/api/admin/players/birthdays?days_ahead=30")
    assert res.status_code == 200
    data = res.json()
    assert data["version"] == "4.6.0"
    assert data["count"] == 2
    assert data["upcoming"][0]["username"] == "bday_today"
    assert data["upcoming"][0]["is_today"] is True
    assert data["upcoming"][1]["username"] == "bday_soon"
    assert data["upcoming"][1]["days_until"] == 5

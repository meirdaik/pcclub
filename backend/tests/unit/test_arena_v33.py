"""Unit & API tests for Arena OS v3.3: Club Members CRM CSV Export."""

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
async def v33_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v33_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as s:
        s.add(
            User(
                username="crm_member",
                phone="+77016667788",
                password_hash=hash_password("pass1234"),
                balance_kzt=4500,
                role="player",
                identity_status=IdentityStatus.UNVERIFIED,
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


async def test_export_players_crm_csv(v33_client: httpx.AsyncClient) -> None:
    res = await v33_client.get("/api/admin/players/export-csv")
    assert res.status_code == 200
    assert res.content.startswith(b"\xef\xbb\xbf")
    text = res.content.decode("utf-8-sig")
    assert "Username,Phone,Balance (KZT),Loyalty Tier" in text
    assert "crm_member" in text

"""Unit tests for Arena OS v4.2: Tournament Quick-Clone & Rematch Generator."""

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
async def v42_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v42_test.db"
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
async def test_tournament_quick_clone(v42_client: httpx.AsyncClient) -> None:
    """Cloning a tournament copies settings into a clean REGISTRATION Rematch cup."""
    cr = await v42_client.post(
        "/api/admin/tournaments",
        json={
            "name": "Winter Major CS2",
            "game": "Counter-Strike 2",
            "format": "5v5",
            "entry_fee_kzt": 1500,
            "prize_pool_kzt": 200000,
            "max_teams": 16,
        },
    )
    assert cr.status_code in (200, 201)
    orig_id = cr.json()["id"]

    cloned = await v42_client.post(f"/api/admin/tournaments/{orig_id}/clone")
    assert cloned.status_code == 200
    data = cloned.json()
    assert data["ok"] is True
    assert data["version"] == "4.2.0"
    cup = data["tournament"]
    assert cup["name"] == "Winter Major CS2 (Rematch)"
    assert cup["prize_pool_kzt"] == 200000
    assert cup["status"] == "REGISTRATION"
    assert cup["bracket"] == []

    missing = await v42_client.post(f"/api/admin/tournaments/{uuid.uuid4()}/clone")
    assert missing.status_code == 404

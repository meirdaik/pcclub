"""Unit tests for Arena OS v3.8: Lobby TV v2 Interactive Marquee Banner Engine."""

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
async def v38_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "arena_v38_test.db"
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
async def test_tv_banner_and_live_board(v38_client: httpx.AsyncClient) -> None:
    """Verify setting Lobby TV banner propagates to /api/arena/tv-banner, live-board, and /tv."""
    upd = await v38_client.post(
        "/api/admin/tv-banner",
        json={"active": True, "message": "CS2 Finals Live Now!", "accent": "gold"},
    )
    assert upd.status_code == 200
    assert upd.json()["active"] is True
    assert upd.json()["accent"] == "gold"

    get_bn = await v38_client.get("/api/arena/tv-banner")
    assert get_bn.status_code == 200
    assert get_bn.json()["message"] == "CS2 Finals Live Now!"

    board = await v38_client.get("/api/arena/live-board")
    assert board.status_code == 200
    bdata = board.json()
    assert bdata["tv_banner"]["active"] is True
    assert "open_squads_count" in bdata

    tv_html = await v38_client.get("/tv")
    assert tv_html.status_code == 200
    assert "tv-banner-strip" in tv_html.text

    clr = await v38_client.post(
        "/api/admin/tv-banner",
        json={"active": False, "message": "", "accent": "cyan"},
    )
    assert clr.status_code == 200
    assert clr.json()["active"] is False

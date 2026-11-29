"""Unit and API tests for Arena OS v2.0 security hardening."""

from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.deps import get_session
from app.core.config import Settings, get_settings
from app.core.db import Base
from app.core.security import hash_password
from app.core.security_middleware import SlidingWindowRateLimitMiddleware
from app.main import create_app
from app.models.user import IdentityStatus, User


def _prod_base(**overrides: object) -> dict[str, object]:
    base: dict[str, object] = {
        "_env_file": None,
        "environment": "prod",
        "jwt_secret": "j" * 40,
        "iin_hash_pepper": "h" * 40,
        "iin_encryption_key": "k" * 44,
        "pc_auth_token": "p" * 32,
        "admin_api_key": "a" * 32,
        "cashier_pin": "S3cureP!n#2026",
    }
    base.update(overrides)
    return base


def test_prod_rejects_default_security_secrets() -> None:
    # Baseline valid prod config succeeds
    cfg = Settings(**_prod_base())  # type: ignore[arg-type]
    assert cfg.environment == "prod"

    with pytest.raises(ValueError, match="pc_auth_token"):
        Settings(**_prod_base(pc_auth_token="dev-pc-token"))  # type: ignore[arg-type]

    with pytest.raises(ValueError, match="admin_api_key"):
        Settings(**_prod_base(admin_api_key="short"))  # type: ignore[arg-type]

    with pytest.raises(ValueError, match="cashier_pin"):
        Settings(**_prod_base(cashier_pin="admin123"))  # type: ignore[arg-type]


async def test_security_headers_present_on_health() -> None:
    app = create_app(Settings(_env_file=None, environment="test"))
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://api") as client:
        res = await client.get("/health")
    assert res.status_code == 200
    assert res.headers["x-content-type-options"] == "nosniff"
    assert res.headers["x-frame-options"] == "DENY"
    assert "strict-origin" in res.headers["referrer-policy"]


async def test_admin_token_middleware_enforces_header() -> None:
    app = create_app(
        Settings(_env_file=None, environment="test", admin_api_key="super-secret-admin-key-2026")
    )
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://api") as client:
        unauth = await client.get("/api/admin/audit-logs")
        assert unauth.status_code == 401

        wrong = await client.get("/api/admin/audit-logs", headers={"X-Admin-Token": "wrong"})
        assert wrong.status_code == 401

        # Public kiosk LockScreen tariff read remains exempt
        tariffs_res = await client.get("/api/admin/tariffs")
        assert tariffs_res.status_code != 401


async def test_sliding_window_rate_limiter_returns_429() -> None:
    mini = FastAPI()

    @mini.post("/api/pc/pc-001/unlock")
    async def dummy_unlock() -> dict[str, bool]:
        return {"ok": True}

    mini.add_middleware(
        SlidingWindowRateLimitMiddleware,
        settings=Settings(_env_file=None, environment="dev"),
        limit=3,
        window_seconds=60,
        enforce_in_test=True,
    )
    transport = httpx.ASGITransport(app=mini)
    async with httpx.AsyncClient(transport=transport, base_url="http://api") as client:
        for _ in range(3):
            ok = await client.post("/api/pc/pc-001/unlock")
            assert ok.status_code == 200
        blocked = await client.post("/api/pc/pc-001/unlock")
        assert blocked.status_code == 429
        assert int(blocked.headers["retry-after"]) >= 1


@pytest.fixture
async def sec_client(tmp_path: Path) -> AsyncIterator[httpx.AsyncClient]:
    db_file = tmp_path / "sec_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as s:
        s.add(
            User(
                username="secadmin",
                phone="+77010009988",
                password_hash=hash_password("SecPass!99"),
                role="admin",
                identity_status=IdentityStatus.UNVERIFIED,
            )
        )
        await s.commit()

    custom_settings = Settings(_env_file=None, environment="test", cashier_pin="DeskPin#77")
    app = create_app(custom_settings)

    async def _override_session() -> AsyncIterator[AsyncSession]:
        async with session_factory() as s:
            yield s

    app.dependency_overrides[get_session] = _override_session
    app.dependency_overrides[get_settings] = lambda: custom_settings
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
    await engine.dispose()


async def test_verify_pin_and_security_status_endpoints(sec_client: httpx.AsyncClient) -> None:
    bad = await sec_client.post("/api/admin/verify-pin", json={"pin": "wrongpin"})
    assert bad.status_code == 401

    good_cfg = await sec_client.post("/api/admin/verify-pin", json={"pin": "DeskPin#77"})
    assert good_cfg.status_code == 200 and good_cfg.json()["ok"] is True

    good_db = await sec_client.post("/api/admin/verify-pin", json={"pin": "SecPass!99"})
    assert good_db.status_code == 200 and good_db.json()["ok"] is True

    status = await sec_client.get("/api/system/security-status")
    assert status.status_code == 200
    payload = status.json()
    assert payload["version"] == "3.5.0"
    assert payload["security_headers"] is True
    assert payload["audit_events_count"] >= 3

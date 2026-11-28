"""FastAPI application factory."""

import hashlib
import socket
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse

from app.api.v1 import arena_v2, auth, bookings, club_ops, clubs, me, payments, pc_control, pc_ws
from app.api.v1.admin import auth as admin_auth
from app.api.v1.admin import clubs as admin_clubs
from app.core.config import Settings, get_settings
from app.core.db import get_engine
from app.core.errors import register_error_handlers
from app.core.security_middleware import (
    AdminTokenMiddleware,
    SecurityHeadersMiddleware,
    SlidingWindowRateLimitMiddleware,
)


def get_local_lan_ip() -> str:
    """Detect local LAN IPv4 address reachable by other club PCs."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except Exception:
        try:
            return socket.gethostbyname(socket.gethostname())
        except Exception:
            return "127.0.0.1"


# Dev default: this machine and private LAN addresses (kiosk PCs and phones on the club network),
# plain http only. Anything else needs CORS_ALLOW_ORIGIN_REGEX.
_LAN_CORS_ORIGIN_REGEX = (
    r"^(null|http://(localhost|127\.0\.0\.1|0\.0\.0\.0|"
    r"192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?)$"
)


def _cors_origin_regex(settings: Settings) -> str | None:
    if settings.cors_allow_origin_regex is not None:
        return settings.cors_allow_origin_regex or None
    return _LAN_CORS_ORIGIN_REGEX if settings.environment == "dev" else None


@asynccontextmanager
async def _lifespan(_: FastAPI) -> AsyncIterator[None]:
    import app.models  # noqa: F401
    from app.core.db import Base

    async with get_engine().begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    # Automatic initial database seed (12 PCs across Standard/VIP, Tariffs, Admin, Player1)
    try:
        from scripts.seed import seed
        await seed()
    except Exception as exc:
        import logging
        logging.getLogger("uvicorn.error").warning("Auto-seed on startup: %s", exc)

    yield
    if get_engine.cache_info().currsize:
        await get_engine().dispose()


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    app = FastAPI(title="PC Club Arena OS API", version="2.0.0", lifespan=_lifespan)
    register_error_handlers(app)

    # Register security middlewares BEFORE CORS so CORS headers still attach to 401/429 responses
    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(SlidingWindowRateLimitMiddleware, settings=settings)
    app.add_middleware(AdminTokenMiddleware, settings=settings)

    cors_regex = _cors_origin_regex(settings)
    if cors_regex:
        app.add_middleware(
            CORSMiddleware,
            allow_origin_regex=cors_regex,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    v1 = APIRouter(prefix="/v1")
    for module in (auth, me, clubs, bookings, admin_auth, admin_clubs):
        v1.include_router(module.router)
    # Mock helpers are registered before /payments/{payment_id} style routes and never in prod.
    if settings.uses_mock_payments and settings.environment != "prod":
        v1.include_router(payments.mock_router)
    v1.include_router(payments.router)
    v1.include_router(pc_control.router)
    v1.include_router(pc_control.admin_router)
    v1.include_router(club_ops.pc_ops_router)
    v1.include_router(club_ops.admin_ops_router)
    v1.include_router(arena_v2.public_v2_router)
    v1.include_router(arena_v2.admin_v2_router)
    app.include_router(v1)

    # Also alias /api/pc and /api/admin for direct integration calls
    api_router = APIRouter(prefix="/api")
    api_router.include_router(pc_control.router)
    api_router.include_router(pc_control.admin_router)
    api_router.include_router(club_ops.pc_ops_router)
    api_router.include_router(club_ops.admin_ops_router)
    api_router.include_router(arena_v2.public_v2_router)
    api_router.include_router(arena_v2.admin_v2_router)
    app.include_router(api_router)

    # WebSocket routes are mounted directly on the app (not behind /v1 prefix).
    app.include_router(pc_ws.router)

    @app.get("/health", tags=["system"])
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    def _resolve_release_exe(
        folder_name: str, primary_names: list[str]
    ) -> Path | None:
        repo_root = Path(__file__).resolve().parent.parent.parent
        release_dir = repo_root / folder_name / "release"
        candidates = [release_dir / name for name in primary_names]
        if release_dir.exists():
            for p in release_dir.glob("*.exe"):
                if p not in candidates:
                    candidates.append(p)
        for candidate in candidates:
            if candidate.exists() and candidate.is_file():
                return candidate
        return None

    def _binary_meta(path: Path | None) -> tuple[str, str]:
        if not path or not path.exists():
            return ("Not packaged yet", "Build required")
        size_mb = path.stat().st_size / (1024 * 1024)
        digest = hashlib.sha256()
        with path.open("rb") as fh:
            for chunk in iter(lambda: fh.read(1024 * 1024), b""):
                digest.update(chunk)
        return (f"{size_mb:.1f} MB", digest.hexdigest()[:16] + "...")

    @app.api_route("/download/kiosk", methods=["GET", "HEAD"], tags=["download"])
    @app.api_route("/download/client", methods=["GET", "HEAD"], tags=["download"])
    @app.api_route("/download/kiosk.exe", methods=["GET", "HEAD"], tags=["download"])
    async def download_kiosk_exe() -> FileResponse:
        exe = _resolve_release_exe(
            "desktop",
            [
                "PCClub-Gaming-Client.exe",
                "win-unpacked/PC Club Kiosk.exe",
                "PC Club Kiosk Setup.exe",
            ],
        )
        if exe:
            return FileResponse(
                path=str(exe),
                filename="PCClub-Gaming-Client.exe",
                media_type="application/vnd.microsoft.portable-executable",
            )
        raise HTTPException(
            status_code=404,
            detail="Gaming Kiosk .exe not found. Run npm run dist:portable in desktop/.",
        )

    @app.api_route("/download/admin", methods=["GET", "HEAD"], tags=["download"])
    @app.api_route("/download/admin.exe", methods=["GET", "HEAD"], tags=["download"])
    async def download_admin_exe() -> FileResponse:
        exe = _resolve_release_exe(
            "admin-desktop",
            ["PCClub-Admin-Control.exe", "win-unpacked/PC Club Admin Console.exe"],
        )
        if exe:
            return FileResponse(
                path=str(exe),
                filename="PCClub-Admin-Control.exe",
                media_type="application/vnd.microsoft.portable-executable",
            )
        raise HTTPException(
            status_code=404,
            detail="Admin Console .exe not found. Run npm run dist:portable in admin-desktop/.",
        )

    @app.get("/download", response_class=HTMLResponse, tags=["download"])
    async def download_page() -> str:
        lan_ip = get_local_lan_ip()
        kiosk_exe = _resolve_release_exe("desktop", ["PCClub-Gaming-Client.exe"])
        admin_exe = _resolve_release_exe("admin-desktop", ["PCClub-Admin-Control.exe"])
        kiosk_size, kiosk_sha = _binary_meta(kiosk_exe)
        admin_size, admin_sha = _binary_meta(admin_exe)
        admin_shield = "Enforced (X-Admin-Token)" if settings.admin_api_key else "LAN Mode Active"
        return f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <title>PC Club Arena OS v2.0 — Deployment Hub</title>
    <style>
        * {{ box-sizing: border-box; }}
        body {{
            background: radial-gradient(circle at 50% 10%, #151c3d 0%, #060812 75%);
            color: #e2e8f0;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 100vh;
            margin: 0;
            padding: 28px;
        }}
        .hub {{
            width: 920px;
            max-width: 100%;
            background: rgba(13, 18, 38, 0.88);
            border: 1px solid rgba(0, 240, 255, 0.4);
            border-radius: 20px;
            padding: 36px;
            box-shadow: 0 0 50px rgba(0, 240, 255, 0.16), 0 20px 60px rgba(0, 0, 0, 0.65);
        }}
        .top {{
            display: flex;
            justify-content: space-between;
            align-items: center;
            flex-wrap: wrap;
            gap: 12px;
            border-bottom: 1px solid rgba(255, 255, 255, 0.08);
            padding-bottom: 20px;
            margin-bottom: 24px;
        }}
        h1 {{ color: #00f0ff; margin: 0 0 4px 0; font-size: 24px; letter-spacing: 1px; }}
        .sub {{ color: #94a3b8; font-size: 13px; }}
        .pill {{
            background: rgba(0, 255, 136, 0.14);
            border: 1px solid rgba(0, 255, 136, 0.4);
            color: #00ff88;
            font-size: 12px;
            font-weight: 700;
            padding: 6px 12px;
            border-radius: 20px;
        }}
        .grid {{
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
            gap: 18px;
        }}
        .card {{
            background: rgba(7, 9, 19, 0.72);
            border: 1px solid rgba(255, 255, 255, 0.1);
            border-radius: 14px;
            padding: 24px;
            display: flex;
            flex-direction: column;
            gap: 12px;
        }}
        .card h2 {{ margin: 0; font-size: 18px; color: #fff; }}
        .meta {{ font-size: 12px; color: #94a3b8; line-height: 1.6; }}
        .btn {{
            display: inline-block;
            text-align: center;
            background: linear-gradient(135deg, #00f0ff 0%, #7c3aed 100%);
            color: #050710;
            font-weight: 800;
            text-decoration: none;
            padding: 13px 20px;
            border-radius: 9px;
            font-size: 14px;
            margin-top: auto;
        }}
        .btn.admin {{
            background: linear-gradient(135deg, #00ff88 0%, #00b4d8 100%);
        }}
        .sec-bar {{
            margin-top: 22px;
            padding: 14px 18px;
            border-radius: 12px;
            background: rgba(0, 240, 255, 0.06);
            border: 1px solid rgba(0, 240, 255, 0.2);
            font-size: 12px;
            color: #cbd5e1;
            line-height: 1.6;
        }}
        code {{
            background: #1e293b;
            color: #38bdf8;
            padding: 2px 6px;
            border-radius: 4px;
        }}
    </style>
</head>
<body>
    <div class="hub">
        <div class="top">
            <div>
                <h1>🛡️ CYBER ARENA CLUB — ARENA OS v2.0</h1>
                <div class="sub">
                    Unified LAN Deployment Portal • Server <code>{lan_ip}:8000</code>
                </div>
            </div>
            <div class="pill">🔒 Security Headers + Rate Limiter Active</div>
        </div>
        <div class="grid">
            <div class="card">
                <h2>🎮 Gaming Station Kiosk Shell</h2>
                <div class="meta">
                    Install on every player PC. Kiosk Hardware Lockdown,
                    Dynamic Anti-Replay QR Login, Self-Service Kaspi QR Top-Up,
                    Promo Vouchers, Loyalty Tiers &amp; Tournaments.<br><br>
                    <b>Size:</b> {kiosk_size} &nbsp;•&nbsp;
                    <b>SHA-256:</b> <code>{kiosk_sha}</code>
                </div>
                <a href="/download/kiosk" class="btn">⬇️ Download PCClub-Gaming-Client.exe</a>
            </div>
            <div class="card">
                <h2>🖥️ Admin &amp; Cashier Command Console</h2>
                <div class="meta">
                    Install on the reception cashier desk. Live Arena Floor Map,
                    Promos &amp; Loyalty CRM, Bar POS Inventory, Esports Brackets,
                    KZ 22:00 Curfew Shield &amp; Cashier Desk Lock.<br><br>
                    <b>Size:</b> {admin_size} &nbsp;•&nbsp;
                    <b>SHA-256:</b> <code>{admin_sha}</code>
                </div>
                <a href="/download/admin" class="btn admin">⬇️ Download PCClub-Admin-Control.exe</a>
            </div>
        </div>
        <div class="sec-bar">
            <b>Technician Deployment Checklist:</b>
            1. Configure <code>config.json</code> next to each portable <code>.exe</code>
            with Server IP <code>{lan_ip}:8000</code> and unique station ID
            (or press <code>Ctrl+Shift+S</code> on a gaming station).<br>
            2. Admin Authentication Shield: <code>{admin_shield}</code> •
            Technician PIN unlock via <code>Ctrl+Shift+A</code>
            (verified securely in main process / backend with brute-force lockout).
        </div>
    </div>
</body>
</html>"""

    @app.get("/api/system/info", tags=["system"])
    @app.get("/v1/system/info", tags=["system"])
    async def system_info() -> dict[str, Any]:
        lan_ip = get_local_lan_ip()
        return {
            "status": "online",
            "club_name": "CYBER ARENA CLUB",
            "server_ip": lan_ip,
            "server_port": 8000,
            "server_url": f"http://{lan_ip}:8000",
            "ws_url": f"ws://{lan_ip}:8000",
            "local_url": "http://127.0.0.1:8000",
            "version": "2.0.0",
        }

    return app


app = create_app()

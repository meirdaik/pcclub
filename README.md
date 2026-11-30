# PC Club — Esports Arena OS v4.7

A complete, production-hardened management suite for modern gaming clubs and cyber arenas (built for Kazakhstan & CIS club operations): **FastAPI Backend**, **Windows Kiosk Gaming Shell**, **Cashier & Admin Command Console**, **Lobby Spectator TV Display**, and **React Native / Expo Mobile Client**.

---

## What's New in Arena OS v4.7 (plus v2.5–v4.6)

- **Bulk Maintenance Recovery (`POST /api/admin/maintenance/clear-all` + `TicketsModal`)**: One-click recovery inside Hardware Help Desk restoring all stations out of Maintenance Mode back to active readiness (with optional ticket auto-resolution and immutable `AuditLog`).

- **Member Birthday Perks Scanner & 1-Click Gift (`GET /api/admin/players/birthdays` + `PlayersModal`)**: Highlights club members celebrating birthdays in the next 30 days inside `PlayersModal` with 1-click `+1,000 ₸ BDAY GIFT` delivery.
- **Top Played Arena Games Telemetry (`GET /api/admin/analytics/top-games` + `AnalyticsModal`)**: Ranks the club's most popular esports titles by historical session count, `%` fleet share, and live active player count.
- **Tariff Zone Pricing Estimator (`GET /api/tariffs/estimate` + `TariffsModal`)**: Instant walk-in pricing calculator matching active packages or prorating durations across Standard & VIP zones with live Happy Hour discount & member cashback previews.
- **Shift Cash Drawer Variance & Payment Breakdown (`GET /api/admin/shift/summary` + `ShiftModal`)**: Real-time breakdown across `Cash`, `Kaspi QR`, `Card`, and `Refunds`, paired with an interactive Counted Drawer variance calculator (`✓ BALANCED` / `OVER` / `SHORT`).
- **Tournament Quick-Clone & Rematch Generator (`POST /api/admin/tournaments/{id}/clone` + `TournamentsModal`)**: Organizers duplicate any finished or active cup into a fresh `(Rematch)` tournament with one click while resetting registration and brackets.
- **Bar POS Category Sales Breakdown (`GET /api/admin/bar/sales-breakdown` + `InventoryModal`)**: Real-time revenue, unit counts, and `%` sales share broken down across Bar POS categories (`Combos`, `Drinks`, `Hot Meals`, `Snacks`).
- **Compliance Audit Report Export & Player Cyber Rank Card (`GET /api/admin/security/compliance-report`, `GET /api/players/{username}/rank-card`)**: Operators export structured JSON security/curfew/fleet compliance audits directly from `AnalyticsModal`, while players unlock dynamic Cyber Rank badges (`Rookie` → `Grandmaster`) and progression bars in Kiosk `TournamentsTab`.
- **Daily Arena Revenue Goal Tracker & Fleet Readiness Index (`/api/admin/daily-goal`, `/api/admin/maintenance/readiness`, `AnalyticsModal`)**: Real-time daily revenue/session goal progress with live Cashier goal editing alongside a 0–100 Fleet Readiness Index factoring in maintenance stations and high-priority fault tickets.
- **Lobby TV v2 Interactive Broadcast & Live Banner (`/api/admin/tv-banner`, `/tv`, `BroadcastModal`)**: Cashiers publish or clear styled live marquee announcements (`cyan`/`gold`/`crimson`) directly onto the 65" Spectator `/tv` screen alongside Happy Hour discounts & Open LFG counts.
- **P2P KZT Gift Transfer & Cashier Wallet Refund/Adjustment (`POST /api/players/gift-balance`, `POST /api/admin/users/{id}/refund`)**: Members send instant KZT gifts to friends from `KaspiTopUpModal`, while Cashiers process verified refunds or goodwill bonus credits inside `PlayersModal` with immutable `AuditLog` & live WS `BALANCE_UPDATE`.
- **24-Hour Peak Activity Heatmap (`/api/admin/analytics/hourly-activity` + `AnalyticsModal`)**: Visual 24-hour session and KZT revenue distribution across club local time (`Asia/Almaty`) with live peak-hour detection.
- **Bar POS Low-Stock Watch & Inventory Valuation (`/api/admin/bar/low-stock` + `InventoryModal`)**: Real-time low/zero-stock restock alert banner and live KZT stock valuation summary in the Admin Bar POS Inventory Desk.
- **Promo Voucher Redemption Audit Ledger (`/api/admin/promos/redemptions` + `PromosModal`)**: Live audit trail inside Admin Promo Campaigns tracking which players redeemed each voucher code, reward value, and redemption timestamp.
- **Kiosk Arena Controls & Quick Guide (`Dashboard` PC Specs tab)**: Player quick-reference matrix for Self Seat Switch, Kaspi QR Top-Up, Squad LFG, Hardware Help Desk, Theme/Audio toggles, and Kiosk Shield.
- **Club Members CRM CSV Export (`/api/admin/players/export-csv`)**: One-click Excel UTF-8 BOM export of member rosters, phone contacts, balances, loyalty tiers, and lifetime spend directly from `PlayersModal`.
- **Settings Live Cluster Telemetry (`SettingsModal` + `/api/system/health-matrix`)**: View DB connectivity, server uptime, online station count, and active sessions right inside Admin Server Configuration.
- **Global SFX Mute Parity**: Kiosk low-time audio alerts honor the player's UI SFX mute preference.
- **Player & Admin Play History Viewers (`PlayersModal` & `TournamentsTab`)**: Cashiers toggle between `Wallet Ledger` and `Session History` inside `PlayersModal`, while players browse their own recent stations, games, and play counts in `Tournaments -> Play History`.
- **Happy Hour Flash Sale Engine (`POST /api/admin/happy-hour` & `/api/arena/happy-hour`)**: Cashiers activate live percentage flash sales (`-10%`, `-20%`, `-30%`) inside `TariffsModal`, broadcasting alerts to online kiosks, lighting up a glowing flash-sale ribbon on `LockScreen`, and posting to the Live Arena Ticker.
- **Player Play History API (`GET /api/players/{username}/history`)**: Itemized history endpoint tracking each member's recent station sessions and financial transactions.
- **Cluster Infrastructure Health Matrix (`GET /api/system/health-matrix`)**: Live server health snapshot reporting DB connectivity, online station count, active sessions, open ticket queue, and audit log volume.
- **Interactive Station Diagnostics Runner (`PcControlModal` -> Hardware & Power tab)**: Run 1-click live health checks (`OPTIMAL`/`WARNING`/`CRITICAL`), checking WebSocket state, Anti-Cheat (`SecureBoot` + `TPM 2.0`), CPU/RAM/GPU telemetry, and audit history.
- **Owner Executive Digest (`GET /api/admin/reports/executive-digest`)**: Real-time loyalty tier distribution (`Bronze/Silver/Gold/Platinum`), ticket SLA summary, hall utilization %, and active top-game analytics inside `AnalyticsModal`.
- **Station Health Diagnostics (`POST /api/pc/{pc_id}/diagnostics`)**: Evaluates WebSocket connectivity, anti-cheat (`SecureBoot` + `TPM 2.0`), CPU/RAM/GPU telemetry, and grades health `OPTIMAL`/`WARNING`/`CRITICAL` with audit logging.
- **Player Pinned Favorite Games (`GameCard3D` + `Dashboard`)**: Interactive `★`/`☆` pinning persisted in `localStorage` with a `★ FAVORITES` category filter.
- **Live Arena Ticker Strip (`GET /api/arena/ticker`)**: Real-time header ticker across the Kiosk shell highlighting free seats, open LAN LFG squads, active tournament prize pools, and promo voucher codes (one-click jump to Tournaments/LFG).
- **Kiosk Self-Service Seat Switcher UI (`SessionReceiptModal.tsx`)**: Expandable same-zone free seat selector inside the Session Invoice modal triggering `POST /api/pc/{pc_id}/self-switch`.
- **Audit Log Search Filter (`AnalyticsModal.tsx`)**: Instant filter bar across `action`, `target`, `actor`, and `details` inside the Admin Audit & Compliance tab.
- **LAN Squad Finder / LFG Board (`/api/lfg`)**: Players post and join in-club LFG squads (`CS2`, `Dota 2`, `Valorant`, `Apex`, `PUBG`) from the Kiosk `Tournaments -> Squad LFG` tab with automatic `FULL` tracking.
- **Player Self-Service Seat Switch (`POST /api/pc/{pc_id}/self-switch`)**: Atomic same-zone free seat transfer in DB + WebSocket (`LOCK`/`UNLOCK`) with VIP upgrade guard and audit logging.
- **Live Cashier Shift Handover Notes (`PATCH /api/admin/shift/notes`)**: Cashiers record timestamped shift handover notes directly inside `ShiftModal` before printing the Z-Report.
- **Itemized Session Invoice Modal (`GET /api/pc/{pc_id}/active-receipt`)**: Players view real-time time charges, snack bar orders, wallet balance, loyalty cashback %, and can print or confirm checkout right on Lock & Exit.
- **Zone Bonus Time Compensation (`POST /api/admin/pcs/bulk-extend`)**: Cashiers can grant instant `+10m/+15m/+30m/+60m` bonus compensation across `ALL`, `Standard`, or `VIP` active stations with on-screen popup announcements and audit logging.
- **High-Load Hardware Telemetry Badges (`thermal_alert`)**: Admin station cards flash a `🔥 HIGH LOAD` badge whenever CPU/RAM >= 95% or GPU >= 98%.
- **65" Arena Lobby Spectator Display (`/tv`)**: Live auto-refreshing spectator screen showing free/busy seats across Standard & VIP zones, active tournament prize pool, and club Hall of Fame rankings.
- **Hardware Help Desk & Ticket Lifecycle**: Players report station faults (`Peripherals`, `Audio`, `Display`, `Network`, `Hardware`) by priority (`LOW`/`MEDIUM`/`HIGH`); cashiers triage in `TicketsModal`, switch stations to `Maintenance Mode`, and mark tickets `RESOLVED` cleanly.
- **Hall of Fame Leaderboard (`/api/leaderboard`)**: Ranked esports member table inside the Kiosk `Tournaments` tab with loyalty tiers, cashback badges, total sessions, and lifetime spend.
- **Excel-Ready UTF-8 BOM Financial Export (`/api/admin/reports/export-csv`)**: One-click financial ledger export directly from `AnalyticsModal` plus a direct `Lobby TV` launcher button.
- **EN / RU / KZ Multilingual UI, 3 Neon Themes & Web Audio SFX**: Instant localization (`Cyber Cyan`, `Crimson Esports`, `Matrix Emerald` themes, optional mute toggle) across both Kiosk and Admin consoles.

---

## Architecture & Applications

| Component | Path | Purpose |
| :--- | :--- | :--- |
| **Backend API & WS Server** | [`backend/`](backend/) | FastAPI + SQLAlchemy Async ORM (SQLite dev / PostgreSQL 17 prod), real-time PC WebSocket orchestration, wallet ledger, tariffs, promos, bar inventory POS, tournaments, KZ 22:00 curfew compliance, and immutable audit log. |
| **Gaming Station Kiosk** | [`desktop/`](desktop/) | Electron + React kiosk shell (`PCClub-Gaming-Client.exe`) with hardware key blocker, dynamic anti-replay QR unlock, self-service Kaspi QR top-up, promo voucher redemptions, loyalty tiers, live stock bar ordering, in-app browser, 3D parallax cards, and crash recovery. |
| **Admin & Cashier Console** | [`admin-desktop/`](admin-desktop/) | Electron + React cashier dashboard (`PCClub-Admin-Control.exe`) featuring Grid & Floor Map views, Players CRM + loyalty tiers, Promos, Bar POS stock control, Esports Brackets, KZ 22:00 Curfew Shield, Z-Report shifts, live 3D hover station cards, and Cashier Desk Lock (`Ctrl+L`). |
| **Customer Mobile App** | [`mobile/`](mobile/) | Expo / React Native mobile client with booking slots, IIN age-rule validation, wallet deposits, and QR station unlocking. |

---

## Security Architecture (v2.0)

1. **HTTP Security Headers & CORS** (`backend/app/core/security_middleware.py`):
   - `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and `X-XSS-Protection` attached globally.
   - Strict LAN/localhost CORS regex in `dev`; disabled unless explicitly configured in `prod`.
2. **Sliding-Window Rate Limiter**:
   - Per-IP sliding window (`40 req / 60s`, returning HTTP `429` with `Retry-After`) protecting unlock, QR-unlock, promo redeem, Kaspi top-up init, PIN verify, OTP, and admin login endpoints.
3. **Production Secret & Token Enforcement**:
   - `Settings` (`backend/app/core/config.py`) rejects default `jwt_secret`, `iin_hash_pepper`, missing `iin_encryption_key`, short/default `pc_auth_token`, missing `admin_api_key`, and default `cashier_pin` when `ENVIRONMENT=prod`.
   - `AdminTokenMiddleware` enforces `X-Admin-Token` via `hmac.compare_digest` across `/api/admin/*` and `/v1/admin/*` routes when `ADMIN_API_KEY` is configured.
   - WebSocket `/ws/pc/{pc_id}` verifies station tokens using `hmac.compare_digest` and rejects dev fallback tokens in `prod`.
4. **Hardened Electron Sandboxes & IPC**:
   - `desktop/electron/main.ts`: SHA-256 + `crypto.timingSafeEqual` Technician PIN verification with 5-attempt 60s lockout, authenticated `Ctrl+Shift+Q` prompt, protocol allowlists (`steam:`, `https:`, `http:`, `discord:`), restricted system binary blocklist outside Maintenance Mode, `shell: false` spawning, `execFile` process termination, DevTools & external navigation guards in packaged builds.
   - `admin-desktop/electron/main.ts`: crash guards, strict `http:`/`https:` external URL allowlist, DevTools & top-level navigation lockdown in packaged builds, plus `Ctrl+L` Cashier Desk Lock (`CashierLockOverlay.tsx`).
5. **Kazakhstan 22:00–06:00 Minor Curfew Shield & Immutable Audit Log**:
   - Enforces age verification on station unlock during restricted hours and logs financial/compliance/maintenance operations to `audit_logs`.

---

## One-Click LAN Production Startup & Deployment Hub

On the main server PC:

```bat
start-arena-production.bat
```

This auto-detects your host LAN IPv4 address, syncs client `config.json` files without truncating, starts FastAPI on `0.0.0.0:8000`, and opens either `PCClub-Admin-Control.exe` or the **Unified Deployment Hub**:

- **Deployment Portal UI**: `http://<SERVER_LAN_IP>:8000/download` (displays SHA-256 digests & live sizes for both `.exe` installers)
- **Gaming Kiosk Installer**: `http://<SERVER_LAN_IP>:8000/download/kiosk`
- **Admin Console Installer**: `http://<SERVER_LAN_IP>:8000/download/admin`
- **Security Posture Status**: `http://<SERVER_LAN_IP>:8000/api/system/security-status`

> For multi-PC development with hot-reloading Vite servers, run `start-all-dev.bat`.

---

## Packaging Standalone Windows Portable Executables

```powershell
# Package Gaming Kiosk Client -> desktop/release/PCClub-Gaming-Client.exe
cd desktop
npm run dist:portable

# Package Admin & Cashier Console -> admin-desktop/release/PCClub-Admin-Control.exe
cd ..\admin-desktop
npm run dist:portable
```

---

## Automated Verification & Test Suites

```powershell
# 1. Backend unit + security tests (221 tests) & Ruff linter
cd backend
.\.venv\Scripts\python.exe -m pytest tests/unit -q
.\.venv\Scripts\ruff.exe check app/core/security_middleware.py app/domain/loyalty.py app/api/v1/arena_v2.py app/models/kiosk.py app/models/__init__.py app/main.py tests/unit/test_arena_v2.py tests/unit/test_arena_v25.py tests/unit/test_arena_v26.py tests/unit/test_arena_v27.py tests/unit/test_arena_v29.py tests/unit/test_arena_v30.py tests/unit/test_arena_v31.py tests/unit/test_arena_v33.py tests/unit/test_arena_v34.py tests/unit/test_arena_v35.py tests/unit/test_arena_v36.py tests/unit/test_arena_v37.py tests/unit/test_arena_v38.py tests/unit/test_arena_v39.py tests/unit/test_arena_v40.py tests/unit/test_arena_v41.py tests/unit/test_arena_v42.py tests/unit/test_arena_v43.py tests/unit/test_arena_v44.py tests/unit/test_arena_v45.py tests/unit/test_arena_v46.py tests/unit/test_arena_v47.py tests/unit/test_security_hardening.py scripts/test_e2e.py

# 2. Live WebSocket + REST End-to-End Suite (43 steps; requires uvicorn running on :8000)
.\.venv\Scripts\python.exe scripts/test_e2e.py

# 3. Mobile domain tests (29 tests)
cd ..\mobile
npm test
```

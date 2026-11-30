"""Automated End-to-End Backend & WebSocket Verification for PC Club Arena OS."""

import asyncio
import json
import secrets
import sys
import urllib.error
import urllib.request

try:
    import websockets
except ImportError:
    print("[E2E] Error: 'websockets' library is required. Install via pip install websockets.")
    sys.exit(1)

BASE_HTTP = "http://127.0.0.1:8000"
BASE_WS = "ws://127.0.0.1:8000"
AUTH_TOKEN = "pc-kiosk-secret-token"
# Use VIP PC #9 and PC #10 so an open browser tab on pc-001 never hijacks E2E WebSockets
TEST_PC_A = "pc-009"
TEST_PC_B = "pc-010"


async def ws_recv_json(ws: websockets.ClientConnection, wait_sec: float = 8.0) -> dict:
    raw = await asyncio.wait_for(ws.recv(), timeout=wait_sec)
    return json.loads(raw)


def http_get(path: str) -> dict | list:
    url = f"{BASE_HTTP}{path}"
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=5) as res:
        return json.loads(res.read().decode("utf-8"))


def http_get_raw(path: str) -> bytes:
    url = f"{BASE_HTTP}{path}"
    with urllib.request.urlopen(url, timeout=5) as res:
        assert res.status == 200
        return res.read()


def http_request(method: str, path: str, data: dict | None = None) -> dict | list:
    url = f"{BASE_HTTP}{path}"
    body = json.dumps(data).encode("utf-8") if data is not None else None
    headers = {"Accept": "application/json"}
    if body is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=5) as res:
            return json.loads(res.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8")
        print(f"HTTP ERROR {e.code} on {method} {path}: {err_body}")
        raise


def http_post(path: str, data: dict | None = None) -> dict:
    return http_request("POST", path, data or {})  # type: ignore[return-value]


async def run_e2e() -> None:
    print("=" * 65)
    print(">>> STARTING AUTOMATED E2E VERIFICATION FOR PC CLUB ARENA OS <<<")
    print("=" * 65)

    # 1. System info, Security Status & DB Seed Verification
    print("\n[Step 1] Verifying System Info, Security Status and Database Seeding...")
    sys_info = http_get("/api/system/info")
    print(
        f" -> System Info: {sys_info.get('club_name')}, "
        f"v{sys_info.get('version')}, LAN IP: {sys_info.get('server_ip')}"
    )
    assert sys_info.get("status") == "online", "System info status is not online"

    sec_status = http_get("/api/system/security-status")
    assert sec_status.get("security_headers") is True  # type: ignore[union-attr]

    pcs = http_get("/api/admin/pcs")
    print(f" -> Loaded {len(pcs)} PCs from database/system.")
    assert len(pcs) >= 10, f"Expected at least 10 PCs, found {len(pcs)}"

    tariffs = http_get("/api/admin/tariffs")
    print(f" -> Loaded {len(tariffs)} Club Tariffs.")
    assert len(tariffs) >= 5, "Expected at least 5 tariffs seeded"
    print(" -> [PASS] Seed data, security status & system endpoints verified.")

    # Ensure clean baseline before WebSocket tests
    http_post(f"/api/pc/{TEST_PC_A}/lock")
    http_post(f"/api/pc/{TEST_PC_B}/lock")
    users_seed = http_get("/api/admin/users?q=player1")
    p1_seed = next((u for u in users_seed if u.get("username") == "player1"), None)  # type: ignore[union-attr]
    if p1_seed and int(p1_seed.get("balance_kzt", 0)) < 3000:
        needed = 3000 - int(p1_seed["balance_kzt"])
        http_post(
            f"/api/admin/users/{p1_seed['id']}/topup",
            {"amount_kzt": needed, "method": "CASH", "note": "E2E baseline top-up"},
        )

    # 2. WebSocket Connections for PC #9 and PC #10
    print(f"\n[Step 2] Connecting {TEST_PC_A} and {TEST_PC_B} via WebSocket...")
    ws1_url = f"{BASE_WS}/ws/pc/{TEST_PC_A}"
    ws2_url = f"{BASE_WS}/ws/pc/{TEST_PC_B}"

    async with websockets.connect(ws1_url) as ws1, websockets.connect(ws2_url) as ws2:
        await ws1.send(json.dumps({"type": "auth", "token": AUTH_TOKEN}))
        msg1 = await ws_recv_json(ws1)
        assert msg1.get("type") == "auth_ok", f"PC A auth failed: {msg1}"
        msg1_init = await ws_recv_json(ws1)
        print(f" -> {TEST_PC_A} Authenticated (QR Token: {msg1_init.get('qr_token')})")

        await ws2.send(json.dumps({"type": "auth", "token": AUTH_TOKEN}))
        msg2 = await ws_recv_json(ws2)
        assert msg2.get("type") == "auth_ok", f"PC B auth failed: {msg2}"
        msg2_init = await ws_recv_json(ws2)
        print(f" -> {TEST_PC_B} Authenticated (QR Token: {msg2_init.get('qr_token')})")

        # 3. Heartbeat & Telemetry Synchronization
        print(f"\n[Step 3] Sending Heartbeat Telemetry from {TEST_PC_A}...")
        await ws1.send(
            json.dumps(
                {
                    "type": "heartbeat",
                    "pc_id": TEST_PC_A,
                    "status": "LOCKED",
                    "remaining_seconds": 0,
                    "timestamp": 1234567890,
                }
            )
        )
        hb_resp = await ws_recv_json(ws1)
        assert hb_resp.get("type") == "heartbeat_ack"
        assert "qr_token" in hb_resp
        print(f" -> Heartbeat ACK verified (QR: {hb_resp.get('qr_token')})")

        # 4. Session Start (Remote UNLOCK)
        print(f"\n[Step 4] Triggering Remote UNLOCK for {TEST_PC_A} (player1, 3600s)...")
        unlock_res = http_post(
            f"/api/pc/{TEST_PC_A}/unlock", {"username": "player1", "remaining_seconds": 3600}
        )
        assert unlock_res.get("ok") is True
        ws1_unlock_msg = await ws_recv_json(ws1)
        assert ws1_unlock_msg.get("action") == "UNLOCK"
        assert ws1_unlock_msg.get("username") == "player1"
        assert ws1_unlock_msg.get("remaining_seconds") == 3600
        print(" -> [PASS] Session start successfully verified.")

        # 5. Live Time Extension (+30m)
        print("\n[Step 5] Triggering Time Extension (+1800s / +30m)...")
        extend_res = http_post(f"/api/pc/{TEST_PC_A}/extend", {"additional_seconds": 1800})
        assert extend_res.get("ok") is True
        ws1_extend_msg = await ws_recv_json(ws1)
        assert ws1_extend_msg.get("action") == "EXTEND"
        assert ws1_extend_msg.get("remaining_seconds") == 5400
        print(" -> [PASS] Time extension verified.")

        # 6. Bar Order Creation
        print(f"\n[Step 6] Placing Bar Order from {TEST_PC_A} over WebSocket...")
        await ws1.send(
            json.dumps(
                {
                    "type": "order_snack",
                    "description": "Red Bull 250ml x 1, Doritos Nacho Cheese x 1",
                }
            )
        )
        order_ack = await ws_recv_json(ws1)
        assert order_ack.get("type") == "order_received"
        print(f" -> Bar Order acknowledged: status={order_ack.get('status')}")

        # 7. Session Transfer ("Move Player": PC #9 -> PC #10)
        print(f"\n[Step 7] Testing Session Transfer ({TEST_PC_A} -> {TEST_PC_B})...")
        transfer_res = http_post(f"/api/pc/{TEST_PC_A}/transfer/{TEST_PC_B}")
        assert transfer_res.get("ok") is True

        ws1_lock_msg = await ws_recv_json(ws1)
        assert ws1_lock_msg.get("action") == "LOCK"

        ws2_unlock_msg = await ws_recv_json(ws2)
        assert ws2_unlock_msg.get("action") == "UNLOCK"
        assert ws2_unlock_msg.get("username") == "player1"
        assert ws2_unlock_msg.get("transferred_from") == TEST_PC_A
        print(f" -> [PASS] Atomic session transfer {TEST_PC_A} -> {TEST_PC_B} verified.")

        # 8. Dynamic Anti-Replay QR Unlock
        print("\n[Step 8] Testing Dynamic Anti-Replay QR Code Unlock...")
        http_post(f"/api/pc/{TEST_PC_B}/lock")
        ws2_lock = await ws_recv_json(ws2)
        assert ws2_lock.get("action") == "LOCK"

        await ws2.send(
            json.dumps(
                {
                    "type": "heartbeat",
                    "pc_id": TEST_PC_B,
                    "status": "LOCKED",
                    "remaining_seconds": 0,
                }
            )
        )
        hb2 = await ws_recv_json(ws2)
        active_qr_token = hb2.get("qr_token")
        assert active_qr_token

        qr_unlock_res = http_post(
            "/api/pc/qr-unlock",
            {
                "pc_id": TEST_PC_B,
                "qr_token": active_qr_token,
                "username": "player1",
                "duration_minutes": 60,
            },
        )
        assert qr_unlock_res.get("ok") is True
        ws2_qr_unlock = await ws_recv_json(ws2)
        assert ws2_qr_unlock.get("action") == "UNLOCK"

        try:
            http_post(
                "/api/pc/qr-unlock",
                {
                    "pc_id": TEST_PC_B,
                    "qr_token": active_qr_token,
                    "username": "player1",
                    "duration_minutes": 60,
                },
            )
            raise AssertionError("Anti-replay check failed: replayed token was accepted!")
        except urllib.error.HTTPError as err:
            assert err.code == 400
            print(" -> [PASS] Anti-replay rejected replayed token (HTTP 400).")

        # 9. Lock PC B
        print(f"\n[Step 9] Terminating Session (LOCK {TEST_PC_B})...")
        http_post(f"/api/pc/{TEST_PC_B}/lock")
        ws2_final_lock = await ws_recv_json(ws2)
        assert ws2_final_lock.get("action") == "LOCK"

    # 10. Crash & Reboot Session Recovery Verification
    print("\n[Step 10] Testing Crash & Reboot Session Recovery...")
    http_post(f"/api/pc/{TEST_PC_A}/unlock", {"username": "player1", "remaining_seconds": 3600})
    async with websockets.connect(ws1_url) as ws_reboot:
        await ws_reboot.send(json.dumps({"type": "auth", "token": AUTH_TOKEN}))
        assert (await ws_recv_json(ws_reboot)).get("type") == "auth_ok"
        recovery_msg = await ws_recv_json(ws_reboot)
        assert recovery_msg.get("action") == "UNLOCK"
        assert recovery_msg.get("is_recovery") is True
        assert recovery_msg.get("remaining_seconds", 0) > 3500
        print(" -> [PASS] Crash recovery UNLOCK verified.")

    http_post(f"/api/pc/{TEST_PC_A}/lock")

    # 11. Locked PC False-Recovery Regression + Lock Screen Call Admin Alert
    print("\n[Step 11] Verifying LOCK prevents false recovery & Alert propagates to Admin...")
    async with websockets.connect(ws1_url) as ws_clean:
        await ws_clean.send(json.dumps({"type": "auth", "token": AUTH_TOKEN}))
        assert (await ws_recv_json(ws_clean)).get("type") == "auth_ok"
        first_msg = await ws_recv_json(ws_clean)
        assert first_msg.get("type") == "qr_token_update"

        http_post(
            f"/api/pc/{TEST_PC_A}/call-admin",
            {"reason": "Cash Top-Up", "message": "E2E Lock Screen Help"},
        )
        pcs_alert = http_get("/api/admin/pcs")
        pca_alert = next(p for p in pcs_alert if p["pc_id"] == TEST_PC_A)
        assert pca_alert["status"] == "ALERT"
        http_post(f"/api/pc/{TEST_PC_A}/clear-alert")
        pcs_cleared = http_get("/api/admin/pcs")
        pca_cleared = next(p for p in pcs_cleared if p["pc_id"] == TEST_PC_A)
        assert pca_cleared["status"] == "FREE"
        print(" -> [PASS] Call-admin alert lifecycle verified.")

        # 12. Pause/Resume + Live Wallet Top-Up Push
        print("\n[Step 12] Testing Pause/Resume & Real-Time Wallet Top-Up WS Push...")
        http_post(
            f"/api/pc/{TEST_PC_A}/unlock", {"username": "player1", "remaining_seconds": 3600}
        )
        assert (await ws_recv_json(ws_clean)).get("action") == "UNLOCK"

        http_post(f"/api/pc/{TEST_PC_A}/pause")
        assert (await ws_recv_json(ws_clean)).get("action") == "PAUSE"

        http_post(f"/api/pc/{TEST_PC_A}/resume")
        assert (await ws_recv_json(ws_clean)).get("action") == "RESUME"

        users_list = http_get("/api/admin/users?q=player1")
        p1 = next(u for u in users_list if u["username"] == "player1")
        before_bal = p1["balance_kzt"]
        http_post(
            f"/api/admin/users/{p1['id']}/topup",
            {"amount_kzt": 500, "method": "KASPI", "note": "E2E live push"},
        )
        bal_ev = await ws_recv_json(ws_clean)
        assert bal_ev.get("action") == "BALANCE_UPDATE"
        actual_delta = int(bal_ev["balance"]) - int(before_bal)
        assert actual_delta >= 500
        http_post(
            f"/api/admin/users/{p1['id']}/topup",
            {"amount_kzt": -actual_delta, "method": "BONUS", "note": "E2E cleanup"},
        )
        _ = await ws_recv_json(ws_clean)
        print(f" -> [PASS] Pause/Resume & Wallet Top-Up WS push (+{actual_delta} KZT) verified.")

        http_post(f"/api/pc/{TEST_PC_A}/lock")
        _ = await ws_recv_json(ws_clean)

        # 13. Station Hold Reservation & Cancel
        print("\n[Step 13] Testing Cashier Station Reservation Hold & Cancellation...")
        http_post(f"/api/pc/{TEST_PC_A}/reserve", {"username": "Vaqlur", "duration_minutes": 30})
        res_ev = await ws_recv_json(ws_clean)
        assert res_ev.get("action") == "RESERVATION_UPDATE" and res_ev.get("is_reserved") is True
        http_request("DELETE", f"/api/pc/{TEST_PC_A}/reserve")
        unres_ev = await ws_recv_json(ws_clean)
        assert (
            unres_ev.get("action") == "RESERVATION_UPDATE" and unres_ev.get("is_reserved") is False
        )
        print(" -> [PASS] Live reservation hold & cancellation verified.")

        # 15. Arena v2: Promo Code Redemption + Loyalty Tier
        print("\n[Step 15] Testing Promo Code CRUD, KZT/Minutes WS Redemption & Loyalty...")
        http_post(
            f"/api/pc/{TEST_PC_A}/unlock", {"username": "player1", "remaining_seconds": 3600}
        )
        _ = await ws_recv_json(ws_clean)

        suffix = secrets.token_hex(3).upper()
        kzt_code = f"E2EKZT{suffix}"
        min_code = f"E2EMIN{suffix}"
        p_kzt = http_post(
            "/api/admin/promos",
            {"code": kzt_code, "reward_type": "BONUS_KZT", "value": 750, "max_uses": 5},
        )
        p_min = http_post(
            "/api/admin/promos",
            {"code": min_code, "reward_type": "BONUS_MINUTES", "value": 15, "max_uses": 5},
        )

        redeem_kzt = http_post(
            f"/api/pc/{TEST_PC_A}/redeem-promo", {"code": kzt_code, "username": "player1"}
        )
        assert redeem_kzt.get("ok") is True
        ws_promo_bal = await ws_recv_json(ws_clean)
        assert (
            ws_promo_bal.get("action") == "BALANCE_UPDATE"
            and ws_promo_bal.get("added_kzt") == 750
        )

        redeem_min = http_post(
            f"/api/pc/{TEST_PC_A}/redeem-promo", {"code": min_code, "username": "player1"}
        )
        assert redeem_min.get("ok") is True
        ws_promo_ext = await ws_recv_json(ws_clean)
        assert ws_promo_ext.get("action") == "EXTEND" and ws_promo_ext.get("added_seconds") == 900

        loyalty = http_get(f"/api/pc/{TEST_PC_A}/loyalty/player1")
        assert "tier" in loyalty and "cashback_pct" in loyalty and "progress_pct" in loyalty  # type: ignore[operator]

        http_request("DELETE", f"/api/admin/promos/{p_kzt['id']}")
        http_request("DELETE", f"/api/admin/promos/{p_min['id']}")
        http_post(
            f"/api/admin/users/{p1['id']}/topup",
            {"amount_kzt": -750, "method": "BONUS", "note": "E2E promo cleanup"},
        )
        _ = await ws_recv_json(ws_clean)
        print(" -> [PASS] Promo codes & Loyalty verified.")

        # 16. Arena v2: Self-Service Kaspi QR Top-Up
        print("\n[Step 16] Testing Self-Service Kaspi QR Top-Up & Cashback WS Push...")
        inv = http_post(
            f"/api/pc/{TEST_PC_A}/kaspi-topup/init", {"username": "player1", "amount_kzt": 2000}
        )
        assert inv.get("ok") is True and "kaspi.kz" in inv.get("qr_payload", "")
        conf = http_post(f"/api/pc/{TEST_PC_A}/kaspi-topup/{inv['invoice_id']}/confirm")
        assert conf.get("ok") is True
        total_credited = int(conf["data"]["total_credit_kzt"])
        ws_kaspi = await ws_recv_json(ws_clean)
        assert (
            ws_kaspi.get("action") == "BALANCE_UPDATE"
            and ws_kaspi.get("added_kzt") == total_credited
        )
        http_post(
            f"/api/admin/users/{p1['id']}/topup",
            {"amount_kzt": -total_credited, "method": "BONUS", "note": "E2E kaspi cleanup"},
        )
        _ = await ws_recv_json(ws_clean)
        http_post(f"/api/pc/{TEST_PC_A}/lock")
        _ = await ws_recv_json(ws_clean)
        print(f" -> [PASS] Kaspi QR self top-up (+{total_credited} KZT) verified.")

    # 14. Tariff CRUD, Shift History & Live Analytics
    print("\n[Step 14] Testing Tariff CRUD, Shifts Archive & Live Analytics...")
    created_t = http_post(
        "/api/admin/tariffs",
        {"name": "E2E Temp Pack", "zone": "Standard", "duration_minutes": 120, "price_kzt": 1800},
    )
    assert created_t.get("id")
    updated_t = http_request(
        "PUT", f"/api/admin/tariffs/{created_t['id']}", {"price_kzt": 1700}
    )
    assert updated_t["price_kzt"] == 1700  # type: ignore[index]
    http_request("DELETE", f"/api/admin/tariffs/{created_t['id']}")

    shifts = http_get("/api/admin/shifts")
    analytics = http_get("/api/admin/analytics")
    assert isinstance(shifts, list) and len(shifts) >= 1
    assert analytics["occupancy"]["total_pcs"] >= 10  # type: ignore[index]
    print(" -> [PASS] Tariff CRUD, shift history, and live analytics verified.")

    # 17. Bar POS Live Stock Deduction & Restock
    print("\n[Step 17] Testing Bar POS Inventory Live Stock Deduction & Restock...")
    menu = http_get("/api/bar/menu")
    sample_item = next(m for m in menu if int(m["stock_qty"]) >= 2)
    orig_stock = int(sample_item["stock_qty"])
    ord_res = http_post(
        f"/api/pc/{TEST_PC_A}/order",
        {
            "items": [
                {"name": sample_item["name"], "quantity": 1, "price_kzt": sample_item["price_kzt"]}
            ],
            "total_kzt": sample_item["price_kzt"],
            "username": "player1",
            "pay_from_balance": False,
            "note": "E2E stock test",
        },
    )
    assert ord_res.get("ok") is True
    menu_after = http_get("/api/bar/menu")
    updated_item = next(m for m in menu_after if m["id"] == sample_item["id"])
    assert int(updated_item["stock_qty"]) == orig_stock - 1
    restock_res = http_post(
        f"/api/admin/bar/products/{sample_item['id']}/restock", {"delta_qty": 1}
    )
    assert restock_res.get("stock_qty") == orig_stock
    print(f" -> [PASS] Bar POS stock deducted ({orig_stock} -> {orig_stock - 1}) and restocked.")

    # 18. Tournament Lifecycle, KZ 22:00 Curfew, Verify-PIN & Audit Trail
    print("\n[Step 18] Testing Tournament Bracket, KZ Curfew, Cashier PIN & Audit Trail...")
    t_create = http_post(
        "/api/admin/tournaments",
        {
            "name": f"E2E Mini Cup {secrets.token_hex(2).upper()}",
            "game": "Counter-Strike 2",
            "format": "5v5",
            "entry_fee_kzt": 0,
            "prize_pool_kzt": 50000,
            "max_teams": 4,
        },
    )
    tid = t_create["id"]
    http_post(
        f"/api/tournaments/{tid}/register",
        {"team_name": "Alpha Five", "captain_username": "player1"},
    )
    http_post(
        f"/api/tournaments/{tid}/register",
        {"team_name": "Beta Squad", "captain_username": "Vaqlur"},
    )
    started = http_post(f"/api/admin/tournaments/{tid}/start")
    assert started.get("status") == "LIVE"
    first_match_id = started["bracket"][0]["matches"][0]["id"]
    adv = http_post(
        f"/api/admin/tournaments/{tid}/advance",
        {"match_id": first_match_id, "winner": "Alpha Five"},
    )
    assert adv.get("status") == "COMPLETED" and adv.get("champion") == "Alpha Five"
    http_request("DELETE", f"/api/admin/tournaments/{tid}")

    pin_res = http_post("/api/admin/verify-pin", {"pin": "admin123"})
    assert pin_res.get("ok") is True

    curfew = http_get("/api/admin/compliance/minors")
    assert curfew.get("timezone") == "Asia/Almaty"  # type: ignore[union-attr]
    logs = http_get("/api/admin/audit-logs")
    actions = {entry["action"] for entry in logs}
    assert {"KASPI_QR_TOPUP", "BAR_RESTOCK", "TOURNAMENT_ADVANCE", "CASHIER_DESK_UNLOCK"} <= actions
    print(" -> [PASS] Tournament bracket, PIN check, KZ curfew, and audit log verified.")

    # 19. Arena v2.5: Hall of Fame Leaderboard, Live Board & TV Display
    print("\n[Step 19] Testing Hall of Fame Leaderboard, Live Board & /tv Spectator Display...")
    hof = http_get("/api/leaderboard")
    assert isinstance(hof, dict) and len(hof.get("players", [])) >= 1
    board = http_get("/api/arena/live-board")
    assert board.get("total_pcs", 0) >= 10  # type: ignore[union-attr]
    tv_html = http_get_raw("/tv").decode("utf-8")
    assert "LIVE SPECTATOR BOARD" in tv_html
    print(" -> [PASS] Leaderboard, Live Board & /tv Spectator page verified.")

    # 20. Arena v2.5: Maintenance Ticket Lifecycle & Excel CSV Financial Export
    print("\n[Step 20] Testing Maintenance Ticket Desk & Financial CSV Export...")
    t_res = http_post(
        f"/api/pc/{TEST_PC_A}/report-issue",
        {
            "reported_by": "player1",
            "category": "Audio",
            "description": "E2E headset mic static check",
            "priority": "HIGH",
        },
    )
    ticket_id = t_res["ticket"]["id"]
    tickets = http_get("/api/admin/tickets")
    assert any(t["id"] == ticket_id for t in tickets)
    resolved = http_request(
        "PATCH",
        f"/api/admin/tickets/{ticket_id}",
        {"status": "RESOLVED", "resolution_note": "Replaced headset cable"},
    )
    assert resolved.get("status") == "RESOLVED"  # type: ignore[union-attr]

    raw_csv = http_get_raw("/api/admin/reports/export-csv")
    assert raw_csv.startswith(b"\xef\xbb\xbf"), "Expected UTF-8 BOM for Excel CSV"
    print(" -> [PASS] Maintenance tickets & UTF-8 BOM CSV export verified.")

    # 21. Arena v2.6: Itemized Active Session Receipt & Bulk Zone Bonus Time Compensation
    print("\n[Step 21] Testing Session Receipt & Multi-PC Zone Bonus Compensation...")
    http_post(
        f"/api/pc/{TEST_PC_B}/unlock",
        {"username": "player1", "remaining_seconds": 1800, "charge_balance": False},
    )
    receipt = http_get(f"/api/pc/{TEST_PC_B}/active-receipt")
    assert isinstance(receipt, dict) and receipt.get("pc_id") == TEST_PC_B
    bulk = http_post(
        "/api/admin/pcs/bulk-extend",
        {"zone": "VIP", "minutes": 10, "reason": "E2E Bonus Gift"},
    )
    assert isinstance(bulk, dict) and bulk.get("affected_count", 0) >= 1
    http_post(f"/api/pc/{TEST_PC_B}/lock")
    cnt = bulk.get("affected_count")
    print(f" -> [PASS] Session receipt & bulk VIP extend ({cnt} PC) verified.")

    # 22. Arena v2.6: Hardware High-Load / Thermal Alert Flag Verification
    print("\n[Step 22] Testing High-Load Thermal Alert Telemetry Flag...")
    pcs_snapshot = http_get("/api/admin/pcs")
    assert isinstance(pcs_snapshot, list) and len(pcs_snapshot) > 0
    assert "thermal_alert" in pcs_snapshot[0], "thermal_alert missing on /api/admin/pcs item"
    print(" -> [PASS] Station thermal_alert schema verified.")

    # 23. Arena v2.7: LAN Squad Finder (LFG) & Self Seat Switch
    print("\n[Step 23] Testing LAN Squad Finder (LFG) & Self Seat Switch...")
    lfg_res = http_post(
        "/api/lfg",
        {
            "creator_username": "player1",
            "pc_label": "PC #9",
            "game": "Counter-Strike 2",
            "slots_needed": 2,
            "rank_note": "E2E Premier",
        },
    )
    lfg_id = lfg_res["post"]["id"]
    joined_lfg = http_post(f"/api/lfg/{lfg_id}/join", {"username": "Vaqlur"})
    assert joined_lfg.get("post", {}).get("status") == "FULL"
    http_request("DELETE", f"/api/lfg/{lfg_id}")

    http_post(
        f"/api/pc/{TEST_PC_A}/unlock",
        {"username": "player1", "remaining_seconds": 1800, "charge_balance": False},
    )
    switched = http_post(f"/api/pc/{TEST_PC_A}/self-switch", {"target_pc_id": TEST_PC_B})
    assert switched.get("ok") is True
    http_post(f"/api/pc/{TEST_PC_B}/lock")
    print(" -> [PASS] LFG squad post + join + self seat switch verified.")

    # 24. Arena v2.7: Cashier Live Shift Handover Notes
    print("\n[Step 24] Testing Cashier Shift Handover Notes...")
    shift_note = http_request(
        "PATCH",
        "/api/admin/shift/notes",
        {"notes": "E2E Handover Note Verified", "cashier_name": "E2E Cashier"},
    )
    assert shift_note.get("ok") is True  # type: ignore[union-attr]
    print(" -> [PASS] Live Cashier shift handover note verified.")

    # 25. Arena v2.8: Live Arena Ticker Feed
    print("\n[Step 25] Testing Live Arena Ticker Feed...")
    ticker = http_get("/api/arena/ticker")
    assert isinstance(ticker, dict) and ticker.get("version") == "2.8.0"
    assert any(it.get("tag") == "ARENA" for it in ticker.get("items", []))
    print(f" -> [PASS] Arena Live Ticker ({len(ticker.get('items', []))} items) verified.")

    # 26. Arena v2.9: Executive Owner Digest & Station Health Diagnostics
    print("\n[Step 26] Testing Executive Owner Digest & Station Health Diagnostics...")
    digest = http_get("/api/admin/reports/executive-digest")
    assert isinstance(digest, dict) and digest.get("version") == "2.9.0"
    diag = http_post(f"/api/pc/{TEST_PC_A}/diagnostics")
    assert isinstance(diag, dict) and diag.get("health_grade") in (
        "OPTIMAL",
        "WARNING",
        "CRITICAL",
    )
    print(f" -> [PASS] Executive Digest & Diagnostics (grade={diag.get('health_grade')}) verified.")

    # 27. Arena v3.0: Cluster Infrastructure Health Matrix
    print("\n[Step 27] Testing System Health Matrix v3.0...")
    hm = http_get("/api/system/health-matrix")
    assert isinstance(hm, dict) and hm.get("version") == "3.0.0" and hm.get("db_connected")
    on_cnt, tot_cnt = hm.get("online_pcs"), hm.get("total_pcs")
    print(f" -> [PASS] Health Matrix ({on_cnt}/{tot_cnt} online) verified.")

    # 28. Arena v3.1: Happy Hour Flash Sale & Player Play History
    print("\n[Step 28] Testing Happy Hour Flash Sale & Player History...")
    hh_on = http_post(
        "/api/admin/happy-hour",
        {"active": True, "discount_pct": 20, "label": "E2E Cyber Flash Sale"},
    )
    assert isinstance(hh_on, dict) and hh_on.get("active") is True
    hh_get = http_get("/api/arena/happy-hour")
    assert isinstance(hh_get, dict) and hh_get.get("active") is True
    http_post(
        "/api/admin/happy-hour",
        {"active": False, "discount_pct": 20, "label": "Cyber Flash Happy Hour"},
    )
    hist = http_get("/api/players/player1/history")
    assert isinstance(hist, dict) and hist.get("total_sessions", 0) >= 1
    print(" -> [PASS] Happy Hour Flash Sale & Player History verified.")

    # 29. Arena v3.3: Members CRM Excel CSV Export
    print("\n[Step 29] Testing Members CRM CSV Export...")
    crm_csv = http_get_raw("/api/admin/players/export-csv")
    assert crm_csv.startswith(b"\xef\xbb\xbf")
    assert "Username,Phone,Balance (KZT)" in crm_csv.decode("utf-8-sig")
    print(" -> [PASS] Members CRM UTF-8 BOM CSV export verified.")

    # 30. Arena v3.4: Promo Voucher Redemption Audit Ledger
    print("\n[Step 30] Testing Promo Redemption Audit Ledger v3.4...")
    redemptions = http_get("/api/admin/promos/redemptions")
    assert isinstance(redemptions, list) and len(redemptions) >= 1
    assert {"code", "username", "value"}.issubset(redemptions[0].keys())
    print(f" -> [PASS] Promo redemption audit ledger ({len(redemptions)} rows) verified.")

    # 31. Arena v3.5: Bar POS Low-Stock Watch & Inventory Valuation
    print("\n[Step 31] Testing Bar POS Low-Stock Watch v3.5...")
    low_stock = http_get("/api/admin/bar/low-stock")
    assert isinstance(low_stock, dict) and low_stock.get("version") == "3.5.0"
    assert low_stock.get("total_skus", 0) >= 1 and "total_inventory_kzt" in low_stock
    skus = low_stock.get("total_skus")
    val_kzt = low_stock.get("total_inventory_kzt")
    print(f" -> [PASS] Bar low-stock summary ({skus} SKUs, {val_kzt} KZT) verified.")

    # 32. Arena v3.6: 24-Hour Peak Activity Heatmap
    print("\n[Step 32] Testing 24-Hour Peak Activity Heatmap v3.6...")
    heatmap = http_get("/api/admin/analytics/hourly-activity")
    assert isinstance(heatmap, dict) and heatmap.get("version") == "3.6.0"
    assert len(heatmap.get("hours", [])) == 24 and heatmap.get("total_sessions", 0) >= 1
    peak_hr = heatmap.get("peak_hour")
    print(f" -> [PASS] 24-hour heatmap verified (peak_hour={peak_hr}).")

    # 33. Arena v3.7: P2P Gift Transfer & Cashier Wallet Refund/Compensation
    print("\n[Step 33] Testing P2P Gift Transfer & Cashier Refund v3.7...")
    users_list = http_get("/api/admin/users")
    p1 = next((u for u in users_list if u.get("username") == "player1"), None)
    assert p1 is not None
    comp = http_post(
        f"/api/admin/users/{p1['id']}/refund",
        {"amount_kzt": 600, "mode": "COMPENSATION_CREDIT", "reason": "E2E bonus"},
    )
    assert comp.get("balance_kzt", 0) >= 600
    ref_res = http_post(
        f"/api/admin/users/{p1['id']}/refund",
        {"amount_kzt": 600, "mode": "DEDUCT_REFUND", "reason": "E2E settle"},
    )
    assert ref_res.get("ok") is True
    other = next((u for u in users_list if u.get("username") not in ("player1", "admin")), None)
    if other:
        http_post(
            f"/api/admin/users/{p1['id']}/topup",
            {"amount_kzt": 500, "method": "CASH", "note": "E2E gift seed"},
        )
        gift = http_post(
            "/api/players/gift-balance",
            {
                "sender_username": "player1",
                "recipient_username": other["username"],
                "amount_kzt": 300,
                "note": "E2E GG",
            },
        )
        assert gift.get("ok") is True
    print(" -> [PASS] P2P gift transfer & cashier wallet adjustment verified.")

    # 34. Arena v3.8: Lobby TV v2 Interactive Broadcast & Live Banner
    print("\n[Step 34] Testing Lobby TV v2 Interactive Broadcast Banner v3.8...")
    bn_on = http_post(
        "/api/admin/tv-banner",
        {"active": True, "message": "E2E Arena Finals Tonight", "accent": "gold"},
    )
    assert bn_on.get("active") is True
    board_v2 = http_get("/api/arena/live-board")
    assert board_v2.get("tv_banner", {}).get("active") is True
    http_post("/api/admin/tv-banner", {"active": False, "message": "", "accent": "cyan"})
    print(" -> [PASS] Lobby TV v2 banner & live-board metadata verified.")

    # 35. Arena v3.9: Daily Arena Goal Tracker & Fleet Readiness Index
    print("\n[Step 35] Testing Daily Goal & Fleet Readiness v3.9...")
    dg = http_post(
        "/api/admin/daily-goal",
        {"target_revenue_kzt": 150000, "target_sessions": 40},
    )
    assert isinstance(dg, dict) and dg.get("version") == "3.9.0"
    rd = http_get("/api/admin/maintenance/readiness")
    assert isinstance(rd, dict) and "readiness_score_pct" in rd
    score = rd.get("readiness_score_pct")
    print(f" -> [PASS] Daily Goal & Fleet Readiness ({score}%) verified.")

    # 36. Arena v4.0: Security Compliance Report & Player Cyber Rank Card
    print("\n[Step 36] Testing Compliance Report & Cyber Rank Card v4.0...")
    comp_rep = http_get("/api/admin/security/compliance-report")
    assert isinstance(comp_rep, dict) and comp_rep.get("version") == "4.0.0"
    assert "audit_summary_24h" in comp_rep
    rc = http_get("/api/players/player1/rank-card")
    assert isinstance(rc, dict) and rc.get("version") == "4.0.0"
    r_title = rc.get("rank_title")
    print(f" -> [PASS] Compliance Report & Cyber Rank ({r_title}) verified.")

    # 37. Arena v4.1: Bar POS Category Sales Breakdown
    print("\n[Step 37] Testing Bar POS Category Sales Breakdown v4.1...")
    bar_brk = http_get("/api/admin/bar/sales-breakdown")
    assert isinstance(bar_brk, dict) and bar_brk.get("version") == "4.1.0"
    assert "categories" in bar_brk and "total_revenue_kzt" in bar_brk
    b_rev = bar_brk.get("total_revenue_kzt")
    print(f" -> [PASS] Bar sales breakdown (revenue={b_rev} KZT) verified.")

    # 38. Arena v4.2: Tournament Quick-Clone
    print("\n[Step 38] Testing Tournament Quick-Clone v4.2...")
    cups = http_get("/api/tournaments")
    assert isinstance(cups, list) and len(cups) >= 1
    cloned = http_post(f"/api/admin/tournaments/{cups[0]['id']}/clone")
    assert cloned.get("ok") is True and "(Rematch)" in cloned["tournament"]["name"]
    http_request("DELETE", f"/api/admin/tournaments/{cloned['tournament']['id']}")
    print(" -> [PASS] Tournament quick-clone & cleanup verified.")

    # 39. Arena v4.3: Shift Cash Drawer Summary & Variance
    print("\n[Step 39] Testing Shift Cash Drawer Summary v4.3...")
    sh_sum = http_get("/api/admin/shift/summary")
    assert isinstance(sh_sum, dict) and sh_sum.get("version") == "4.3.0"
    assert "expected_drawer_cash_kzt" in sh_sum and "kaspi_kzt" in sh_sum
    exp_cash = sh_sum.get("expected_drawer_cash_kzt")
    print(f" -> [PASS] Shift cash summary (expected_cash={exp_cash} KZT) verified.")

    # 40. Arena v4.4: Tariff Zone Pricing Estimator
    print("\n[Step 40] Testing Tariff Zone Pricing Estimator v4.4...")
    est = http_get("/api/tariffs/estimate?zone=VIP&minutes=180&username=player1")
    assert isinstance(est, dict) and est.get("version") == "4.4.0"
    assert est.get("final_price_kzt", 0) > 0
    f_price = est.get("final_price_kzt")
    print(f" -> [PASS] Tariff zone price estimate (VIP 180m={f_price} KZT) verified.")

    # 41. Arena v4.5: Top Played Arena Games Telemetry Leaderboard
    print("\n[Step 41] Testing Top Played Games Telemetry v4.5...")
    tg = http_get("/api/admin/analytics/top-games")
    assert isinstance(tg, dict) and tg.get("version") == "4.5.0"
    assert isinstance(tg.get("games"), list) and tg.get("total_sessions", 0) >= 1
    top_g = tg["games"][0]["game"] if tg["games"] else "N/A"
    print(f" -> [PASS] Top played games telemetry (top={top_g}) verified.")

    # 42. Arena v4.6: Member Birthday Perks Scanner
    print("\n[Step 42] Testing Member Birthday Perks Scanner v4.6...")
    bd = http_get("/api/admin/players/birthdays?days_ahead=30")
    assert isinstance(bd, dict) and bd.get("version") == "4.6.0"
    assert isinstance(bd.get("upcoming"), list) and "count" in bd
    print(f" -> [PASS] Birthday perks scanner (upcoming={bd.get('count')}) verified.")

    # 43. Arena v4.7: Bulk Maintenance Recovery
    print("\n[Step 43] Testing Bulk Maintenance Recovery v4.7...")
    clr = http_post("/api/admin/maintenance/clear-all")
    assert isinstance(clr, dict) and clr.get("version") == "4.7.0"
    assert int(clr.get("restored_pcs", -1)) >= 0
    print(f" -> [PASS] Bulk maintenance clear verified (restored={clr.get('restored_pcs')}).")

    print("\n" + "=" * 65)
    print(">>> ALL 43 E2E AUTOMATED VERIFICATION TESTS PASSED SUCCESSFULLY! <<<")
    print("=" * 65)


if __name__ == "__main__":
    asyncio.run(run_e2e())

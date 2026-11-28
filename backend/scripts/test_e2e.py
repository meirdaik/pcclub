"""Automated End-to-End Backend & WebSocket Verification for PC Club."""

import asyncio
import json
import sys
import urllib.request
import urllib.error

# Ensure websockets library is available
try:
    import websockets
except ImportError:
    print("[E2E] Error: 'websockets' library is required. Install via pip install websockets.")
    sys.exit(1)

BASE_HTTP = "http://127.0.0.1:8000"
BASE_WS = "ws://127.0.0.1:8000"
AUTH_TOKEN = "pc-kiosk-secret-token"

def http_get(path: str) -> dict | list:
    url = f"{BASE_HTTP}{path}"
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=5) as res:
        return json.loads(res.read().decode("utf-8"))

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

async def run_e2e():
    print("=" * 65)
    print(">>> STARTING AUTOMATED E2E VERIFICATION FOR PC CLUB SYSTEM <<<")
    print("=" * 65)

    # 1. System info and DB Seed Verification
    print("\n[Step 1] Verifying System Info and Database Seeding...")
    sys_info = http_get("/api/system/info")
    print(f" -> System Info: Club: '{sys_info.get('club_name')}', LAN IP: {sys_info.get('server_ip')}")
    assert sys_info.get("status") == "online", "System info status is not online"

    pcs = http_get("/api/admin/pcs")
    print(f" -> Loaded {len(pcs)} PCs from database/system.")
    assert len(pcs) >= 10, f"Expected at least 10 PCs, found {len(pcs)}"

    tariffs = http_get("/api/admin/tariffs")
    print(f" -> Loaded {len(tariffs)} Club Tariffs:")
    for t in tariffs[:3]:
        print(f"    * {t.get('name')} ({t.get('zone_name')}) - {t.get('price_kzt')} KZT ({t.get('duration_minutes')}m)")
    assert len(tariffs) >= 5, "Expected at least 5 tariffs seeded"
    print(" -> [PASS] Seed data & system endpoints verified.")

    # Ensure clean baseline before WebSocket tests (lock pc-001/pc-002 & ensure player1 has >= 3000 KZT)
    http_post("/api/pc/pc-001/lock")
    http_post("/api/pc/pc-002/lock")
    users_seed = http_get("/api/admin/users?q=player1")
    p1_seed = next((u for u in users_seed if u.get("username") == "player1"), None)  # type: ignore[union-attr]
    if p1_seed and int(p1_seed.get("balance_kzt", 0)) < 3000:
        needed = 3000 - int(p1_seed["balance_kzt"])
        http_post(
            f"/api/admin/users/{p1_seed['id']}/topup",
            {"amount_kzt": needed, "method": "CASH", "note": "E2E baseline top-up"},
        )
        print(f" -> Topped up player1 by +{needed} KZT for clean E2E baseline (3000 KZT).")

    # 2. WebSocket Connections for PC #1 and PC #2
    print("\n[Step 2] Connecting PC #1 (pc-001) and PC #2 (pc-002) via WebSocket...")
    ws1_url = f"{BASE_WS}/ws/pc/pc-001"
    ws2_url = f"{BASE_WS}/ws/pc/pc-002"

    async with websockets.connect(ws1_url) as ws1, websockets.connect(ws2_url) as ws2:
        # Authenticate PC #1
        await ws1.send(json.dumps({"type": "auth", "token": AUTH_TOKEN}))
        msg1 = json.loads(await ws1.recv())
        assert msg1.get("type") == "auth_ok", f"PC 1 auth failed: {msg1}"
        msg1_init = json.loads(await ws1.recv())
        qr_token_pc1 = msg1_init.get("qr_token")
        print(f" -> PC #1 Connected & Authenticated (Initial QR Token: {qr_token_pc1})")

        # Authenticate PC #2
        await ws2.send(json.dumps({"type": "auth", "token": AUTH_TOKEN}))
        msg2 = json.loads(await ws2.recv())
        assert msg2.get("type") == "auth_ok", f"PC 2 auth failed: {msg2}"
        msg2_init = json.loads(await ws2.recv())
        qr_token_pc2 = msg2_init.get("qr_token")
        print(f" -> PC #2 Connected & Authenticated (Initial QR Token: {qr_token_pc2})")

        # 3. Heartbeat & Telemetry Synchronization
        print("\n[Step 3] Sending Heartbeat Telemetry from PC #1...")
        await ws1.send(json.dumps({
            "type": "heartbeat",
            "pc_id": "pc-001",
            "status": "LOCKED",
            "remaining_seconds": 0,
            "timestamp": 1234567890
        }))
        hb_resp = json.loads(await ws1.recv())
        assert hb_resp.get("type") == "heartbeat_ack", f"Unexpected heartbeat response: {hb_resp}"
        assert "qr_token" in hb_resp, "Expected rotating qr_token in heartbeat_ack"
        print(f" -> Heartbeat ACK verified with rotating QR Token: {hb_resp.get('qr_token')}")

        # 4. Session Start (Remote UNLOCK)
        print("\n[Step 4] Triggering Remote UNLOCK for PC #1 (player1, 3600s)...")
        unlock_res = http_post("/api/pc/pc-001/unlock", {
            "username": "player1",
            "remaining_seconds": 3600
        })
        assert unlock_res.get("ok") is True, f"Unlock failed: {unlock_res}"

        ws1_unlock_msg = json.loads(await ws1.recv())
        print(f" -> PC #1 received payload: action={ws1_unlock_msg.get('action')}, user={ws1_unlock_msg.get('username')}, rem={ws1_unlock_msg.get('remaining_seconds')}s")
        assert ws1_unlock_msg.get("action") == "UNLOCK", f"Expected UNLOCK action, got {ws1_unlock_msg}"
        assert ws1_unlock_msg.get("username") == "player1"
        assert ws1_unlock_msg.get("remaining_seconds") == 3600
        print(" -> [PASS] Session start successfully verified.")

        # 5. Live Time Extension (+30m)
        print("\n[Step 5] Triggering Time Extension (+1800s / +30m)...")
        extend_res = http_post("/api/pc/pc-001/extend", {"additional_seconds": 1800})
        assert extend_res.get("ok") is True, f"Extend failed: {extend_res}"

        ws1_extend_msg = json.loads(await ws1.recv())
        print(f" -> PC #1 received EXTEND payload: new remaining={ws1_extend_msg.get('remaining_seconds')}s (+{ws1_extend_msg.get('added_seconds')}s)")
        assert ws1_extend_msg.get("action") == "EXTEND"
        assert ws1_extend_msg.get("remaining_seconds") == 5400
        print(" -> [PASS] Time extension verified.")

        # 6. Bar Order Creation
        print("\n[Step 6] Placing Bar Order from PC #1 over WebSocket...")
        await ws1.send(json.dumps({
            "type": "order_snack",
            "description": "Red Bull 250ml x 1, Doritos Nacho Cheese x 1"
        }))
        order_ack = json.loads(await ws1.recv())
        assert order_ack.get("type") == "order_received", f"Order not acked: {order_ack}"
        print(f" -> Bar Order placed and acknowledged: status={order_ack.get('status')}")

        # 7. Session Transfer ("Move Player": PC #1 -> PC #2)
        print("\n[Step 7] Testing Session Transfer ('Move Player': PC #1 -> PC #2)...")
        transfer_res = http_post("/api/pc/pc-001/transfer/pc-002")
        assert transfer_res.get("ok") is True, f"Transfer failed: {transfer_res}"
        print(f" -> Transfer API Response: {transfer_res.get('detail')}")

        # PC #1 must receive LOCK
        ws1_lock_msg = json.loads(await ws1.recv())
        print(f" -> PC #1 received: action={ws1_lock_msg.get('action')}")
        assert ws1_lock_msg.get("action") == "LOCK", f"PC 1 did not lock: {ws1_lock_msg}"

        # PC #2 must receive UNLOCK with remaining seconds
        ws2_unlock_msg = json.loads(await ws2.recv())
        print(f" -> PC #2 received: action={ws2_unlock_msg.get('action')}, user={ws2_unlock_msg.get('username')}, rem={ws2_unlock_msg.get('remaining_seconds')}s, transferred_from={ws2_unlock_msg.get('transferred_from')}")
        assert ws2_unlock_msg.get("action") == "UNLOCK", f"PC 2 did not unlock: {ws2_unlock_msg}"
        assert ws2_unlock_msg.get("username") == "player1"
        assert ws2_unlock_msg.get("transferred_from") == "pc-001"
        print(" -> [PASS] Atomic session transfer from PC #1 to PC #2 verified.")

        # 8. Dynamic Anti-Replay QR Unlock
        print("\n[Step 8] Testing Dynamic Anti-Replay QR Code Unlock...")
        # Lock PC #2 first
        http_post("/api/pc/pc-002/lock")
        ws2_lock = json.loads(await ws2.recv())
        assert ws2_lock.get("action") == "LOCK"

        # PC #2 sends heartbeat in locked state to receive fresh rotating QR token
        await ws2.send(json.dumps({
            "type": "heartbeat",
            "pc_id": "pc-002",
            "status": "LOCKED",
            "remaining_seconds": 0
        }))
        hb2 = json.loads(await ws2.recv())
        active_qr_token = hb2.get("qr_token")
        assert active_qr_token, "No QR token returned in heartbeat"
        print(f" -> Kiosk PC #2 active rotating QR token: {active_qr_token}")

        # Mobile app scans and performs QR unlock
        qr_unlock_res = http_post("/api/pc/qr-unlock", {
            "pc_id": "pc-002",
            "qr_token": active_qr_token,
            "username": "player1",
            "duration_minutes": 60
        })
        assert qr_unlock_res.get("ok") is True, f"QR Unlock failed: {qr_unlock_res}"
        print(f" -> Mobile QR Unlock Response: {qr_unlock_res.get('detail')}")

        ws2_qr_unlock = json.loads(await ws2.recv())
        assert ws2_qr_unlock.get("action") == "UNLOCK"
        print(" -> PC #2 successfully unlocked via QR token!")

        # Verify Anti-Replay: replaying the same token must fail!
        print(" -> Testing anti-replay protection (replaying consumed token)...")
        try:
            http_post("/api/pc/qr-unlock", {
                "pc_id": "pc-002",
                "qr_token": active_qr_token,
                "username": "player1",
                "duration_minutes": 60
            })
            raise AssertionError("Anti-replay check failed: replayed token was accepted!")
        except urllib.error.HTTPError as err:
            assert err.code == 400, f"Expected 400 Bad Request, got {err.code}"
            print(f" -> [PASS] Anti-replay successfully rejected replayed token (HTTP 400: {err.reason})")

        # 9. Final Cleanup: Lock PC #2
        print("\n[Step 9] Terminating Session (LOCK)...")
        http_post("/api/pc/pc-002/lock")
        ws2_final_lock = json.loads(await ws2.recv())
        assert ws2_final_lock.get("action") == "LOCK"
        print(" -> PC #2 successfully locked back to Kiosk Shield.")

    # 10. Crash & Reboot Session Recovery Verification
    print("\n[Step 10] Testing Crash & Reboot Session Recovery...")
    # Start session on PC #1
    http_post("/api/pc/pc-001/unlock", {"username": "player1", "remaining_seconds": 3600})

    # Simulate PC reboot: new WebSocket connection connects for pc-001
    async with websockets.connect(ws1_url) as ws_reboot:
        await ws_reboot.send(json.dumps({"type": "auth", "token": AUTH_TOKEN}))
        auth_ack = json.loads(await ws_reboot.recv())
        assert auth_ack.get("type") == "auth_ok"

        # The server must immediately push the recovery UNLOCK payload!
        recovery_msg = json.loads(await ws_reboot.recv())
        print(f" -> Crash recovery received: action={recovery_msg.get('action')}, is_recovery={recovery_msg.get('is_recovery')}, rem={recovery_msg.get('remaining_seconds')}s")
        assert recovery_msg.get("action") == "UNLOCK", f"Expected recovery UNLOCK, got: {recovery_msg}"
        assert recovery_msg.get("is_recovery") is True
        assert recovery_msg.get("remaining_seconds") > 3500
        print(" -> [PASS] Rebooted PC automatically resumed player active session!")

    # Lock PC #1 after recovery test
    http_post("/api/pc/pc-001/lock")

    # 11. Regression Test: Locked PC Must NOT Falsely Auto-Unlock on Reconnect + Call Reception Alert Propagation
    print("\n[Step 11] Verifying LOCK prevents false recovery & Lock Screen Alert propagates to Admin...")
    async with websockets.connect(ws1_url) as ws_clean:
        await ws_clean.send(json.dumps({"type": "auth", "token": AUTH_TOKEN}))
        auth_ok = json.loads(await ws_clean.recv())
        assert auth_ok.get("type") == "auth_ok"
        first_msg = json.loads(await ws_clean.recv())
        assert first_msg.get("type") == "qr_token_update", f"Locked PC falsely recovered session: {first_msg}"
        print(" -> [PASS] Locked PC stayed locked on reconnect (issued fresh QR token).")

        # Trigger Call Reception alert while PC #1 is LOCKED and connected
        http_post("/api/pc/pc-001/call-admin", {"reason": "Cash Top-Up", "message": "E2E Lock Screen Help"})
        pcs_alert = http_get("/api/admin/pcs")
        pc1_alert = next(p for p in pcs_alert if p["pc_id"] == "pc-001")
        assert pc1_alert["status"] == "ALERT", f"Expected PC #1 ALERT, got {pc1_alert['status']}"
        assert pc1_alert["alert"] == "E2E Lock Screen Help"
        http_post("/api/pc/pc-001/clear-alert")
        pcs_cleared = http_get("/api/admin/pcs")
        pc1_cleared = next(p for p in pcs_cleared if p["pc_id"] == "pc-001")
        assert pc1_cleared["status"] == "FREE", f"Expected PC #1 FREE after dismiss, got {pc1_cleared['status']}"
        print(" -> [PASS] Lock screen call-admin alert propagated to Admin Map and dismissed cleanly.")

        # 12. Session Pause & Resume + Live Wallet Balance Push
        print("\n[Step 12] Testing Session Pause/Resume & Live Cashier Wallet Top-Up Push...")
        http_post("/api/pc/pc-001/unlock", {"username": "player1", "remaining_seconds": 3600})
        unlock_ev = json.loads(await ws_clean.recv())
        assert unlock_ev.get("action") == "UNLOCK"

        # Pause session
        http_post("/api/pc/pc-001/pause")
        pause_ev = json.loads(await ws_clean.recv())
        assert pause_ev.get("action") == "PAUSE"
        pcs_paused = http_get("/api/admin/pcs")
        assert next(p for p in pcs_paused if p["pc_id"] == "pc-001")["status"] == "PAUSED"

        # Resume session
        http_post("/api/pc/pc-001/resume")
        resume_ev = json.loads(await ws_clean.recv())
        assert resume_ev.get("action") == "RESUME"

        # Top up seated player1 -> must push BALANCE_UPDATE over WebSocket!
        users_list = http_get("/api/admin/users?q=player1")
        p1 = next(u for u in users_list if u["username"] == "player1")
        before_bal = p1["balance_kzt"]
        http_post(f"/api/admin/users/{p1['id']}/topup", {"amount_kzt": 500, "method": "KASPI", "note": "E2E live push"})
        bal_ev = json.loads(await ws_clean.recv())
        assert bal_ev.get("action") == "BALANCE_UPDATE", f"Expected BALANCE_UPDATE, got {bal_ev}"
        assert bal_ev.get("balance") == before_bal + 500
        # Restore test balance cleanly
        http_post(f"/api/admin/users/{p1['id']}/topup", {"amount_kzt": -500, "method": "CASH", "note": "E2E cleanup"})
        _ = json.loads(await ws_clean.recv())
        print(" -> [PASS] Pause/Resume & real-time Wallet Top-Up WS push verified.")

        # Lock PC #1 cleanly
        http_post("/api/pc/pc-001/lock")
        _ = json.loads(await ws_clean.recv())

        # 13. Station Hold Reservation & Cancel
        print("\n[Step 13] Testing Cashier Station Reservation Hold & Cancellation...")
        http_post("/api/pc/pc-001/reserve", {"username": "Vaqlur", "duration_minutes": 30})
        res_ev = json.loads(await ws_clean.recv())
        assert res_ev.get("action") == "RESERVATION_UPDATE"
        assert res_ev.get("is_reserved") is True
        http_request("DELETE", "/api/pc/pc-001/reserve")
        unres_ev = json.loads(await ws_clean.recv())
        assert unres_ev.get("action") == "RESERVATION_UPDATE"
        assert unres_ev.get("is_reserved") is False
        print(" -> [PASS] Live reservation hold & cancellation verified.")

    # 14. Tariff CRUD, Shift History & Live Analytics Verification
    print("\n[Step 14] Testing Tariff CRUD, Shifts Archive & Club Analytics...")
    created_t = http_post("/api/admin/tariffs", {
        "name": "E2E Temp Pack",
        "zone": "Standard",
        "duration_minutes": 120,
        "price_kzt": 1800,
    })
    assert created_t.get("id")
    updated_t = http_request("PUT", f"/api/admin/tariffs/{created_t['id']}", {"price_kzt": 1700})
    assert updated_t["price_kzt"] == 1700  # type: ignore[index]
    http_request("DELETE", f"/api/admin/tariffs/{created_t['id']}")

    shifts = http_get("/api/admin/shifts")
    assert isinstance(shifts, list) and len(shifts) >= 1
    analytics = http_get("/api/admin/analytics")
    assert analytics["occupancy"]["total_pcs"] >= 10  # type: ignore[index]
    assert "totals" in analytics
    print(f" -> Analytics OK: {analytics['occupancy']['total_pcs']} PCs, {analytics['totals']['total_users']} users, {len(shifts)} shift(s).")
    print(" -> [PASS] Tariff CRUD, shift history, and live club analytics verified.")

    print("\n" + "=" * 65)
    print(">>> ALL 14 E2E AUTOMATED VERIFICATION TESTS PASSED SUCCESSFULLY! <<<")
    print("=" * 65)

if __name__ == "__main__":
    asyncio.run(run_e2e())

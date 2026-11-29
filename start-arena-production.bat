@echo off
title PC Club Arena OS v2.0 - Production Server & Cashier Launcher
color 0a

echo ============================================================
echo        PC CLUB ARENA OS v2.0 - PRODUCTION LAUNCHER
echo ============================================================

:: 1. Detect Real LAN IPv4 Address
set LAN_IP=127.0.0.1
for /f "tokens=*" %%a in ('backend\.venv\Scripts\python.exe -c "import socket; s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.connect(('8.8.8.8', 80)); print(s.getsockname()[0]); s.close()"') do set LAN_IP=%%a

echo [OK] Host Server LAN IPv4: %LAN_IP%

:: 2. Sync LAN IP to Kiosk & Admin config files safely (read before write)
echo [*] Synchronizing LAN configuration across client configs...
backend\.venv\Scripts\python.exe -c "import json, os, sys; ip = sys.argv[1]; targets = [('desktop/config.json', {'serverIp': ip, 'serverPort': 8000, 'pcId': 'pc-001', 'pcNumber': 1, 'pcLabel': 'PC #1', 'authToken': 'dev-pc-token'}), ('desktop/release/config.json', {'serverIp': ip, 'serverPort': 8000, 'pcId': 'pc-002', 'pcNumber': 2, 'pcLabel': 'PC #2', 'authToken': 'dev-pc-token'}), ('admin-desktop/config.json', {'serverIp': ip, 'serverPort': 8000, 'clubName': 'CYBER ARENA CLUB', 'cashierName': 'Operator', 'authToken': 'dev-pc-token', 'pollIntervalMs': 2000})]; [(os.makedirs(os.path.dirname(p), exist_ok=True), data := (json.loads(open(p, encoding='utf-8').read()) if os.path.exists(p) and os.path.getsize(p) > 0 else dict(default)), data.update({'serverIp': ip}), open(p, 'w', encoding='utf-8').write(json.dumps(data, indent=2))) for p, default in targets if os.path.exists(os.path.dirname(p)) or p == 'admin-desktop/config.json']" %LAN_IP%

:: 3. Start FastAPI Production Backend on 0.0.0.0:8000 (without --reload)
netstat -ano | findstr :8000 | findstr LISTEN >nul
if errorlevel 1 (
    echo [*] Starting FastAPI Production Server on 0.0.0.0:8000...
    start "PC Club [Arena OS Backend]" cmd /k "cd /d "%~dp0backend" && .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000"
    timeout /t 3 /nobreak >nul
) else (
    echo [OK] FastAPI Backend already running on port 8000
)

echo.
echo ============================================================
echo   ARENA OS v2.0 SERVER LIVE ON LAN: http://%LAN_IP%:8000
echo ============================================================
echo.
echo   * Unified Deployment Hub:   http://%LAN_IP%:8000/download
echo   * Gaming Kiosk Binary:      http://%LAN_IP%:8000/download/kiosk
echo   * Admin Console Binary:     http://%LAN_IP%:8000/download/admin
echo   * Lobby 65" TV Spectator:   http://%LAN_IP%:8000/tv
echo   * Security Posture JSON:    http://%LAN_IP%:8000/api/system/security-status
echo   * Swagger OpenAPI Docs:     http://127.0.0.1:8000/docs
echo.

:: 4. Launch packaged Admin Cashier Console if available, else open Hub in browser
if exist "%~dp0admin-desktop\release\PCClub-Admin-Control.exe" (
    echo [*] Launching PCClub-Admin-Control.exe...
    start "" "%~dp0admin-desktop\release\PCClub-Admin-Control.exe"
) else (
    echo [*] Portable Admin .exe not found yet; opening Deployment Hub in default browser...
    start "" "http://127.0.0.1:8000/download"
)

echo.
echo Press any key to close this launcher window (Backend & Admin Console remain running).
pause >nul

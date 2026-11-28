# 🚀 PC Club (SENET-Style) LAN Deployment & Operator Guide

This guide walks you through deploying and operating the **PC Club Management System** across multiple computers in your club's Local Area Network (LAN).

---

## 🏛️ Architecture Overview

```
                      ┌──────────────────────────────────────────────┐
                      │            CLUB SERVER / CASHIER PC          │
                      │  IP: 192.168.1.100 (example)                 │
                      │  - FastAPI Backend (Port 8000)               │
                      │  - SQLite Database (`pcclub.db`)             │
                      │  - Real-Time WebSocket Telemetry Registry    │
                      │  - Cashier Management Map (`/admin`)         │
                      └──────────────────────┬───────────────────────┘
                                             │ Local Club Network (LAN / Wi-Fi)
             ┌───────────────────────────────┼───────────────────────────────┐
             │                               │                               │
  ┌──────────▼──────────┐         ┌──────────▼──────────┐         ┌──────────▼──────────┐
  │     GAMING PC #1    │         │     GAMING PC #2    │         │     GAMING PC #10   │
  │  IP: 192.168.1.101  │         │  IP: 192.168.1.102  │         │  IP: 192.168.1.110  │
  │  `pcId`: 1          │         │  `pcId`: 2          │         │  `pcId`: 10         │
  │  Kiosk Client (.exe)│         │  Kiosk Client (.exe)│         │  Kiosk Client (.exe)│
  └─────────────────────┘         └─────────────────────┘         └─────────────────────┘
```

---

## 🖥️ Step 1: Set Up & Start the Club Server

On the computer that acts as the **Server / Cashier PC**:

### 1. Find Your Server's LAN IP Address
Open PowerShell or Command Prompt on the Server PC:
```powershell
ipconfig
```
Look for **IPv4 Address** under your active Ethernet or Wi-Fi adapter (e.g., `192.168.1.100`).

### 2. Start the Backend Server
Run the automated batch file:
```bat
start-backend.bat
```
Or manually run:
```powershell
cd backend
$env:PYTHONPATH = "backend"
.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --app-dir backend --reload
```
> [!NOTE]
> Binding to `--host 0.0.0.0` allows remote client PCs on the club LAN to connect over port 8000.
> Ensure Windows Firewall allows incoming connections on port 8000:
> `New-NetFirewallRule -DisplayName "PC Club Server Port 8000" -Direction Inbound -LocalPort 8000 -Protocol TCP -Action Allow`

---

## 🎮 Step 2: Deploy Client Software on Gaming PCs

### Option A: One-Click LAN Download Portal (Recommended)
1. On any gaming PC connected to the club LAN/Wi-Fi, open a browser and visit:
   ```
   http://<SERVER_LAN_IP>:8000/download
   ```
   (Or direct binary download: `http://<SERVER_LAN_IP>:8000/download/kiosk`)
2. Run **`PCClub-Gaming-Client.exe`**.
3. Press **`Ctrl + Shift + S`** (or click **`SETUP`**) -> click **`📡 Auto-Detect Server LAN IP`** or enter `<SERVER_LAN_IP>`, pick the station number (`#1`–`#50`), and click **Save & Connect**.

### Option B: Standalone Unpacked / Portable Release
1. On the build machine, packaged executables are generated in:
   - `desktop/release/PCClub-Gaming-Client.exe`
   - `admin-desktop/release/PCClub-Admin-Control.exe`
2. Place `config.json` next to the executable if pre-configuring stations:

```json
{
  "serverIp": "192.168.1.100",
  "serverPort": 8000,
  "pcNumber": 1,
  "pcId": "pc-001",
  "pcLabel": "PC #1",
  "authToken": "dev-pc-token"
}
```
*Change `pcNumber` / `pcId` / `pcLabel` for each respective gaming station.*

### Option C: Unified Dev & LAN Launcher
Run **`start-all-dev.bat`** on the main server PC to auto-detect the active LAN IPv4 address, sync `config.json` safely, and start the FastAPI Backend (`:8000`), Admin Cashier Console (`:5174`), and Gaming Kiosk (`:5173`). If Windows Firewall blocks LAN traffic, run **`open-lan-firewall.bat`** as Administrator.

---

## 🌐 In-App Browser & Platform Restrictions

The client includes an **In-App Browser** (`IN-APP BROWSER (RUNS INSIDE)`) supporting:
- **YouTube** (`https://www.youtube.com`)
- **Twitch** (`https://www.twitch.tv`)
- **Discord** (`https://discord.com/app`)
- **Telegram Web A** (`https://web.telegram.org/a/`) — Modern responsive client
- **Telegram Web K** (`https://web.telegram.org/k/`) — Classic fast client
- **Speedtest** (`https://fast.com`)

### ⚠️ Why Did Telegram Web Show a Blank Screen Earlier?
1. **User-Agent Blocking**: By default, Electron sends `Electron/x.x.x` in the `User-Agent`. Major platforms like **Telegram Web** and **Discord** detect this string and immediately refuse to render, resulting in a blank screen.
   - *Fix applied*: The app now automatically masks the User-Agent as a clean standard Chrome browser (`Mozilla/5.0 ... Chrome/128.0.0.0 Safari/537.36`).
2. **Persistent Login Session**: The in-app browser runs in an isolated, persistent partition (`persist:senet_browser`), keeping players' Telegram and Discord logins active during their session without polluting the system.
3. **Browser Mode Fallback**: If you open the web UI inside a normal browser (like Chrome at `http://localhost:5173`) instead of the Electron desktop app, Chrome's built-in iframe policy will block Telegram (`X-Frame-Options: SAMEORIGIN`). When run in a web browser, the app now shows an informative notice and a 1-click **Open in New Tab** button.
4. **Native Browser**: Players or staff can also click **`OPEN IN CHROME`** at any time to launch the native system Google Chrome or Microsoft Edge browser.

---

## 👩‍💼 Step 3: Dedicated Cashier / Admin Desktop App (`admin-desktop`)

We provide a dedicated **Admin Management Desktop App** (`admin-desktop`) designed for the cashier desk, owner's laptop, or administrative workstation:

### 1. Launching on the Cash Desk PC
- Standalone Portable Executable:
  ```
  admin-desktop\release\PCClub-Admin-Control.exe
  ```
- Or web preview on LAN: `http://<SERVER_LAN_IP>:5174`
- Configure `config.json` next to the executable (or click **`⚙️ Server`** inside the app and press **`📡 AUTO-DETECT`**):
  ```json
  {
    "serverIp": "192.168.1.100",
    "serverPort": 8000,
    "clubName": "CYBER ARENA CLUB",
    "cashierName": "Operator"
  }
  ```

### 2. Cashier Command Center Features
- **Grid View & Interactive Arena Floor Map:** Real-time natural-sorted stations (`PC #1..PC #12`) across Standard Hall & VIP Bootcamp Pod — Ready (Green), Busy (Red with live progress bar), Paused (Ice Blue), Reserved (Orange), Alert (Pulsing Yellow), Offline (Gray).
- **4-Tab PC Command Center (`PcControlModal`):**
  1. **Session:** Unlock with player wallet autocomplete + payment mode (`CASH`, `KASPI`, `CARD`, `WALLET`), Pause/Resume frozen timer, Extend (`+30m`/`+1h`/`+2h`), Atomic Transfer Player to another PC, Quick Hold Reservation (`15m`/`30m`/`60m`), and Emergency Force Lock.
  2. **Live 2-Way Chat:** Real-time chat stream with the seated gamer + quick cashier reply chips.
  3. **Remote Task Manager & Apps:** Live process list with PID/RAM and 1-click **`KILL`**, Remote Game/App Launcher, and Windows Power Plan switcher (`High Performance` / `Balanced` / `Power Saver`).
  4. **Hardware, BIOS & Power:** CPU/RAM/GPU telemetry, UEFI Secure Boot / TPM 2.0 / Vanguard & FaceIt anti-cheat status, Remote Technician Maintenance Mode toggle, Wake-on-LAN, Reboot, and Shutdown.
- **Players CRM & Cash Desk Top-Up (`👥 Players`):** Search all members, quick-register walk-in gamers, 1-click Kaspi/Cash/Card wallet top-ups (pushed live to seated PCs via WebSocket), block/unblock accounts, and audit per-player transaction ledgers.
- **Tariff & Package Manager (`🏷️ Tariffs`):** Create, edit, and deactivate Standard/VIP hourly rates and time packages synced live to Lock Screens.
- **Club Analytics & Z-Report Archive (`📊 Analytics` & `🧾 Shift`):** Live shift revenue pill, revenue breakdown (Sessions vs Snack Bar vs Deposits), zone utilization bars, top snack bar items, recent transaction ledger, and fiscal Z-Report shift closures.
- **Snack Bar Dispatch & Broadcasts:** Pending order badge, 1-click `DELIVERED` status updates pushed straight to players' screens, and club-wide broadcast popups.

---

## 🚨 Emergency Exit, Admin Unlock & Keyboard Shortcuts

- **1-Click On-Screen Unlock:** Click **`ADMIN UNLOCK`** in the Lock Screen top bar (or click **`ADMIN: Ctrl+Shift+A`** in the bottom telemetry dock) -> use the on-screen keypad or **`⚡ 1-CLICK ADMIN UNLOCK (PIN: admin123)`**.
- **Keyboard Shortcuts (English & Russian layouts supported):**
  - **`Ctrl + Shift + A`** or **`Ctrl + Shift + Q`**: Open Admin Maintenance PIN Modal (`admin123` / `9999` / `фвьшт123`).
  - **`Ctrl + Shift + S`**: Open Kiosk Station & LAN Connection Setup Modal.
- **Emergency Desktop Recovery Script:** Run **[unlock-pc.bat](unlock-pc.bat)** from outside the app to terminate `keyBlocker.exe`, restore `explorer.exe`, and clear all kiosk registry locks.
- While locked, `Win`, `Alt+Tab`, `Alt+F4`, and `Ctrl+Esc` are intercepted by `keyBlocker.exe` (which includes a parent-PID watchdog that auto-terminates whenever the Kiosk closes).

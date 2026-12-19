# Features Guide

ADB Control Studio organizes all functionality into **8 sidebar views** plus a **global Quick Command modal (`Ctrl+K`)** and **device selector** supporting multiple USB, Wi-Fi IP, Wi-Fi mDNS TLS, and emulator transports simultaneously.

---

## 1. Overview (`dashboard.js`)

- Real-time gauges for **Internal Storage (`/data`)**, **Battery** (level, status, temperature, voltage, power source, health), **Memory / RAM**, and **Android OS** (release, SDK, CPU ABI, security patch).
- Full **Device Identity & Hardware** panel (market name, model, manufacturer, codename, SoC, build ID, serial, display resolution/DPI).
- **Connection & Runtime** panel (ADB transport, IP addresses, timezone, locale, uptime).
- One-click **Quick Actions**: Power/Wake, Home, Back, Recents, Volume Up/Down, Screenshot preview/download, Trim App Caches, Enable Wi-Fi, and Reboot modal (Normal, Recovery, Bootloader, Shutdown).

## 2. Storage Explorer (`storage.js`)

- **Top KPI cards:** Data Partition Total (+ nominal chip size), Used Space, Available Space (+ FBE status), and Total App Cache (+ write speed / latency).
- **Breakdown & Partitions tab:**
  - Interactive SVG **donut chart** parsed from `dumpsys diskstats` covering Videos, App Data, Apps (APKs), App Cache, Photos, Audio, Downloads, Other Files, and Free Space.
  - **All Mounted Partitions** table (`df -k`) with **Main / System / All** filters (including `/data`, `/storage/emulated`, `/system_ext`, `/product`, `/vendor`, `/apex`, and external SD cards). Click any mountpoint to open it directly in File Manager.
  - Quick-jump buttons for common folders (`/sdcard`, `DCIM`, `Download`, `Movies`, `Pictures`, `Documents`, `Music`, `WhatsApp`, `Android/media`, `/data/local/tmp`).
- **Top Apps tab:** Per-package storage leaderboard parsed from `dumpsys diskstats` parallel arrays (`Package Names`, `App Sizes`, `App Data Sizes`, `Cache Sizes`), searchable and sortable by Total / APK / Data / Cache with **Info**, **Inspect (`dumpsys package`)**, and **Clear Data** actions.
- **Folder Analyzer tab:** Interactive `du -sk` directory drill-down showing item sizes, share bars, and quick jump to File Manager or direct download.
- **Largest Files tab:** Scans any directory for files above a configurable threshold (`5`, `25`, `50`, `100`, `250 MB`), sorted largest-first with one-click **Pull** or **Delete**.

## 3. File Manager (`files.js`)

- Quick root buttons (`/sdcard`, `Download`, `DCIM`, `Pictures`, `Movies`, `Documents`, `/data/local/tmp`, `/storage`, `/`).
- Clickable breadcrumb bar, path jump input, filter box, sort selector (Name / Size / Modified), and hidden-file toggle.
- **Drag-and-drop Upload (`adb push`)** directly into the active directory.
- **Pull / Download (`adb pull`)** streaming any file directly to the browser.
- **Preview modal** for images (PNG/JPG/GIF/WEBP/SVG/BMP) and text/code/log files.
- Create folder (`mkdir -p`), rename/move (`mv`), inspect properties (`stat` + `du -sh`), apply octal `chmod`, copy path, and delete (`rm -rf` with confirmation and root-path protection).

## 4. App Manager (`apps.js`)

- Filter tabs: **User Apps**, **System**, **Disabled**, and **All**.
- Drag-and-drop or file-picker **APK install** (`adb install -r`).
- Per-package controls: **Launch**, **Force Stop**, **Enable / Disable**, **Open App Info**, **Permissions** (`pm grant` / `pm revoke` with common presets or custom permission), **Dump (`dumpsys package`)**, **Export APK**, **Clear Data & Cache (`pm clear`)**, and **Uninstall** (full or `-k --user 0` keep data).

## 5. Screen & Input (`screen.js`)

- On-demand and auto-refreshing **live PNG screenshot** (`adb exec-out screencap -p`).
- **Interactive touch input:** Click anywhere on the screenshot to `input tap x y`, or drag to `input swipe x1 y1 x2 y2` (automatically scaled to native device resolution).
- **Configurable Auto-refresh interval:**
  - User-editable seconds input (`min="0"`, `step="any"`, default `1.5`, **no arbitrary minimum/maximum clamp**).
  - Saved in `localStorage` (`adb_studio_refresh_sec`).
  - Uses a **post-load `setTimeout` chain** triggered after `img.onload` / `img.onerror` — entering `0` captures back-to-back as fast as ADB returns frames without piling up overlapping requests.
  - Editing the value while enabled immediately restarts the countdown.
- **Screen Recording:** Start and stop `screenrecord` (`SIGINT` cleanly flushes MP4 metadata) and download the resulting `.mp4`.
- **Text input** (`input text` with space-to-`%s` encoding), **20 hardware/navigation keyevents**, and **D-pad**.
- **Display overrides:** `wm size` (set/reset), `wm density` (set/reset), manual/auto brightness, screen rotation (`0°`/`90°`/`180°`/`270°` + auto-rotate), and `svc power stayon` toggle.

## 6. ADB Console (`terminal.js`) & Quick Command (`Ctrl+K`)

- Interactive command runner supporting **Auto-detect**, **adb shell**, and **direct adb** modes (automatically adds `-s <serial>` when appropriate).
- Persistent command history (`↑`/`↓`), custom saved commands (`localStorage`), copy output, and export `.txt`.
- Curated **Command Library** organized into Storage & Files, Device & System, Packages & Apps, Network & ADB, and Display & Activity. Double-click any preset to run immediately.

## 7. Live Logcat (`logs.js`)

- Real-time streaming via **Server-Sent Events (`EventSource`)** from `adb logcat -v time -T 120`.
- Filter by buffer (`main`, `system`, `crash`, `events`, `radio`, `all`), minimum level (`V`/`D`/`I`/`W`/`E`/`F`), and optional tag.
- Live text search, color-coded severity rows, pause/resume, auto-scroll toggle, clear view, clear device buffer (`logcat -c`), and export `.txt`.

## 8. System & Tools (`system.js`)

- **Wireless ADB & Server:** `adb pair <ip:port> <code>`, `adb connect <ip:port>`, `adb disconnect`, `adb tcpip 5555`, restart/kill ADB server.
- **Radio & Connectivity Toggles:** Wi-Fi, Mobile Data, Bluetooth, and Airplane Mode (`svc` / `cmd connectivity`).
- **Port Forwarding & Reverse Tunnels:** List, add, and remove `adb forward` and `adb reverse` rules.
- **Network Interfaces & Wi-Fi Info:** Full `ip addr show` and Wi-Fi status summary.
- **Animation Speed Scales:** One-click `0x`, `0.5x`, `1x`, `1.5x`, `2x` across window, transition, and animator scales.
- **Settings Editor:** Browse, search, put, and edit `global`, `secure`, and `system` settings.
- **System Properties (`getprop`):** Searchable key-value explorer.
- **Activity Manager (`am`):** Open URLs/deep links, launch component activities, and send broadcast intents.
- **Battery Simulator:** Set mock battery percentage, simulate unplug or AC charge, and reset to hardware state.
- **Dumpsys Inspector & Bugreport:** Run `dumpsys` for 16+ preset or custom services, download full `bugreport` ZIP.
- **Power Menu:** Reboot Normal, Recovery, Bootloader, Fastboot, and Shutdown (`reboot -p`).

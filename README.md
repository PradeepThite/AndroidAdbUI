# ADB Control Studio

A zero-dependency local web application for inspecting Android storage and running full ADB commands against connected USB or Wireless ADB devices.

## Quick Start

Double-click **`start.bat`**, or run from terminal:

```bash
cd "C:\Users\pradi\.gemini\antigravity\scratch\adb-studio"
node server.js
```

Then open **http://127.0.0.1:4173** in your browser.

> Requires Node.js 18+ and `adb` (Android Platform Tools). It automatically detects `adb` from `PATH` or `C:\platform-tools-latest-windows\platform-tools\adb.exe` (or set `ADB_PATH`).

## Features

- **Overview**: Device identity, battery, RAM, storage gauges, connection metadata, and quick one-click actions (Wake/Power, Home, Back, Recents, Volume, Screenshot, Trim Caches, Wi-Fi, Reboot).
- **Storage Explorer**:
  - Visual donut chart breakdown from `dumpsys diskstats` (Apps, App Data, App Cache, Videos, Photos, Audio, Downloads, Other, Free).
  - **All Mounted Partitions** table (`df -k`) with Main / System / All filter — click any mountpoint to open in File Manager.
  - **Top Storage-Using Apps** leaderboard with exact APK / Data / Cache / Total sizes and quick Info / Inspect / Clear actions.
  - **Folder Size Analyzer** (`du -sk`) — drill down into `/sdcard` or any folder.
  - **Largest Files Finder** — find, pull, or delete large files (>5 MB / 25 MB / 50 MB / 100 MB / 250 MB).
- **File Manager**: Browse any directory, breadcrumbs, push/upload (drag & drop), pull/download, preview text/images, create folders, rename/move, chmod, inspect (`stat`/`du`), and delete.
- **App Manager**: Filter User / System / Disabled / All apps, drag & drop APK sideloading (`adb install -r`), launch, force stop, disable/enable, clear data, uninstall (with keep-data option), export APK, `dumpsys package`, and grant/revoke runtime permissions.
- **Screen & Input**: Live screenshots with **click-to-tap** and **drag-to-swipe**, auto-refresh, screen recording (start/stop/download MP4), text input, hardware/navigation keyevents, D-pad, resolution (`wm size`), DPI (`wm density`), brightness, rotation, and stay-awake controls.
- **ADB Console (`Ctrl+K`)**: Run any `adb` or `adb shell` command with history (`↑`/`↓`), categorized command cheatsheet, custom saved commands (`localStorage`), copy, and log export.
- **Live Logcat**: Real-time SSE streaming logcat filtered by buffer (`main`/`system`/`crash`/`events`/`radio`/`all`), level (`V`–`F`), tag, and text search, with pause, export, and device clear.
- **System & Tools**: Wireless ADB pair/connect/disconnect/tcpip, ADB server restart/kill, `forward`/`reverse` port tunnels, Wi-Fi/Data/Bluetooth/Airplane toggles, `getprop` search, `settings` editor + animation speed scales, Activity Manager (`am` URL/component/broadcast), battery simulator, `dumpsys` inspector, bugreport ZIP download, and full reboot/shutdown menu.

## Documentation

Full documentation is available in the [`doc/`](doc/README.md) folder:
- [Architecture & Setup](doc/architecture.md)
- [Features Guide](doc/features.md)
- [REST & SSE API Reference](doc/api-reference.md)
- [ADB Commands & Android Notes](doc/adb-notes.md)
- [Live Verification Summary](doc/verification.md)

## Security

- Binds strictly to `127.0.0.1` (localhost only).
- Rejects non-local `Host` / `Origin` requests.
- Quotes Android shell arguments safely and blocks deletion of root system paths.

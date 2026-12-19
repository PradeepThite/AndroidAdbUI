# Architecture & Setup

## Overview

ADB Control Studio is a **zero-dependency** Node.js local server paired with a modular vanilla ES-module single-page application (SPA). It communicates directly with the local `adb` binary (Android Platform Tools) using `child_process.execFile` and `child_process.spawn`.

```text
┌────────────────────────────┐      HTTP / SSE (127.0.0.1:4173)      ┌──────────────────────────┐
│  Browser SPA (Dark Theme)  │ ◄──────────────────────────────────► │  Node.js server.js       │
│  public/index.html         │                                      │  lib/adb.js              │
│  public/js/views/*.js      │                                      │  lib/parsers.js          │
└────────────────────────────┘                                      └────────────┬─────────────┘
                                                                                 │ execFile / spawn (-s <serial>)
                                                                                 ▼
                                                                    ┌──────────────────────────┐
                                                                    │  adb (Platform Tools)    │
                                                                    └────────────┬─────────────┘
                                                                                 │ USB / Wireless TLS / TCP-IP
                                                                                 ▼
                                                                    ┌──────────────────────────┐
                                                                    │  Android Device          │
                                                                    └──────────────────────────┘
```

## Tech Stack

- **Backend:** Node.js 18+ (built-in `http`, `fs`, `path`, `os`, `crypto`, `child_process`, `url`). Tested on Node.js v22.12.0.
- **Frontend:** Vanilla HTML5, CSS3 custom properties (dark developer-studio theme), ES modules, inline SVG icons (`public/js/icons.js`).
- **Transport:** JSON REST API, raw binary streaming (PNG screenshots, file push/pull, APK upload/export, bugreport ZIP), and Server-Sent Events (SSE) for live `logcat`.
- **External npm dependencies:** None.

## Project Structure

```text
adb-studio/
├── server.js                 # Localhost HTTP/SSE/REST server (127.0.0.1:4173)
├── package.json              # Metadata & `npm start` script
├── start.bat                 # Double-click Windows launcher
├── README.md                 # Quick-start README
├── .gitignore                # Git ignore rules
├── lib/
│   ├── adb.js                # Safe ADB wrapper, path detection, POSIX quoting, tokenizer
│   └── parsers.js            # Parsers for devices, df, diskstats, ls, du, battery, meminfo, getprop, pm, settings
├── public/
│   ├── index.html            # SPA layout shell
│   ├── styles.css            # Dark-mode responsive stylesheet
│   └── js/
│       ├── app.js            # Router, device selector, modals, Ctrl+K quick command
│       ├── api.js            # Fetch helpers, byte formatter, toast/modal utilities
│       ├── icons.js          # Crisp inline SVG icon set
│       └── views/
│           ├── dashboard.js  # Overview telemetry & quick actions
│           ├── storage.js    # Storage Explorer (donut, partitions, top apps, analyzer, large files)
│           ├── files.js      # File Manager (push/pull/preview/edit/chmod/delete)
│           ├── apps.js       # App Manager (APK install, permissions, dumpsys, lifecycle)
│           ├── screen.js     # Screen & Input (capture, tap/swipe, record, keyevents, wm)
│           ├── terminal.js   # ADB Console & categorized Command Library
│           ├── logs.js       # Live Logcat SSE stream viewer
│           └── system.js     # Wireless ADB, network, forwards, settings, props, dumpsys, power
└── doc/                      # Full documentation
```

## Setup & Running

### Requirements

- **Node.js 18+**
- **Android Platform Tools (`adb`)** — auto-detected from `PATH`, `ADB_PATH`, `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe`, or `C:\platform-tools-latest-windows\platform-tools\adb.exe`.

### Start the App

**Windows (double-click):** Run `start.bat` (opens `http://127.0.0.1:4173` and starts `node server.js`).

**Command line:**

```bash
node server.js
```

To use a custom port or `adb` binary path:

```bash
PORT=5050 ADB_PATH=/path/to/adb node server.js
```

## Security Model

- **Localhost only:** Binds strictly to `127.0.0.1` so devices on your LAN cannot invoke ADB commands.
- **Host/Origin guard:** Rejects requests with non-local `Host` or `Origin` headers (basic CSRF protection).
- **No host shell interpolation:** Runs `adb` via `execFile`/`spawn` argument arrays rather than `cmd.exe` or `/bin/sh`.
- **Android POSIX quoting:** All remote file paths, package names, and setting values are wrapped with `shQuote()` (single-quote escaping).
- **Root deletion guard:** `/api/files/delete` refuses to delete protected root paths (`/`, `/sdcard`, `/storage`, `/storage/emulated`, `/storage/emulated/0`, `/data`, `/system`, `/vendor`).
- **Temp cleanup:** Temporary files used for `adb pull`/`push`, APK installs, and bugreports are stored in the OS temp folder (`adb-studio-tmp`) and deleted immediately after streaming completes.

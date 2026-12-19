# ADB Commands & Real-World Android Notes

This document captures key implementation details and real-world discoveries made while testing against **Android 17 (SDK 37)** with `toybox` and **ADB 1.0.41 (37.0.1)**.

## 1. Symlinked `/sdcard` Directory Listing

On Android, `/sdcard` is typically a symlink pointing to `/storage/self/primary`. Running:

```bash
ls -la '/sdcard'
```

returns only the single symlink entry (`/sdcard -> /storage/self/primary`) instead of the directory contents.

**Solution used in `server.js`:** Append a trailing slash to the directory path before running `ls -la` or `find`:

```bash
ls -la '/sdcard/'
```

This resolves the top-level symlink without passing `-L` (so inner cyclic symlinks cannot cause infinite recursion during `find`).

## 2. Large Files Finder (`toybox find` + `stat`)

On Android `toybox`, formatting `stat -c '%s\t%n'` can emit a literal escape sequence instead of a tab depending on shell escaping, and byte-exact `-size +<bytes>c` works reliably across `toybox` versions:

```bash
find '/sdcard/DCIM/' -type f -size +52428800c -exec stat -c '%s %n' {} + 2>/dev/null | sort -rn | head -n 100
```

`parsers.parseLargeFiles()` matches `/^(\d+)\s+(.+)$/`, which cleanly preserves filenames containing spaces.

## 3. `dumpsys diskstats` Storage Breakdown

Modern Android builds expose both high-level category totals and **parallel JSON arrays** for per-package storage:

- Category totals: `App Size`, `App Data Size`, `App Cache Size`, `Photos Size`, `Videos Size`, `Audio Size`, `Downloads Size`, `System Size`, `Other Size`.
- Note: `System Size` in `diskstats` reflects the **nominal storage chip capacity** (e.g., `256000000000` bytes = 256 GB), not just OS files. For actual usable capacity, read the `/data` partition from `df -k`.
- Per-package arrays: `Package Names`, `App Sizes`, `App Data Sizes`, `Cache Sizes`. These are zipped by index and sorted descending by `appBytes + dataBytes`.

## 4. Multiple Wireless ADB Transports

With Android 11+ Wireless Debugging, a single physical phone can appear **twice** in `adb devices -l`:
1. Direct IP:port transport (e.g., `<lan-ip>:<port>`)
2. mDNS TLS transport (`adb-<serial>-<id>._adb-tls-connect._tcp`)

ADB Control Studio always scopes device calls with `-s <serial>` and labels transports clearly (`USB`, `Wi-Fi IP`, `Wi-Fi mDNS`, `Emulator`) in the top device switcher.

## 5. Screen Auto-Refresh Timing & `screencap -p`

- The Screen & Input view originally used a fixed `1.5s` `setInterval`, then briefly had a `0.2s` minimum clamp.
- The clamp was **removed** so users can enter any non-negative interval (including `0`, `0.05`, `0.1`, etc.).
- Switching from `setInterval` to a **post-load `setTimeout` chain** (triggered by `img.onload` and `img.onerror`) guarantees:
  - Setting **`0`** continuously fetches the next frame immediately after the previous frame completes.
  - Slow Wireless ADB transfers never pile up overlapping `screencap -p` requests.
- **Practical ceiling:** Each `adb exec-out screencap -p` call transfers a full uncompressed/PNG framebuffer (often 0.5–1.5 MB at `1220×2712`), so real-world refresh speed over Wi-Fi is typically ~0.3–1.2 seconds per frame. For 30–60 fps video mirroring, consider a dedicated H.264 streaming tool like `scrcpy`.

## 6. Windows PowerShell & ADB Notes

- On Windows, Node.js uses `spawn`/`execFile` with `windowsHide: true` so no console windows flash on each ADB call.
- `server.js` automatically falls back to `C:\platform-tools-latest-windows\platform-tools\adb.exe` and `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe` if `adb` is not on `PATH`.

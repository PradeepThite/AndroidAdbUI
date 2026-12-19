# REST & SSE API Reference

All endpoints are served locally at `http://127.0.0.1:4173`. Most device endpoints accept `serial` as a query parameter (GET) or JSON body field (POST).

## Health, Devices & Wireless ADB

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Returns ADB binary path, version, and availability status. |
| `GET` | `/api/devices` | Parses `adb devices -l` with transport type (`usb`, `wifi-ip`, `wifi-mdns`, `emulator`). |
| `POST` | `/api/adb/server` | Start, kill, or restart the ADB server (`{ action: "start" \| "kill" \| "restart" }`). |
| `POST` | `/api/adb/pair` | Wireless pairing (`{ address, code }`). |
| `POST` | `/api/adb/connect` | Connect wireless device (`{ address }`). |
| `POST` | `/api/adb/disconnect` | Disconnect wireless device (`{ address? }`). |
| `POST` | `/api/adb/tcpip` | Switch device to TCP/IP mode (`{ serial, port: 5555 }`). |

## Overview & Storage

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/device/overview` | Combined props, battery, RAM, `/data` partition, `wm size`/`density`, IPs, and uptime. |
| `GET` | `/api/storage/summary` | Full `df -k` partitions list, `dumpsys diskstats` summary + per-package sizes, and `/storage` volumes. |
| `GET` | `/api/storage/analyze` | `du -sk` directory usage breakdown for `path` (default `/sdcard`), tagged with file/dir types. |
| `GET` | `/api/storage/large-files` | Finds files larger than `minMb` (default `20`) under `path`, up to `limit` (default `50`). |

## File Manager

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/files/list` | Lists directory entries via `ls -la` (appends trailing `/` to resolve symlinked roots like `/sdcard`). |
| `GET` | `/api/files/stat` | Returns `stat` and `du -sh` output for a path. |
| `GET` | `/api/files/preview` | Streams image preview or returns UTF-8 text preview (up to 512 KB text / 15 MB image). |
| `GET` | `/api/files/download` | Runs `adb pull` to a temp file and streams it as a download attachment. |
| `POST` | `/api/files/upload` | Streams raw request body to temp file and runs `adb push` into `dir` as `name`. |
| `POST` | `/api/files/mkdir` | Creates directory (`mkdir -p`). |
| `POST` | `/api/files/rename` | Moves/renames file or directory (`mv`). |
| `POST` | `/api/files/delete` | Deletes file or directory (`rm -rf`), rejecting protected root paths. |
| `POST` | `/api/files/chmod` | Applies 3–4 octal digit permissions (`chmod`). |

## App Manager

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/apps/list` | Lists all packages with `isSystem` and `isDisabled` flags plus counts. |
| `POST` | `/api/apps/install` | Streams uploaded `.apk` and runs `adb install -r` (optional `downgrade=1`, `grant=1`). |
| `POST` | `/api/apps/action` | Runs `launch`, `force-stop`, `clear`, `disable`, `enable`, `uninstall`, `uninstall-user0`, `app-info`, or `trim-caches`. |
| `GET` | `/api/apps/inspect` | Returns raw `dumpsys package <pkg>` output. |
| `POST` | `/api/apps/permission` | Grants or revokes a runtime permission (`pm grant` / `pm revoke`). |
| `GET` | `/api/apps/export` | Pulls `base.apk` and streams it as `<package>.apk`. |

## Screen & Input

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/screen/capture` | Returns raw PNG bytes from `adb exec-out screencap -p`. |
| `POST` | `/api/screen/input` | Sends `tap`, `swipe`, `keyevent`, or `text` via `adb shell input`. |
| `POST` | `/api/screen/record/start` | Starts `screenrecord` on device (`timeLimit` up to `180`s). |
| `POST` | `/api/screen/record/stop` | Sends `SIGINT` (`pkill -2 screenrecord`) to finalize MP4 and returns remote path. |
| `POST` | `/api/screen/display` | Controls `size`, `density`, `brightness`, `auto-brightness`, `timeout`, `stay-awake`, `rotation`, and `auto-rotate`. |

## Console, Logcat & System Tools

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/command` | Executes arbitrary `adb` or `adb shell` command (`mode: "auto" \| "shell" \| "adb"`). |
| `GET` | `/api/logcat/stream` | SSE stream of `adb logcat -v time -T 120 -b <buffer>` filtered by `level` and optional `tag`. |
| `POST` | `/api/logcat/clear` | Clears device logcat buffer (`adb logcat -c`). |
| `GET` | `/api/props` | Parsed `getprop` key-value map. |
| `GET` | `/api/settings` | Lists `settings list <ns>` (`global`, `secure`, or `system`). |
| `POST` | `/api/settings` | Executes `settings put` or `settings delete`. |
| `GET` | `/api/network` | Returns `ip addr show`, Wi-Fi status lines, and DNS properties. |
| `POST` | `/api/network/toggle` | Toggles `wifi`, `data`, `bluetooth`, or `airplane`. |
| `GET` | `/api/forwards` | Lists active `adb forward` and `adb reverse` rules. |
| `POST` | `/api/forwards` | Adds or removes (`remove`, `remove-all`) forward/reverse rules. |
| `POST` | `/api/battery/mock` | Simulates `level`, `unplug`, `charging`, or `reset`. |
| `POST` | `/api/am` | Runs `am start` (URL or component) or `am broadcast`. |
| `GET` | `/api/dumpsys` | Returns output of `dumpsys <service>`. |
| `GET` | `/api/bugreport` | Generates and streams `adb bugreport` ZIP archive. |
| `POST` | `/api/power` | Reboots (`normal`, `recovery`, `bootloader`, `fastboot`, `sideload`) or shuts down (`shutdown`). |

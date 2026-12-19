'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { URL } = require('url');
const adb = require('./lib/adb');
const parsers = require('./lib/parsers');

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 4173;
const PUBLIC_DIR = path.join(__dirname, 'public');
const TMP_DIR = path.join(os.tmpdir(), 'adb-studio-tmp');
fs.mkdirSync(TMP_DIR, { recursive: true });

// Track active screenrecord sessions per device serial
const activeRecordings = new Map();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.mp4': 'video/mp4',
  '.apk': 'application/vnd.android.package-archive',
};

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function sendError(res, status, message, extra = {}) {
  sendJson(res, status, { ok: false, error: String(message || 'Unexpected error'), ...extra });
}

function isLocalOrigin(req) {
  const host = req.headers.host || '';
  if (host && !/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host)) {
    return false;
  }
  const origin = req.headers.origin;
  if (origin) {
    try {
      const u = new URL(origin);
      if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return false;
    } catch {
      return false;
    }
  }
  return true;
}

function readJsonBody(req, limit = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function streamRequestToFile(req, destPath, limit = 2 * 1024 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const out = fs.createWriteStream(destPath);
    let failed = false;

    const fail = (err) => {
      if (failed) return;
      failed = true;
      out.destroy();
      fs.rm(destPath, { force: true }, () => {});
      reject(err);
    };

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        fail(new Error('Uploaded file exceeds 2 GB limit'));
        req.destroy();
      }
    });
    req.on('error', fail);
    out.on('error', fail);
    out.on('finish', () => {
      if (!failed) resolve(size);
    });
    req.pipe(out);
  });
}

function tempFile(ext = '') {
  return path.join(TMP_DIR, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
}

function requireSerial(url, body) {
  const serial = (body && body.serial) || url.searchParams.get('serial') || '';
  if (!serial) {
    const err = new Error('No device serial selected');
    err.status = 400;
    throw err;
  }
  return String(serial);
}

function sanitizeFilename(name) {
  return String(name || 'file').replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 180) || 'file';
}

function getPreviewMime(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp'].includes(ext)) {
    return MIME_TYPES[ext] || 'image/png';
  }
  if (['.txt', '.log', '.json', '.xml', '.csv', '.md', '.js', '.mjs', '.ts', '.py', '.sh', '.prop', '.conf', '.cfg', '.ini', '.yaml', '.yml', '.html', '.css', '.java', '.kt', '.gradle', '.sql', '.bat'].includes(ext)) {
    return 'text/plain; charset=utf-8';
  }
  return null;
}

function normalizeAndroidPath(p) {
  let clean = String(p || '/sdcard').replace(/\\/g, '/').trim();
  if (!clean.startsWith('/')) clean = '/' + clean;
  clean = path.posix.normalize(clean);
  if (!clean.startsWith('/')) clean = '/' + clean;
  return clean;
}

async function handleApi(req, res, url) {
  const pathname = url.pathname;
  const method = req.method.toUpperCase();

  try {
    // --- Health & Devices ---
    if (pathname === '/api/health' && method === 'GET') {
      const info = await adb.getAdbInfo();
      return sendJson(res, 200, { ok: true, adb: info, host: `${HOST}:${PORT}` });
    }

    if (pathname === '/api/devices' && method === 'GET') {
      const out = await adb.runAdb(['devices', '-l'], { timeout: 10000 });
      const devices = parsers.parseDevices(out.stdout);
      return sendJson(res, 200, { ok: true, devices, raw: out.stdout });
    }

    if (pathname === '/api/adb/server' && method === 'POST') {
      const body = await readJsonBody(req);
      const action = body.action || 'restart';
      if (action === 'kill') {
        const out = await adb.runAdb(['kill-server'], { timeout: 10000 });
        return sendJson(res, 200, { ok: true, output: out.stdout || 'ADB server stopped.' });
      }
      if (action === 'start') {
        const out = await adb.runAdb(['start-server'], { timeout: 15000 });
        return sendJson(res, 200, { ok: true, output: out.stdout || out.stderr || 'ADB server started.' });
      }
      await adb.runAdb(['kill-server'], { timeout: 10000 }).catch(() => {});
      const out = await adb.runAdb(['start-server'], { timeout: 15000 });
      return sendJson(res, 200, { ok: true, output: (out.stdout + '\n' + out.stderr).trim() || 'ADB server restarted.' });
    }

    if (pathname === '/api/adb/pair' && method === 'POST') {
      const body = await readJsonBody(req);
      if (!body.address || !body.code) return sendError(res, 400, 'Address (ip:port) and pairing code are required');
      const out = await adb.runAdb(['pair', String(body.address).trim(), String(body.code).trim()], { timeout: 20000 });
      return sendJson(res, 200, { ok: true, output: (out.stdout + '\n' + out.stderr).trim() });
    }

    if (pathname === '/api/adb/connect' && method === 'POST') {
      const body = await readJsonBody(req);
      if (!body.address) return sendError(res, 400, 'Address (ip:port) is required');
      const out = await adb.runAdb(['connect', String(body.address).trim()], { timeout: 15000 });
      return sendJson(res, 200, { ok: true, output: (out.stdout + '\n' + out.stderr).trim() });
    }

    if (pathname === '/api/adb/disconnect' && method === 'POST') {
      const body = await readJsonBody(req);
      const args = body.address ? ['disconnect', String(body.address).trim()] : ['disconnect'];
      const out = await adb.runAdb(args, { timeout: 10000 });
      return sendJson(res, 200, { ok: true, output: (out.stdout + '\n' + out.stderr).trim() });
    }

    if (pathname === '/api/adb/tcpip' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      const port = Number(body.port) || 5555;
      const out = await adb.runAdb(['tcpip', String(port)], { serial, timeout: 10000 });
      return sendJson(res, 200, { ok: true, output: (out.stdout + '\n' + out.stderr).trim() });
    }

    // --- Device Overview ---
    if (pathname === '/api/device/overview' && method === 'GET') {
      const serial = requireSerial(url);
      const [propsRes, batRes, memRes, dfRes, wmRes, ipRes, uptimeRes, screenStateRes] = await Promise.allSettled([
        adb.runShell(serial, 'getprop', { timeout: 10000 }),
        adb.runShell(serial, 'dumpsys battery', { timeout: 10000 }),
        adb.runShell(serial, 'cat /proc/meminfo', { timeout: 10000 }),
        adb.runShell(serial, 'df -k', { timeout: 10000 }),
        adb.runShell(serial, 'wm size; echo "---"; wm density', { timeout: 10000 }),
        adb.runShell(serial, "ip -4 addr show wlan0 2>/dev/null || ip -4 addr 2>/dev/null", { timeout: 10000 }),
        adb.runShell(serial, 'uptime', { timeout: 10000 }),
        adb.runShell(serial, 'dumpsys power | grep -E "mWakefulness=|Display Power:" | head -n 5', { timeout: 10000 }),
      ]);

      const props = propsRes.status === 'fulfilled' ? parsers.parseGetprop(propsRes.value.stdout) : {};
      const battery = batRes.status === 'fulfilled' ? parsers.parseBattery(batRes.value.stdout) : null;
      const memory = memRes.status === 'fulfilled' ? parsers.parseMeminfo(memRes.value.stdout) : null;
      const partitions = dfRes.status === 'fulfilled' ? parsers.parseDf(dfRes.value.stdout) : [];
      const dataPart =
        partitions.find((p) => p.mountpoint === '/data') ||
        partitions.find((p) => p.mountpoint === '/storage/emulated') ||
        null;

      let wmSize = '';
      let wmDensity = '';
      if (wmRes.status === 'fulfilled') {
        const parts = wmRes.value.stdout.split('---');
        wmSize = (parts[0] || '').trim().replace(/\r?\n/g, ' | ');
        wmDensity = (parts[1] || '').trim().replace(/\r?\n/g, ' | ');
      }

      const ips = [];
      if (ipRes.status === 'fulfilled') {
        const re = /inet\s+(\d{1,3}(?:\.\d{1,3}){3})\/\d+/g;
        let m;
        while ((m = re.exec(ipRes.value.stdout)) !== null) {
          if (m[1] !== '127.0.0.1') ips.push(m[1]);
        }
      }

      return sendJson(res, 200, {
        ok: true,
        info: {
          brand: props['ro.product.brand'] || '',
          manufacturer: props['ro.product.manufacturer'] || '',
          model: props['ro.product.model'] || '',
          marketName: props['ro.product.marketname'] || props['ro.vendor.product.display'] || '',
          device: props['ro.product.device'] || '',
          androidVersion: props['ro.build.version.release'] || '',
          sdk: props['ro.build.version.sdk'] || '',
          securityPatch: props['ro.build.version.security_patch'] || '',
          buildId: props['ro.build.display.id'] || props['ro.build.id'] || '',
          abi: props['ro.product.cpu.abi'] || '',
          hardware: props['ro.hardware'] || props['ro.soc.model'] || '',
          soc: props['ro.soc.model'] || '',
          timezone: props['persist.sys.timezone'] || '',
          locale: props['persist.sys.locale'] || props['ro.product.locale'] || '',
          serialNo: props['ro.serialno'] || serial,
          kernel: props['ro.kernel.version'] || '',
          uptime: uptimeRes.status === 'fulfilled' ? uptimeRes.value.stdout.trim() : '',
          displayState: screenStateRes.status === 'fulfilled' ? screenStateRes.value.stdout.trim() : '',
          wmSize,
          wmDensity,
          ips: [...new Set(ips)],
        },
        battery,
        memory,
        storage: dataPart,
        recording: activeRecordings.has(serial),
      });
    }

    // --- Storage Explorer ---
    if (pathname === '/api/storage/summary' && method === 'GET') {
      const serial = requireSerial(url);
      const [dfRes, diskRes, extRes] = await Promise.allSettled([
        adb.runShell(serial, 'df -k', { timeout: 15000 }),
        adb.runShell(serial, 'dumpsys diskstats', { timeout: 20000, maxBuffer: 32 * 1024 * 1024 }),
        adb.runShell(serial, 'ls -1 /storage 2>/dev/null', { timeout: 10000 }),
      ]);

      const partitions = dfRes.status === 'fulfilled' ? parsers.parseDf(dfRes.value.stdout) : [];
      const diskstats = diskRes.status === 'fulfilled' ? parsers.parseDiskstats(diskRes.value.stdout) : null;
      const storages =
        extRes.status === 'fulfilled'
          ? extRes.value.stdout
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean)
          : [];

      return sendJson(res, 200, {
        ok: true,
        partitions,
        diskstats,
        storages,
        dataPartition: partitions.find((p) => p.mountpoint === '/data') || null,
        emulatedPartition: partitions.find((p) => p.mountpoint === '/storage/emulated') || null,
        externalPartitions: partitions.filter((p) => p.isExternal),
      });
    }

    if (pathname === '/api/storage/analyze' && method === 'GET') {
      const serial = requireSerial(url);
      const targetPath = normalizeAndroidPath(url.searchParams.get('path') || '/sdcard');
      const q = adb.shQuote(targetPath);
      // Use du -sk on direct children (including hidden ones) while ignoring permission errors.
      const cmd = `cd ${q} 2>/dev/null && (du -sk * .[!.]* 2>/dev/null || du -sk * 2>/dev/null); true`;
      const out = await adb.runShell(serial, cmd, { timeout: 60000, maxBuffer: 16 * 1024 * 1024 });
      const items = [];
      const lines = out.stdout.split(/\r?\n/);
      const basePrefix = targetPath.endsWith('/') ? targetPath : targetPath + '/';

      for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;
        const m = line.match(/^(\d+)\s+(.+)$/);
        if (!m) continue;
        const kb = Number(m[1]) || 0;
        const name = m[2].trim();
        if (!name || name === '*' || name === '.[!.]*' || name === '.' || name === '..') continue;
        items.push({
          name,
          path: (basePrefix === '//' ? '/' : basePrefix) + name,
          kb,
          bytes: kb * 1024,
        });
      }
      items.sort((a, b) => b.bytes - a.bytes);

      // Tag directories vs files using a fast single ls pass
      let typeMap = new Map();
      try {
        const listPath = targetPath.endsWith('/') ? targetPath : targetPath + '/';
        const lsRes = await adb.runShell(serial, `ls -la ${adb.shQuote(listPath)} 2>/dev/null`, { timeout: 15000 });
        for (const entry of parsers.parseLs(lsRes.stdout, targetPath)) {
          typeMap.set(entry.name, entry.type);
        }
      } catch {
        // ignore
      }

      const enriched = items.map((item) => ({
        ...item,
        type: typeMap.get(item.name) || 'dir',
      }));

      const totalScannedBytes = enriched.reduce((acc, i) => acc + i.bytes, 0);
      return sendJson(res, 200, {
        ok: true,
        path: targetPath,
        totalScannedBytes,
        items: enriched,
      });
    }

    if (pathname === '/api/storage/large-files' && method === 'GET') {
      const serial = requireSerial(url);
      const targetPath = normalizeAndroidPath(url.searchParams.get('path') || '/sdcard');
      const scanPath = targetPath.endsWith('/') ? targetPath : targetPath + '/';
      const minMb = Math.max(1, Number(url.searchParams.get('minMb')) || 20);
      const limit = Math.min(200, Math.max(10, Number(url.searchParams.get('limit')) || 50));
      const q = adb.shQuote(scanPath);

      // Trailing slash resolves /sdcard symlink without looping on inner symlinks
      const minBytes = Math.round(minMb * 1024 * 1024);
      const cmd = `find ${q} -type f -size +${minBytes}c -exec stat -c '%s %n' {} + 2>/dev/null | sort -rn | head -n ${limit}`;
      const out = await adb.runShell(serial, cmd, { timeout: 60000, maxBuffer: 16 * 1024 * 1024 });
      const files = parsers.parseLargeFiles(out.stdout);
      return sendJson(res, 200, { ok: true, path: targetPath, minMb, files });
    }

    // --- File Manager ---
    if (pathname === '/api/files/list' && method === 'GET') {
      const serial = requireSerial(url);
      const targetPath = normalizeAndroidPath(url.searchParams.get('path') || '/sdcard');
      const listPath = targetPath.endsWith('/') ? targetPath : targetPath + '/';
      const q = adb.shQuote(listPath);
      const out = await adb.runShell(serial, `ls -la ${q} 2>&1`, { timeout: 15000, maxBuffer: 16 * 1024 * 1024 });
      if (out.stdout.includes('No such file or directory')) {
        return sendError(res, 404, `Path not found: ${targetPath}`);
      }
      const entries = parsers.parseLs(out.stdout, targetPath);
      return sendJson(res, 200, {
        ok: true,
        path: targetPath,
        entries,
        permissionDenied: out.stdout.includes('Permission denied') && entries.length === 0,
        rawError: entries.length === 0 && out.stdout.includes('Permission denied') ? out.stdout.trim() : null,
      });
    }

    if (pathname === '/api/files/stat' && method === 'GET') {
      const serial = requireSerial(url);
      const targetPath = normalizeAndroidPath(url.searchParams.get('path') || '/sdcard');
      const q = adb.shQuote(targetPath);
      const out = await adb.runShell(serial, `stat ${q} 2>&1; echo "---DU---"; du -sh ${q} 2>/dev/null`, { timeout: 15000 });
      return sendJson(res, 200, { ok: true, path: targetPath, output: out.stdout.trim() });
    }

    if (pathname === '/api/files/preview' && method === 'GET') {
      const serial = requireSerial(url);
      const targetPath = normalizeAndroidPath(url.searchParams.get('path'));
      const mime = getPreviewMime(targetPath);
      if (!mime) return sendError(res, 415, 'Preview not supported for this file type. Use Download instead.');

      const tmp = tempFile(path.extname(targetPath));
      try {
        await adb.runAdb(['pull', targetPath, tmp], { serial, timeout: 30000 });
        const stat = fs.statSync(tmp);
        if (stat.size > 15 * 1024 * 1024) {
          return sendError(res, 413, 'File too large to preview (>15 MB). Use Download instead.');
        }
        if (mime.startsWith('image/')) {
          res.writeHead(200, { 'Content-Type': mime, 'Content-Length': stat.size, 'Cache-Control': 'no-store' });
          const rs = fs.createReadStream(tmp);
          rs.on('close', () => fs.rm(tmp, { force: true }, () => {}));
          rs.pipe(res);
          return;
        }
        const buf = fs.readFileSync(tmp);
        const truncated = buf.length > 512 * 1024;
        const text = buf.subarray(0, 512 * 1024).toString('utf8');
        fs.rm(tmp, { force: true }, () => {});
        return sendJson(res, 200, { ok: true, path: targetPath, size: stat.size, truncated, text });
      } catch (err) {
        fs.rm(tmp, { force: true }, () => {});
        throw err;
      }
    }

    if (pathname === '/api/files/download' && method === 'GET') {
      const serial = requireSerial(url);
      const targetPath = normalizeAndroidPath(url.searchParams.get('path'));
      const fileName = sanitizeFilename(path.posix.basename(targetPath));
      const tmp = tempFile(path.extname(fileName));

      try {
        await adb.runAdb(['pull', targetPath, tmp], { serial, timeout: 300000 });
        const stat = fs.statSync(tmp);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${fileName}"`,
          'Content-Length': stat.size,
        });
        const rs = fs.createReadStream(tmp);
        rs.on('close', () => fs.rm(tmp, { force: true }, () => {}));
        rs.on('error', () => {
          fs.rm(tmp, { force: true }, () => {});
          res.end();
        });
        rs.pipe(res);
        return;
      } catch (err) {
        fs.rm(tmp, { force: true }, () => {});
        throw err;
      }
    }

    if (pathname === '/api/files/upload' && method === 'POST') {
      const serial = requireSerial(url);
      const destDir = normalizeAndroidPath(url.searchParams.get('dir') || '/sdcard/Download');
      const fileName = sanitizeFilename(url.searchParams.get('name') || 'upload.bin');
      const tmp = tempFile(path.extname(fileName));

      try {
        const size = await streamRequestToFile(req, tmp);
        const remotePath = path.posix.join(destDir, fileName);
        const out = await adb.runAdb(['push', tmp, remotePath], { serial, timeout: 300000 });
        return sendJson(res, 200, {
          ok: true,
          remotePath,
          size,
          output: (out.stdout + '\n' + out.stderr).trim(),
        });
      } finally {
        fs.rm(tmp, { force: true }, () => {});
      }
    }

    if (pathname === '/api/files/mkdir' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      const targetPath = normalizeAndroidPath(body.path);
      const out = await adb.runShell(serial, `mkdir -p ${adb.shQuote(targetPath)} 2>&1`, { timeout: 10000 });
      return sendJson(res, 200, { ok: true, path: targetPath, output: out.stdout.trim() });
    }

    if (pathname === '/api/files/rename' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      const fromPath = normalizeAndroidPath(body.from);
      const toPath = normalizeAndroidPath(body.to);
      const out = await adb.runShell(serial, `mv ${adb.shQuote(fromPath)} ${adb.shQuote(toPath)} 2>&1`, { timeout: 15000 });
      return sendJson(res, 200, { ok: true, from: fromPath, to: toPath, output: out.stdout.trim() });
    }

    if (pathname === '/api/files/delete' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      const targetPath = normalizeAndroidPath(body.path);
      if (['/', '/sdcard', '/storage', '/storage/emulated', '/storage/emulated/0', '/data', '/system', '/vendor'].includes(targetPath)) {
        return sendError(res, 400, `Refusing to delete protected root path: ${targetPath}`);
      }
      const out = await adb.runShell(serial, `rm -rf ${adb.shQuote(targetPath)} 2>&1`, { timeout: 30000 });
      return sendJson(res, 200, { ok: true, path: targetPath, output: out.stdout.trim() });
    }

    if (pathname === '/api/files/chmod' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      const targetPath = normalizeAndroidPath(body.path);
      const mode = String(body.mode || '').trim();
      if (!/^[0-7]{3,4}$/.test(mode)) return sendError(res, 400, 'Mode must be 3 or 4 octal digits (e.g., 644 or 0755)');
      const out = await adb.runShell(serial, `chmod ${mode} ${adb.shQuote(targetPath)} 2>&1`, { timeout: 10000 });
      return sendJson(res, 200, { ok: true, output: out.stdout.trim() });
    }

    // --- App Manager ---
    if (pathname === '/api/apps/list' && method === 'GET') {
      const serial = requireSerial(url);
      const [allRes, thirdRes, disRes] = await Promise.allSettled([
        adb.runShell(serial, 'pm list packages -f', { timeout: 20000, maxBuffer: 16 * 1024 * 1024 }),
        adb.runShell(serial, 'pm list packages -3', { timeout: 15000 }),
        adb.runShell(serial, 'pm list packages -d', { timeout: 15000 }),
      ]);

      const thirdSet = new Set();
      if (thirdRes.status === 'fulfilled') {
        for (const l of thirdRes.value.stdout.split(/\r?\n/)) {
          const t = l.trim();
          if (t.startsWith('package:')) thirdSet.add(t.slice(8));
        }
      }
      const disSet = new Set();
      if (disRes.status === 'fulfilled') {
        for (const l of disRes.value.stdout.split(/\r?\n/)) {
          const t = l.trim();
          if (t.startsWith('package:')) disSet.add(t.slice(8));
        }
      }

      const packages =
        allRes.status === 'fulfilled' ? parsers.parsePackages(allRes.value.stdout, disSet, thirdSet) : [];

      return sendJson(res, 200, {
        ok: true,
        packages,
        counts: {
          total: packages.length,
          user: packages.filter((p) => !p.isSystem).length,
          system: packages.filter((p) => p.isSystem).length,
          disabled: packages.filter((p) => p.isDisabled).length,
        },
      });
    }

    if (pathname === '/api/apps/install' && method === 'POST') {
      const serial = requireSerial(url);
      const fileName = sanitizeFilename(url.searchParams.get('name') || 'app.apk');
      const allowDowngrade = url.searchParams.get('downgrade') === '1';
      const grantAll = url.searchParams.get('grant') === '1';
      const tmp = tempFile('.apk');
      try {
        await streamRequestToFile(req, tmp, 2 * 1024 * 1024 * 1024);
        const args = ['install', '-r'];
        if (allowDowngrade) args.push('-d');
        if (grantAll) args.push('-g');
        args.push(tmp);
        const out = await adb.runAdb(args, { serial, timeout: 180000 });
        return sendJson(res, 200, { ok: true, fileName, output: (out.stdout + '\n' + out.stderr).trim() });
      } finally {
        fs.rm(tmp, { force: true }, () => {});
      }
    }

    if (pathname === '/api/apps/action' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      const pkg = String(body.packageName || '').trim();
      const action = String(body.action || '').trim();
      if (!/^[A-Za-z0-9_.-]+$/.test(pkg) && action !== 'trim-caches') {
        return sendError(res, 400, 'Invalid package name');
      }
      const qp = adb.shQuote(pkg);
      let cmd;
      switch (action) {
        case 'launch':
          cmd = `monkey -p ${qp} -c android.intent.category.LAUNCHER 1`;
          break;
        case 'force-stop':
          cmd = `am force-stop ${qp}`;
          break;
        case 'clear':
          cmd = `pm clear ${qp}`;
          break;
        case 'disable':
          cmd = `pm disable-user --user 0 ${qp}`;
          break;
        case 'enable':
          cmd = `pm enable ${qp}`;
          break;
        case 'uninstall':
          cmd = body.keepData ? `cmd package uninstall -k --user 0 ${qp}` : `pm uninstall ${qp}`;
          break;
        case 'uninstall-user0':
          cmd = `pm uninstall --user 0 ${qp}`;
          break;
        case 'app-info':
          cmd = `am start -a android.settings.APPLICATION_DETAILS_SETTINGS -d package:${qp}`;
          break;
        case 'trim-caches':
          cmd = 'pm trim-caches 999999999999';
          break;
        default:
          return sendError(res, 400, `Unknown app action: ${action}`);
      }
      const out = await adb.runShell(serial, cmd, { timeout: 25000 });
      return sendJson(res, 200, { ok: true, action, packageName: pkg, output: (out.stdout + '\n' + out.stderr).trim() });
    }

    if (pathname === '/api/apps/inspect' && method === 'GET') {
      const serial = requireSerial(url);
      const pkg = String(url.searchParams.get('package') || '').trim();
      if (!/^[A-Za-z0-9_.-]+$/.test(pkg)) return sendError(res, 400, 'Invalid package name');
      const out = await adb.runShell(serial, `dumpsys package ${adb.shQuote(pkg)}`, {
        timeout: 20000,
        maxBuffer: 16 * 1024 * 1024,
      });
      return sendJson(res, 200, { ok: true, packageName: pkg, output: out.stdout });
    }

    if (pathname === '/api/apps/permission' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      const pkg = String(body.packageName || '').trim();
      const permission = String(body.permission || '').trim();
      const mode = body.mode === 'revoke' ? 'revoke' : 'grant';
      if (!/^[A-Za-z0-9_.-]+$/.test(pkg) || !/^[A-Za-z0-9_.-]+$/.test(permission)) {
        return sendError(res, 400, 'Invalid package or permission name');
      }
      const out = await adb.runShell(serial, `pm ${mode} ${adb.shQuote(pkg)} ${adb.shQuote(permission)}`, { timeout: 15000 });
      return sendJson(res, 200, { ok: true, output: (out.stdout + '\n' + out.stderr).trim() });
    }

    if (pathname === '/api/apps/export' && method === 'GET') {
      const serial = requireSerial(url);
      const pkg = String(url.searchParams.get('package') || '').trim();
      if (!/^[A-Za-z0-9_.-]+$/.test(pkg)) return sendError(res, 400, 'Invalid package name');
      const pathRes = await adb.runShell(serial, `pm path ${adb.shQuote(pkg)}`, { timeout: 10000 });
      const lines = pathRes.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.startsWith('package:'))
        .map((l) => l.slice(8));
      if (!lines.length) return sendError(res, 404, 'APK path not found');
      const apkPath = lines.find((l) => l.endsWith('base.apk')) || lines[0];
      const tmp = tempFile('.apk');
      try {
        await adb.runAdb(['pull', apkPath, tmp], { serial, timeout: 180000 });
        const stat = fs.statSync(tmp);
        res.writeHead(200, {
          'Content-Type': 'application/vnd.android.package-archive',
          'Content-Disposition': `attachment; filename="${sanitizeFilename(pkg)}.apk"`,
          'Content-Length': stat.size,
        });
        const rs = fs.createReadStream(tmp);
        rs.on('close', () => fs.rm(tmp, { force: true }, () => {}));
        rs.pipe(res);
        return;
      } catch (err) {
        fs.rm(tmp, { force: true }, () => {});
        throw err;
      }
    }

    // --- Screen & Input ---
    if (pathname === '/api/screen/capture' && method === 'GET') {
      const serial = requireSerial(url);
      const png = await adb.runAdbBuffer(['exec-out', 'screencap', '-p'], { serial, timeout: 20000 });
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': png.length,
        'Cache-Control': 'no-store',
      });
      res.end(png);
      return;
    }

    if (pathname === '/api/screen/input' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      let cmd;
      switch (body.type) {
        case 'tap':
          cmd = `input tap ${Math.round(Number(body.x))} ${Math.round(Number(body.y))}`;
          break;
        case 'swipe':
          cmd = `input swipe ${Math.round(Number(body.x1))} ${Math.round(Number(body.y1))} ${Math.round(Number(body.x2))} ${Math.round(Number(body.y2))} ${Math.max(50, Math.min(3000, Math.round(Number(body.duration) || 260)))}`;
          break;
        case 'keyevent':
          cmd = `input keyevent ${adb.shQuote(String(body.key))}`;
          break;
        case 'text': {
          const encoded = String(body.text || '').replace(/ /g, '%s');
          cmd = `input text ${adb.shQuote(encoded)}`;
          break;
        }
        default:
          return sendError(res, 400, 'Unknown input type');
      }
      const out = await adb.runShell(serial, cmd, { timeout: 10000 });
      return sendJson(res, 200, { ok: true, output: out.stdout.trim() });
    }

    if (pathname === '/api/screen/record/start' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      if (activeRecordings.has(serial)) {
        return sendError(res, 409, 'A recording is already active on this device');
      }
      const remotePath = `/sdcard/adb_studio_record_${Date.now()}.mp4`;
      const timeLimit = Math.min(180, Math.max(5, Number(body.timeLimit) || 120));
      const proc = adb.spawnAdb(['shell', `screenrecord --time-limit ${timeLimit} ${adb.shQuote(remotePath)}`], serial);
      const record = { proc, remotePath, startedAt: Date.now() };
      activeRecordings.set(serial, record);
      proc.on('close', () => {
        if (activeRecordings.get(serial) === record) {
          record.finished = true;
        }
      });
      return sendJson(res, 200, { ok: true, remotePath, timeLimit });
    }

    if (pathname === '/api/screen/record/stop' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      const record = activeRecordings.get(serial);
      if (!record) return sendError(res, 404, 'No active recording found');
      // Send SIGINT on device to flush mp4 moov atom properly
      await adb.runShell(serial, 'pkill -2 screenrecord || true', { timeout: 10000 }).catch(() => {});
      await new Promise((r) => setTimeout(r, 1200));
      try { record.proc.kill(); } catch {}
      activeRecordings.delete(serial);
      return sendJson(res, 200, { ok: true, remotePath: record.remotePath });
    }

    if (pathname === '/api/screen/display' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      let cmd;
      switch (body.action) {
        case 'size':
          cmd = body.value ? `wm size ${adb.shQuote(String(body.value).trim())}` : 'wm size reset';
          break;
        case 'density':
          cmd = body.value ? `wm density ${Number(body.value)}` : 'wm density reset';
          break;
        case 'brightness':
          cmd = `settings put system screen_brightness_mode 0; settings put system screen_brightness ${Math.max(0, Math.min(255, Number(body.value)))}`;
          break;
        case 'auto-brightness':
          cmd = `settings put system screen_brightness_mode ${body.enabled ? 1 : 0}`;
          break;
        case 'timeout':
          cmd = `settings put system screen_off_timeout ${Math.max(15000, Number(body.value) || 60000)}`;
          break;
        case 'stay-awake':
          cmd = `svc power stayon ${body.enabled ? 'true' : 'false'}`;
          break;
        case 'rotation':
          cmd = `settings put system accelerometer_rotation 0; settings put system user_rotation ${Number(body.value) % 4}`;
          break;
        case 'auto-rotate':
          cmd = `settings put system accelerometer_rotation ${body.enabled ? 1 : 0}`;
          break;
        default:
          return sendError(res, 400, `Unknown display action: ${body.action}`);
      }
      const out = await adb.runShell(serial, cmd, { timeout: 10000 });
      return sendJson(res, 200, { ok: true, output: out.stdout.trim() });
    }

    // --- Arbitrary ADB Console ---
    if (pathname === '/api/command' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = body.serial ? String(body.serial) : null;
      const mode = body.mode || 'auto'; // 'auto' | 'shell' | 'adb'
      const raw = String(body.command || '').trim();
      if (!raw) return sendError(res, 400, 'Command cannot be empty');

      let result;
      const start = Date.now();
      if (mode === 'shell') {
        if (!serial) return sendError(res, 400, 'Select a device for shell commands');
        result = await adb.runShell(serial, raw, { timeout: 60000, maxBuffer: 32 * 1024 * 1024 });
      } else if (mode === 'adb' || (mode === 'auto' && /^adb\s+/i.test(raw))) {
        const cleaned = raw.replace(/^adb\s+/i, '');
        const tokens = adb.tokenizeCommand(cleaned);
        const hasGlobal = ['devices', 'connect', 'disconnect', 'pair', 'start-server', 'kill-server', 'version', 'help', 'mdns'].includes(tokens[0]);
        const hasSerialFlag = tokens.includes('-s');
        result = await adb.runAdb(tokens, {
          serial: !hasGlobal && !hasSerialFlag ? serial : null,
          timeout: 60000,
          maxBuffer: 32 * 1024 * 1024,
        });
      } else {
        if (!serial) return sendError(res, 400, 'Select a device for shell commands');
        result = await adb.runShell(serial, raw, { timeout: 60000, maxBuffer: 32 * 1024 * 1024 });
      }

      return sendJson(res, 200, {
        ok: true,
        stdout: result.stdout || '',
        stderr: result.stderr || '',
        durationMs: result.durationMs ?? Date.now() - start,
        executed: ['adb', ...result.args].join(' '),
      });
    }

    // --- Live Logcat (SSE) ---
    if (pathname === '/api/logcat/stream' && method === 'GET') {
      const serial = requireSerial(url);
      const buffer = url.searchParams.get('buffer') || 'main';
      const level = url.searchParams.get('level') || 'V';
      const tag = (url.searchParams.get('tag') || '').trim();
      const allowedBuffers = ['main', 'system', 'events', 'radio', 'crash', 'all'];
      const safeBuffer = allowedBuffers.includes(buffer) ? buffer : 'main';
      const safeLevel = ['V', 'D', 'I', 'W', 'E', 'F'].includes(level) ? level : 'V';

      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(': connected\n\n');

      const args = ['logcat', '-v', 'time', '-T', '120', '-b', safeBuffer];
      if (tag && /^[A-Za-z0-9_.\-:]+$/.test(tag)) {
        args.push(`${tag}:${safeLevel}`, '*:S');
      } else {
        args.push(`*:${safeLevel}`);
      }

      const proc = adb.spawnAdb(args, serial);
      let carry = '';
      const flushLines = (chunk) => {
        const data = carry + chunk.toString('utf8');
        const lines = data.split(/\r?\n/);
        carry = lines.pop() || '';
        for (const line of lines) {
          if (line) res.write(`data: ${JSON.stringify(line)}\n\n`);
        }
      };

      proc.stdout.on('data', flushLines);
      proc.stderr.on('data', (chunk) => {
        res.write(`event: info\ndata: ${JSON.stringify(chunk.toString('utf8').trim())}\n\n`);
      });
      proc.on('close', (code) => {
        res.write(`event: end\ndata: ${JSON.stringify({ code })}\n\n`);
        res.end();
      });
      req.on('close', () => {
        try { proc.kill(); } catch {}
      });
      return;
    }

    if (pathname === '/api/logcat/clear' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      await adb.runAdb(['logcat', '-c'], { serial, timeout: 10000 });
      return sendJson(res, 200, { ok: true, output: 'Logcat buffer cleared.' });
    }

    // --- System Props, Settings, Network, Forwards, Dumpsys, AM, Battery, Power ---
    if (pathname === '/api/props' && method === 'GET') {
      const serial = requireSerial(url);
      const out = await adb.runShell(serial, 'getprop', { timeout: 12000, maxBuffer: 16 * 1024 * 1024 });
      return sendJson(res, 200, { ok: true, props: parsers.parseGetprop(out.stdout) });
    }

    if (pathname === '/api/settings' && method === 'GET') {
      const serial = requireSerial(url);
      const ns = url.searchParams.get('ns') || 'system';
      if (!['system', 'secure', 'global'].includes(ns)) return sendError(res, 400, 'Invalid namespace');
      const out = await adb.runShell(serial, `settings list ${ns}`, { timeout: 12000, maxBuffer: 16 * 1024 * 1024 });
      return sendJson(res, 200, { ok: true, namespace: ns, settings: parsers.parseSettings(out.stdout) });
    }

    if (pathname === '/api/settings' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      const ns = body.namespace;
      const key = String(body.key || '').trim();
      const action = body.action || 'put';
      if (!['system', 'secure', 'global'].includes(ns)) return sendError(res, 400, 'Invalid namespace');
      if (!/^[A-Za-z0-9_.\-/]+$/.test(key)) return sendError(res, 400, 'Invalid setting key');
      const cmd =
        action === 'delete'
          ? `settings delete ${ns} ${adb.shQuote(key)}`
          : `settings put ${ns} ${adb.shQuote(key)} ${adb.shQuote(String(body.value ?? ''))}`;
      const out = await adb.runShell(serial, cmd, { timeout: 10000 });
      return sendJson(res, 200, { ok: true, output: (out.stdout + '\n' + out.stderr).trim() });
    }

    if (pathname === '/api/network' && method === 'GET') {
      const serial = requireSerial(url);
      const [ipRes, wifiRes, dnsRes] = await Promise.allSettled([
        adb.runShell(serial, 'ip addr show', { timeout: 10000 }),
        adb.runShell(serial, 'dumpsys wifi | grep -E "mWifiInfo|Wi-Fi is|SSID:|Link speed|RSSI" | head -n 25', { timeout: 10000 }),
        adb.runShell(serial, 'getprop | grep dns', { timeout: 10000 }),
      ]);
      return sendJson(res, 200, {
        ok: true,
        ipAddr: ipRes.status === 'fulfilled' ? ipRes.value.stdout.trim() : '',
        wifi: wifiRes.status === 'fulfilled' ? wifiRes.value.stdout.trim() : '',
        dns: dnsRes.status === 'fulfilled' ? dnsRes.value.stdout.trim() : '',
      });
    }

    if (pathname === '/api/network/toggle' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      const enabled = Boolean(body.enabled);
      let cmd;
      switch (body.target) {
        case 'wifi':
          cmd = `svc wifi ${enabled ? 'enable' : 'disable'}`;
          break;
        case 'data':
          cmd = `svc data ${enabled ? 'enable' : 'disable'}`;
          break;
        case 'bluetooth':
          cmd = `svc bluetooth ${enabled ? 'enable' : 'disable'}`;
          break;
        case 'airplane':
          cmd = `cmd connectivity airplane-mode ${enabled ? 'enable' : 'disable'}`;
          break;
        default:
          return sendError(res, 400, 'Unknown network toggle target');
      }
      const out = await adb.runShell(serial, cmd, { timeout: 10000 });
      return sendJson(res, 200, { ok: true, output: out.stdout.trim() || `${body.target} ${enabled ? 'enabled' : 'disabled'}` });
    }

    if (pathname === '/api/forwards' && method === 'GET') {
      const serial = requireSerial(url);
      const [fwdRes, revRes] = await Promise.allSettled([
        adb.runAdb(['forward', '--list'], { serial, timeout: 10000 }),
        adb.runAdb(['reverse', '--list'], { serial, timeout: 10000 }),
      ]);
      return sendJson(res, 200, {
        ok: true,
        forwards: fwdRes.status === 'fulfilled' ? parsers.parsePortForwards(fwdRes.value.stdout) : [],
        reverses: revRes.status === 'fulfilled' ? parsers.parsePortForwards(revRes.value.stdout) : [],
      });
    }

    if (pathname === '/api/forwards' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      const kind = body.kind === 'reverse' ? 'reverse' : 'forward';
      const action = body.action || 'add';
      let args;
      if (action === 'remove-all') {
        args = [kind, '--remove-all'];
      } else if (action === 'remove') {
        args = [kind, '--remove', String(body.local || '')];
      } else {
        if (!body.local || !body.remote) return sendError(res, 400, 'Local and remote specs required (e.g., tcp:8080)');
        args = [kind, String(body.local).trim(), String(body.remote).trim()];
      }
      const out = await adb.runAdb(args, { serial, timeout: 10000 });
      return sendJson(res, 200, { ok: true, output: (out.stdout + '\n' + out.stderr).trim() });
    }

    if (pathname === '/api/battery/mock' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      let cmd;
      if (body.action === 'reset') {
        cmd = 'dumpsys battery reset';
      } else if (body.action === 'level') {
        cmd = `dumpsys battery set level ${Math.max(0, Math.min(100, Number(body.level) || 0))}`;
      } else if (body.action === 'unplug') {
        cmd = 'dumpsys battery unplug';
      } else if (body.action === 'charging') {
        cmd = `dumpsys battery set ac ${body.enabled ? 1 : 0}`;
      } else {
        return sendError(res, 400, 'Unknown battery mock action');
      }
      const out = await adb.runShell(serial, cmd, { timeout: 10000 });
      return sendJson(res, 200, { ok: true, output: out.stdout.trim() || 'Battery state updated.' });
    }

    if (pathname === '/api/am' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      let cmd;
      if (body.type === 'url') {
        if (!body.url) return sendError(res, 400, 'URL or deep link is required');
        cmd = `am start -a android.intent.action.VIEW -d ${adb.shQuote(String(body.url).trim())}`;
      } else if (body.type === 'component') {
        if (!body.component) return sendError(res, 400, 'Component (pkg/.Activity) is required');
        cmd = `am start -n ${adb.shQuote(String(body.component).trim())}`;
      } else if (body.type === 'broadcast') {
        if (!body.action) return sendError(res, 400, 'Broadcast action is required');
        cmd = `am broadcast -a ${adb.shQuote(String(body.action).trim())}`;
      } else {
        return sendError(res, 400, 'Unknown AM command type');
      }
      const out = await adb.runShell(serial, cmd, { timeout: 15000 });
      return sendJson(res, 200, { ok: true, output: (out.stdout + '\n' + out.stderr).trim() });
    }

    if (pathname === '/api/dumpsys' && method === 'GET') {
      const serial = requireSerial(url);
      const service = String(url.searchParams.get('service') || 'battery').trim();
      if (!/^[A-Za-z0-9_.\-]+$/.test(service)) return sendError(res, 400, 'Invalid dumpsys service');
      const out = await adb.runShell(serial, `dumpsys ${adb.shQuote(service)}`, {
        timeout: 30000,
        maxBuffer: 32 * 1024 * 1024,
      });
      return sendJson(res, 200, { ok: true, service, output: out.stdout });
    }

    if (pathname === '/api/bugreport' && method === 'GET') {
      const serial = requireSerial(url);
      const tmpBase = tempFile('');
      const tmpZip = tmpBase + '.zip';
      try {
        await adb.runAdb(['bugreport', tmpZip], { serial, timeout: 180000 });
        if (!fs.existsSync(tmpZip)) return sendError(res, 500, 'Bugreport file was not created');
        const stat = fs.statSync(tmpZip);
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="bugreport-${sanitizeFilename(serial)}.zip"`,
          'Content-Length': stat.size,
        });
        const rs = fs.createReadStream(tmpZip);
        rs.on('close', () => fs.rm(tmpZip, { force: true }, () => {}));
        rs.pipe(res);
        return;
      } catch (err) {
        fs.rm(tmpZip, { force: true }, () => {});
        throw err;
      }
    }

    if (pathname === '/api/power' && method === 'POST') {
      const body = await readJsonBody(req);
      const serial = requireSerial(url, body);
      const mode = String(body.mode || 'normal');
      if (mode === 'shutdown') {
        await adb.runShell(serial, 'reboot -p', { timeout: 10000 }).catch(() => {});
        return sendJson(res, 200, { ok: true, output: 'Shutdown command sent.' });
      }
      const allowed = { normal: [], recovery: ['recovery'], bootloader: ['bootloader'], fastboot: ['fastboot'], sideload: ['sideload'] };
      if (!allowed[mode]) return sendError(res, 400, `Unsupported reboot mode: ${mode}`);
      await adb.runAdb(['reboot', ...allowed[mode]], { serial, timeout: 10000 }).catch(() => {});
      return sendJson(res, 200, { ok: true, output: `Reboot (${mode}) command sent.` });
    }

    return sendError(res, 404, `API endpoint not found: ${pathname}`);
  } catch (err) {
    const status = err.status || 500;
    return sendError(res, status, err.message, {
      stdout: err.stdout ? String(err.stdout).slice(0, 4000) : undefined,
      stderr: err.stderr ? String(err.stderr).slice(0, 4000) : undefined,
    });
  }
}

function serveStatic(req, res, url) {
  let reqPath = decodeURIComponent(url.pathname);
  if (reqPath === '/') reqPath = '/index.html';
  const filePath = path.join(PUBLIC_DIR, path.normalize(reqPath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      // SPA fallback
      const indexFile = path.join(PUBLIC_DIR, 'index.html');
      fs.readFile(indexFile, (e2, data) => {
        if (e2) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(data);
      });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  if (!isLocalOrigin(req)) {
    return sendError(res, 403, 'Forbidden: local access only');
  }
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url);
  } else {
    serveStatic(req, res, url);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n  ADB Control Studio running at http://${HOST}:${PORT}`);
  console.log(`  Using ADB binary: ${adb.getAdbPath()}\n`);
});

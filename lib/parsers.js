'use strict';

/**
 * Parse `adb devices -l` output into structured device entries.
 */
function parseDevices(output) {
  const lines = String(output || '').split(/\r?\n/);
  const devices = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('List of devices') || line.startsWith('*')) continue;

    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;

    const serial = parts[0];
    const state = parts[1];
    const meta = {};

    for (let i = 2; i < parts.length; i++) {
      const idx = parts[i].indexOf(':');
      if (idx > 0) {
        meta[parts[i].slice(0, idx)] = parts[i].slice(idx + 1);
      }
    }

    let transportType = 'usb';
    if (serial.includes('_adb-tls-connect._tcp') || serial.includes('_adb._tcp')) {
      transportType = 'wifi-mdns';
    } else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(serial) || serial.startsWith('[')) {
      transportType = 'wifi-ip';
    } else if (serial.startsWith('emulator-')) {
      transportType = 'emulator';
    }

    devices.push({
      serial,
      state,
      transportType,
      model: (meta.model || serial).replace(/_/g, ' '),
      product: meta.product || '',
      device: meta.device || '',
      transportId: meta.transport_id || '',
      meta,
    });
  }

  return devices;
}

/**
 * Parse `df -k` output into structured partitions.
 */
function parseDf(output) {
  const lines = String(output || '').split(/\r?\n/);
  const partitions = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('Filesystem')) continue;

    const match = line.match(/^(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+%?)\s+(.+)$/);
    if (!match) continue;

    const [, filesystem, totalKb, usedKb, availKb, pctStr, mountpoint] = match;
    const totalBytes = Number(totalKb) * 1024;
    const usedBytes = Number(usedKb) * 1024;
    const availBytes = Number(availKb) * 1024;
    const percent = parseInt(pctStr, 10) || (totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0);

    let category = 'system';
    if (mountpoint === '/data' || mountpoint === '/storage/emulated' || mountpoint.startsWith('/storage/')) {
      category = 'user';
    } else if (filesystem === 'tmpfs' || filesystem === 'devtmpfs' || mountpoint === '/dev' || mountpoint === '/tmp' || mountpoint === '/mnt') {
      category = 'virtual';
    } else if (mountpoint.startsWith('/apex/') || mountpoint.startsWith('/bootstrap-apex/')) {
      category = 'apex';
    }

    partitions.push({
      filesystem,
      totalBytes,
      usedBytes,
      availBytes,
      percent,
      mountpoint,
      category,
      isExternal: /^\/storage\/[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}/.test(mountpoint),
    });
  }

  return partitions;
}

/**
 * Parse `dumpsys diskstats` output including per-package sizes.
 */
function parseDiskstats(output) {
  const text = String(output || '');
  const getNum = (regex) => {
    const m = text.match(regex);
    return m ? Number(m[1]) : null;
  };
  const getStr = (regex) => {
    const m = text.match(regex);
    return m ? m[1].trim() : null;
  };

  const latencyMs = getNum(/Latency:\s*(\d+)\s*ms/i);
  const writeSpeedKbps = getNum(/Recent Disk Write Speed.*?=\s*(\d+)/i);
  const fbe = /File-based Encryption:\s*true/i.test(text);

  const summary = {
    latencyMs,
    writeSpeedKbps,
    fileBasedEncryption: fbe,
    dataFreeStr: getStr(/Data-Free:\s*([^\r\n]+)/i),
    metadataFreeStr: getStr(/Metadata-Free:\s*([^\r\n]+)/i),
    categories: {
      apps: getNum(/^App Size:\s*(\d+)/m) || 0,
      appData: getNum(/^App Data Size:\s*(\d+)/m) || 0,
      appCache: getNum(/^App Cache Size:\s*(\d+)/m) || 0,
      photos: getNum(/^Photos Size:\s*(\d+)/m) || 0,
      videos: getNum(/^Videos Size:\s*(\d+)/m) || 0,
      audio: getNum(/^Audio Size:\s*(\d+)/m) || 0,
      downloads: getNum(/^Downloads Size:\s*(\d+)/m) || 0,
      systemReported: getNum(/^System Size:\s*(\d+)/m) || 0,
      other: getNum(/^Other Size:\s*(\d+)/m) || 0,
    },
    packages: [],
  };

  // Parse parallel JSON arrays for per-package storage breakdown
  const parseJsonArray = (label) => {
    const re = new RegExp(`^${label}:\\s*(\\[.*\\])`, 'm');
    const m = text.match(re);
    if (!m) return null;
    try {
      return JSON.parse(m[1]);
    } catch {
      return null;
    }
  };

  const names = parseJsonArray('Package Names');
  const appSizes = parseJsonArray('App Sizes');
  const dataSizes = parseJsonArray('App Data Sizes');
  const cacheSizes = parseJsonArray('Cache Sizes');

  if (Array.isArray(names) && Array.isArray(appSizes)) {
    const len = names.length;
    for (let i = 0; i < len; i++) {
      const appBytes = Number(appSizes[i]) || 0;
      const dataBytes = Array.isArray(dataSizes) ? Number(dataSizes[i]) || 0 : 0;
      const cacheBytes = Array.isArray(cacheSizes) ? Number(cacheSizes[i]) || 0 : 0;
      const totalBytes = appBytes + dataBytes;
      summary.packages.push({
        packageName: names[i],
        appBytes,
        dataBytes,
        cacheBytes,
        totalBytes,
      });
    }
    summary.packages.sort((a, b) => b.totalBytes - a.totalBytes);
  }

  return summary;
}

/**
 * Parse Android `ls -la` (toybox) output.
 */
function parseLs(output, basePath) {
  const lines = String(output || '').split(/\r?\n/);
  const entries = [];
  const normBase = basePath.endsWith('/') ? basePath : basePath + '/';

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line || line.startsWith('total ')) continue;

    // Matches standard toybox ls -la:
    // drwxrws--- 5 u0_a123 media_rw 3452 2026-12-01 10:22 Download
    // -rw-rw---- 1 u0_a123 media_rw 12345 2026-12-01 10:22 my file.jpg
    // lrwxrwxrwx 1 root root 11 2026-01-01 00:00 sdcard -> /storage/self/primary
    const m = line.match(
      /^([dlcbps\-][rwxstST\-]{9}[+@.]?)\s+(\d+)\s+(\S+)\s+(\S+)\s+(?:(\d+),\s*(\d+)|(\d+))\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\s+(.+)$/
    );

    if (!m) {
      // Fallback for formats without date-time or with "Mon DD HH:MM"
      const m2 = line.match(
        /^([dlcbps\-][rwxstST\-]{9}[+@.]?)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\d+)\s+([A-Z][a-z]{2}\s+\d+\s+[\d:]+)\s+(.+)$/
      );
      if (!m2) continue;
      const [, perms, links, owner, group, sizeStr, dateStr, rest] = m2;
      pushEntry(entries, perms, links, owner, group, Number(sizeStr) || 0, dateStr, rest, normBase);
      continue;
    }

    const [, perms, links, owner, group, , , sizeStr, dateStr, rest] = m;
    pushEntry(entries, perms, links, owner, group, Number(sizeStr) || 0, dateStr, rest, normBase);
  }

  entries.sort((a, b) => {
    if (a.type === 'dir' && b.type !== 'dir') return -1;
    if (a.type !== 'dir' && b.type === 'dir') return 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  return entries;
}

function pushEntry(entries, perms, links, owner, group, size, modified, rest, normBase) {
  let name = rest;
  let linkTarget = null;
  if (perms.startsWith('l')) {
    const arrow = rest.indexOf(' -> ');
    if (arrow !== -1) {
      name = rest.slice(0, arrow);
      linkTarget = rest.slice(arrow + 4);
    }
  }
  if (name === '.' || name === '..') return;

  let type = 'file';
  if (perms.startsWith('d')) type = 'dir';
  else if (perms.startsWith('l')) type = 'symlink';
  else if (perms.startsWith('b') || perms.startsWith('c')) type = 'device';
  else if (perms.startsWith('p') || perms.startsWith('s')) type = 'special';

  entries.push({
    name,
    path: (normBase === '//' ? '/' : normBase) + name,
    type,
    permissions: perms,
    links: Number(links) || 1,
    owner,
    group,
    size,
    modified,
    linkTarget,
    hidden: name.startsWith('.'),
  });
}

/**
 * Parse `du -sk` output.
 */
function parseDu(output, rootPath) {
  const lines = String(output || '').split(/\r?\n/);
  const items = [];
  const cleanRoot = rootPath.replace(/\/+$/, '') || '/';

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.includes('Permission denied') || line.includes('No such file')) continue;
    const m = line.match(/^(\d+)\s+(.+)$/);
    if (!m) continue;
    const kb = Number(m[1]) || 0;
    const itemPath = m[2].trim();
    if (itemPath === cleanRoot) continue;
    const name = itemPath.split('/').filter(Boolean).pop() || itemPath;
    items.push({
      name,
      path: itemPath,
      bytes: kb * 1024,
      kb,
    });
  }

  items.sort((a, b) => b.bytes - a.bytes);
  return items;
}

/**
 * Parse `find ... -printf` or fallback `ls -l` output for largest files.
 */
function parseLargeFiles(output) {
  const lines = String(output || '').split(/\r?\n/);
  const files = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    // Expected format: "<sizeBytes>\t<path>"
    const m = line.match(/^(\d+)\s+(.+)$/);
    if (!m) continue;
    const bytes = Number(m[1]) || 0;
    const filePath = m[2].trim();
    const name = filePath.split('/').filter(Boolean).pop() || filePath;
    files.push({ name, path: filePath, bytes });
  }
  files.sort((a, b) => b.bytes - a.bytes);
  return files;
}

/**
 * Parse `dumpsys battery` output.
 */
function parseBattery(output) {
  const map = {};
  for (const raw of String(output || '').split(/\r?\n/)) {
    const line = raw.trim();
    const idx = line.indexOf(':');
    if (idx > 0) {
      map[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
  }

  const statusCodes = { '1': 'Unknown', '2': 'Charging', '3': 'Discharging', '4': 'Not charging', '5': 'Full' };
  const healthCodes = { '1': 'Unknown', '2': 'Good', '3': 'Overheat', '4': 'Dead', '5': 'Over voltage', '6': 'Failure', '7': 'Cold' };

  const tempRaw = Number(map.temperature);
  return {
    level: Number(map.level ?? 0),
    scale: Number(map.scale ?? 100),
    status: statusCodes[map.status] || map.status || 'Unknown',
    health: healthCodes[map.health] || map.health || 'Unknown',
    temperatureC: Number.isFinite(tempRaw) ? Math.round((tempRaw / 10) * 10) / 10 : null,
    voltageMv: Number(map.voltage ?? 0),
    technology: map.technology || '',
    acPowered: map['AC powered'] === 'true',
    usbPowered: map['USB powered'] === 'true',
    wirelessPowered: map['Wireless powered'] === 'true',
  };
}

/**
 * Parse `/proc/meminfo`.
 */
function parseMeminfo(output) {
  const map = {};
  for (const raw of String(output || '').split(/\r?\n/)) {
    const m = raw.match(/^([^:]+):\s*(\d+)/);
    if (m) map[m[1].trim()] = Number(m[2]) * 1024;
  }
  const totalBytes = map.MemTotal || 0;
  const availBytes = map.MemAvailable || map.MemFree || 0;
  const usedBytes = Math.max(0, totalBytes - availBytes);
  return {
    totalBytes,
    availBytes,
    usedBytes,
    freeBytes: map.MemFree || 0,
    swapTotalBytes: map.SwapTotal || 0,
    swapFreeBytes: map.SwapFree || 0,
    percent: totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0,
  };
}

/**
 * Parse `getprop` output into key-value dictionary.
 */
function parseGetprop(output) {
  const props = {};
  for (const raw of String(output || '').split(/\r?\n/)) {
    const m = raw.match(/^\[([^\]]+)\]:\s*\[(.*)\]$/);
    if (m) props[m[1]] = m[2];
  }
  return props;
}

/**
 * Parse `pm list packages -f` output.
 */
function parsePackages(output, disabledSet = new Set(), thirdPartySet = new Set()) {
  const packages = [];
  for (const raw of String(output || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith('package:')) continue;
    const body = line.slice('package:'.length);
    const lastEq = body.lastIndexOf('=');
    let apkPath = '';
    let packageName = body;
    if (lastEq !== -1) {
      apkPath = body.slice(0, lastEq);
      packageName = body.slice(lastEq + 1);
    }
    if (!packageName) continue;
    packages.push({
      packageName,
      apkPath,
      isSystem: thirdPartySet.size > 0 ? !thirdPartySet.has(packageName) : apkPath.startsWith('/system') || apkPath.startsWith('/product') || apkPath.startsWith('/vendor'),
      isDisabled: disabledSet.has(packageName),
    });
  }
  packages.sort((a, b) => a.packageName.localeCompare(b.packageName));
  return packages;
}

/**
 * Parse `adb forward --list` or `adb reverse --list`.
 */
function parsePortForwards(output) {
  const items = [];
  for (const raw of String(output || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    if (parts.length >= 3) {
      items.push({ serial: parts[0], local: parts[1], remote: parts[2] });
    }
  }
  return items;
}

/**
 * Parse `settings list <ns>` output.
 */
function parseSettings(output) {
  const items = [];
  for (const raw of String(output || '').split(/\r?\n/)) {
    const idx = raw.indexOf('=');
    if (idx > 0) {
      items.push({ key: raw.slice(0, idx), value: raw.slice(idx + 1) });
    }
  }
  items.sort((a, b) => a.key.localeCompare(b.key));
  return items;
}

module.exports = {
  parseDevices,
  parseDf,
  parseDiskstats,
  parseLs,
  parseDu,
  parseLargeFiles,
  parseBattery,
  parseMeminfo,
  parseGetprop,
  parsePackages,
  parsePortForwards,
  parseSettings,
};

'use strict';

const { execFile, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ADB_CANDIDATES = [
  process.env.ADB_PATH,
  'adb',
  'C:\\platform-tools-latest-windows\\platform-tools\\adb.exe',
  path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
].filter(Boolean);

let resolvedAdb = null;

function getAdbPath() {
  if (resolvedAdb) return resolvedAdb;
  for (const candidate of ADB_CANDIDATES) {
    if (candidate === 'adb') {
      resolvedAdb = candidate;
      return candidate;
    }
    if (fs.existsSync(candidate)) {
      resolvedAdb = candidate;
      return candidate;
    }
  }
  resolvedAdb = 'adb';
  return resolvedAdb;
}

/**
 * Safely single-quote a string for POSIX sh on Android.
 */
function shQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

/**
 * Run an adb command with an argument array.
 */
function runAdb(args, opts = {}) {
  const {
    serial = null,
    timeout = 20000,
    maxBuffer = 32 * 1024 * 1024,
    encoding = 'utf8',
  } = opts;

  const fullArgs = serial ? ['-s', serial, ...args] : [...args];
  const cmd = getAdbPath();

  return new Promise((resolve, reject) => {
    const start = Date.now();
    execFile(
      cmd,
      fullArgs,
      {
        timeout,
        maxBuffer,
        encoding,
        windowsHide: true,
      },
      (err, stdout, stderr) => {
        const durationMs = Date.now() - start;
        if (err) {
          // If killed by timeout or binary missing, attach helpful details
          const message =
            err.killed
              ? `Command timed out after ${timeout}ms`
              : (stderr && String(stderr).trim()) || err.message;
          const wrapped = new Error(message);
          wrapped.code = err.code;
          wrapped.stdout = stdout;
          wrapped.stderr = stderr;
          wrapped.durationMs = durationMs;
          wrapped.args = fullArgs;
          return reject(wrapped);
        }
        resolve({ stdout, stderr, durationMs, args: fullArgs });
      }
    );
  });
}

/**
 * Run an adb shell command string.
 */
function runShell(serial, command, opts = {}) {
  return runAdb(['shell', command], { serial, ...opts });
}

/**
 * Run an adb command returning a raw Buffer (e.g., screencap -p).
 */
function runAdbBuffer(args, opts = {}) {
  const { serial = null, timeout = 20000 } = opts;
  const fullArgs = serial ? ['-s', serial, ...args] : [...args];
  const cmd = getAdbPath();

  return new Promise((resolve, reject) => {
    const child = spawn(cmd, fullArgs, { windowsHide: true });
    const stdoutChunks = [];
    const stderrChunks = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        reject(new Error(`ADB command timed out after ${timeout}ms`));
      }
    }, timeout);

    child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk) => stderrChunks.push(chunk));
    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        const msg = Buffer.concat(stderrChunks).toString('utf8').trim() || `ADB exited with code ${code}`;
        return reject(new Error(msg));
      }
      resolve(Buffer.concat(stdoutChunks));
    });
  });
}

/**
 * Spawn a streaming adb process (e.g., logcat, pull streaming, screenrecord).
 */
function spawnAdb(args, serial = null) {
  const fullArgs = serial ? ['-s', serial, ...args] : [...args];
  return spawn(getAdbPath(), fullArgs, { windowsHide: true });
}

/**
 * Check adb binary availability and version.
 */
async function getAdbInfo() {
  try {
    const res = await runAdb(['version'], { timeout: 5000 });
    return { ok: true, path: getAdbPath(), version: res.stdout.trim() };
  } catch (err) {
    // Retry direct Windows path if 'adb' wasn't on PATH
    for (const candidate of ADB_CANDIDATES) {
      if (candidate !== getAdbPath() && fs.existsSync(candidate)) {
        resolvedAdb = candidate;
        try {
          const res = await runAdb(['version'], { timeout: 5000 });
          return { ok: true, path: candidate, version: res.stdout.trim() };
        } catch {
          // continue
        }
      }
    }
    return { ok: false, path: getAdbPath(), error: err.message };
  }
}

/**
 * Split a raw command string into tokens respecting single/double quotes.
 */
function tokenizeCommand(input) {
  const tokens = [];
  let current = '';
  let quote = null;
  let escape = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (escape) {
      current += ch;
      escape = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escape = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current.length > 0) tokens.push(current);
  return tokens;
}

module.exports = {
  getAdbPath,
  getAdbInfo,
  runAdb,
  runShell,
  runAdbBuffer,
  spawnAdb,
  shQuote,
  tokenizeCommand,
};

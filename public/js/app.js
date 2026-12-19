import { apiGet, apiPost, escapeHtml, toast, openModal } from './api.js';
import { icon } from './icons.js';
import { renderDashboard } from './views/dashboard.js';
import { renderStorage } from './views/storage.js';
import { renderFiles } from './views/files.js';
import { renderApps } from './views/apps.js';
import { renderScreen } from './views/screen.js';
import { renderTerminal } from './views/terminal.js';
import { renderLogs } from './views/logs.js';
import { renderSystem } from './views/system.js';

const VIEW_META = {
  dashboard: { title: 'Overview', sub: 'Real-time device telemetry and quick ADB controls', fn: renderDashboard },
  storage: { title: 'Storage Explorer', sub: 'All partitions, diskstats breakdown, top apps & folder analyzer', fn: renderStorage },
  files: { title: 'File Manager', sub: 'Browse, push, pull, preview, rename, chmod, and delete files', fn: renderFiles },
  apps: { title: 'App Manager', sub: 'Install APKs, inspect packages, manage permissions & clear data', fn: renderApps },
  screen: { title: 'Screen & Input', sub: 'Live capture, tap/swipe control, screen record & display overrides', fn: renderScreen },
  terminal: { title: 'ADB Console', sub: 'Execute any adb or shell command with curated cheatsheet', fn: renderTerminal },
  logs: { title: 'Live Logcat', sub: 'Stream, filter, search, and export Android system logs', fn: renderLogs },
  system: { title: 'System & Tools', sub: 'Wireless ADB, network, port forwarding, settings, dumpsys & power', fn: renderSystem },
};

const state = {
  devices: [],
  serial: localStorage.getItem('adb_studio_serial') || '',
  view: 'dashboard',
  cleanup: null,
  pendingPath: null,
  pendingCmd: null,
};

const ctx = {
  getSerial: () => state.serial,
  navigate: (viewName) => switchView(viewName),
  openFilesAt: (path) => {
    state.pendingPath = path;
    switchView('files');
  },
  consumePendingPath: () => {
    const p = state.pendingPath;
    state.pendingPath = null;
    return p;
  },
  runInConsole: (cmd) => {
    state.pendingCmd = cmd;
    switchView('terminal');
  },
  consumePendingCmd: () => {
    const c = state.pendingCmd;
    state.pendingCmd = null;
    return c;
  },
  refreshDevices,
};

function hydrateIcons() {
  document.getElementById('brand-logo').innerHTML = icon('android', 20);
  document.querySelectorAll('[data-icon]').forEach((el) => {
    el.innerHTML = icon(el.dataset.icon, 16);
  });
}

function updateDeviceUi() {
  const select = document.getElementById('device-select');
  const dot = document.getElementById('device-state-dot');

  if (!state.devices.length) {
    select.innerHTML = `<option value="">No ADB devices connected</option>`;
    dot.className = 'device-picker-dot dot-red';
    state.serial = '';
    return;
  }

  // Keep existing selection if still connected; otherwise pick first online device
  if (!state.devices.some((d) => d.serial === state.serial)) {
    const online = state.devices.find((d) => d.state === 'device') || state.devices[0];
    state.serial = online.serial;
    localStorage.setItem('adb_studio_serial', state.serial);
  }

  select.innerHTML = state.devices
    .map((d) => {
      const kind = d.transportType === 'wifi-mdns' ? 'Wi-Fi mDNS' : d.transportType === 'wifi-ip' ? 'Wi-Fi IP' : d.transportType === 'emulator' ? 'Emulator' : 'USB';
      const label = `${d.model} · ${kind} (${d.state})`;
      return `<option value="${escapeHtml(d.serial)}" ${d.serial === state.serial ? 'selected' : ''}>${escapeHtml(label)}</option>`;
    })
    .join('');

  const current = state.devices.find((d) => d.serial === state.serial);
  dot.className = `device-picker-dot ${current?.state === 'device' ? 'dot-green' : current?.state === 'unauthorized' ? 'dot-amber' : 'dot-red'}`;
}

async function refreshDevices(rerenderOnChange = true) {
  const prevSerial = state.serial;
  try {
    const res = await apiGet('/api/devices');
    state.devices = res.devices || [];
    updateDeviceUi();
    if (rerenderOnChange && prevSerial !== state.serial) {
      switchView(state.view);
    }
  } catch (err) {
    toast(`Device scan error: ${err.message}`, 'error');
  }
}

async function checkHealth() {
  const badge = document.getElementById('adb-status-badge');
  const txt = document.getElementById('adb-status-text');
  try {
    const res = await apiGet('/api/health');
    if (res.adb?.ok) {
      const ver = (res.adb.version || '').split('\n')[0].replace('Android Debug Bridge version ', 'ADB ');
      badge.querySelector('.dot').className = 'dot dot-green';
      txt.textContent = ver || 'ADB Ready';
    } else {
      badge.querySelector('.dot').className = 'dot dot-red';
      txt.textContent = 'ADB binary not found';
    }
  } catch {
    badge.querySelector('.dot').className = 'dot dot-red';
    txt.textContent = 'Backend offline';
  }
}

function switchView(viewName) {
  if (!VIEW_META[viewName]) viewName = 'dashboard';
  if (typeof state.cleanup === 'function') {
    try { state.cleanup(); } catch {}
    state.cleanup = null;
  }
  state.view = viewName;

  document.querySelectorAll('#main-nav .nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });
  document.querySelector('.sidebar')?.classList.remove('open');

  const meta = VIEW_META[viewName];
  document.getElementById('page-title').textContent = meta.title;
  document.getElementById('page-subtitle').textContent = meta.sub;

  const container = document.getElementById('view-container');
  const needsDevice = viewName !== 'terminal' && viewName !== 'system';

  if (needsDevice && !state.serial) {
    container.innerHTML = `
      <div class="card empty-state">
        ${icon('smartphone', 36)}
        <h3 style="margin:6px 0 0">No Android device connected</h3>
        <p style="max-width:460px">Connect your phone via USB (with USB Debugging enabled) or pair wirelessly using Wireless Debugging.</p>
        <div class="flex mt-2">
          <button class="btn btn-primary" id="no-dev-refresh">${icon('refresh', 14)} Rescan Devices</button>
          <button class="btn" id="no-dev-wifi">${icon('wifi', 14)} Wireless Pair / Connect</button>
        </div>
      </div>
    `;
    container.querySelector('#no-dev-refresh').onclick = () => refreshDevices(true);
    container.querySelector('#no-dev-wifi').onclick = openWirelessModal;
    return;
  }

  Promise.resolve(meta.fn(container, ctx)).then((maybeCleanup) => {
    if (typeof maybeCleanup === 'function' && state.view === viewName) {
      state.cleanup = maybeCleanup;
    }
  });
}

function openWirelessModal() {
  openModal({
    title: 'Wireless ADB Pair & Connect',
    bodyHtml: `
      <p class="text-sm text-muted">On Android 11+, go to <strong>Developer Options → Wireless debugging</strong>.</p>
      <div class="mt-2">
        <label class="text-sm"><strong>1. Pair with pairing code</strong> (first time only)</label>
        <div class="toolbar mt-1">
          <input class="input input-sm mono grow" id="m-pair-addr" placeholder="192.168.1.2:37123" />
          <input class="input input-sm mono" id="m-pair-code" placeholder="123456" style="width:110px" />
          <button class="btn btn-primary btn-sm" id="m-pair-btn">Pair</button>
        </div>
      </div>
      <div class="mt-3">
        <label class="text-sm"><strong>2. Connect to device IP:Port</strong></label>
        <div class="toolbar mt-1">
          <input class="input input-sm mono grow" id="m-conn-addr" placeholder="192.168.1.2:5555" />
          <button class="btn btn-primary btn-sm" id="m-conn-btn">Connect</button>
        </div>
      </div>
      <pre class="console-output mt-3" id="m-wl-out" style="min-height:80px;max-height:140px">Status output will appear here...</pre>
    `,
    onMount: ({ bodyEl }) => {
      const out = bodyEl.querySelector('#m-wl-out');
      bodyEl.querySelector('#m-pair-btn').onclick = async () => {
        try {
          const r = await apiPost('/api/adb/pair', { address: bodyEl.querySelector('#m-pair-addr').value, code: bodyEl.querySelector('#m-pair-code').value });
          out.textContent = r.output || 'Paired successfully!';
          refreshDevices(true);
        } catch (err) { out.textContent = `ERROR: ${err.message}`; }
      };
      bodyEl.querySelector('#m-conn-btn').onclick = async () => {
        try {
          const r = await apiPost('/api/adb/connect', { address: bodyEl.querySelector('#m-conn-addr').value });
          out.textContent = r.output || 'Connected!';
          refreshDevices(true);
        } catch (err) { out.textContent = `ERROR: ${err.message}`; }
      };
    },
  });
}

function openQuickCmdModal() {
  openModal({
    title: 'Quick ADB Command (Ctrl+K)',
    bodyHtml: `
      <div class="toolbar">
        <input class="input mono grow" id="qc-input" placeholder="e.g. df -h  |  dumpsys battery  |  adb devices -l" autofocus />
        <button class="btn btn-primary" id="qc-run">Run</button>
      </div>
      <pre class="console-output mt-2" id="qc-out" style="min-height:180px;max-height:420px">Enter any adb or shell command above.</pre>
    `,
    footerHtml: `<button class="btn" id="qc-open-console">Open in Full Console</button><button class="btn" data-close-modal>Close</button>`,
    large: true,
    onMount: ({ bodyEl, footerEl, close }) => {
      const inp = bodyEl.querySelector('#qc-input');
      const out = bodyEl.querySelector('#qc-out');
      const run = async () => {
        const cmd = inp.value.trim();
        if (!cmd) return;
        out.textContent = 'Running...';
        try {
          const r = await apiPost('/api/command', { serial: state.serial || null, command: cmd, mode: 'auto' });
          out.textContent = (r.stdout + (r.stderr ? `\n[stderr]\n${r.stderr}` : '')).trim() || '(no output)';
        } catch (err) {
          out.textContent = `ERROR: ${err.message}`;
        }
      };
      bodyEl.querySelector('#qc-run').onclick = run;
      inp.onkeydown = (e) => { if (e.key === 'Enter') run(); };
      footerEl.querySelector('#qc-open-console').onclick = () => {
        const val = inp.value.trim();
        close();
        ctx.runInConsole(val);
      };
      setTimeout(() => inp.focus(), 40);
    },
  });
}

function init() {
  hydrateIcons();

  document.querySelectorAll('#main-nav .nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.getElementById('device-select').addEventListener('change', (e) => {
    state.serial = e.target.value;
    localStorage.setItem('adb_studio_serial', state.serial);
    updateDeviceUi();
    switchView(state.view);
  });

  document.getElementById('btn-refresh-devices').addEventListener('click', () => {
    refreshDevices(true);
    toast('Refreshed ADB devices', 'success', 1400);
  });

  document.getElementById('btn-wireless-modal').addEventListener('click', openWirelessModal);
  document.getElementById('btn-quick-cmd').addEventListener('click', openQuickCmdModal);
  document.getElementById('mobile-menu-btn').addEventListener('click', () => {
    document.querySelector('.sidebar').classList.toggle('open');
  });

  document.getElementById('modal-close').addEventListener('click', () => {
    document.getElementById('modal-backdrop').classList.add('hidden');
  });
  document.getElementById('modal-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') {
      document.getElementById('modal-backdrop').classList.add('hidden');
    }
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openQuickCmdModal();
    } else if (e.key === 'Escape') {
      document.getElementById('modal-backdrop').classList.add('hidden');
    }
  });

  checkHealth();
  refreshDevices(false).then(() => switchView('dashboard'));
}

init();

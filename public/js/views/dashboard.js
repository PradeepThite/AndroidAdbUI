import { apiGet, apiPost, escapeHtml, formatBytes, toast, openModal } from '../api.js';
import { icon } from '../icons.js';

export async function renderDashboard(container, ctx) {
  const serial = ctx.getSerial();
  container.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>Loading device overview...</p></div>`;

  let data;
  try {
    data = await apiGet('/api/device/overview', { serial });
  } catch (err) {
    container.innerHTML = `<div class="card"><p style="color:var(--rose)">Failed to load device overview: ${escapeHtml(err.message)}</p></div>`;
    return;
  }

  const { info, battery, memory, storage } = data;
  const storPct = storage ? storage.percent : 0;
  const storCls = storPct > 90 ? 'progress-danger' : storPct > 75 ? 'progress-warn' : '';
  const batPct = battery ? battery.level : 0;
  const memPct = memory ? memory.percent : 0;

  container.innerHTML = `
    <div class="grid grid-4">
      <div class="card stat-card">
        <div class="stat-label"><span>Internal Storage (/data)</span>${icon('hardDrive', 15)}</div>
        <div class="stat-value">${storage ? `${storPct}%` : '—'}</div>
        <div class="progress ${storCls}"><div style="width:${storPct}%"></div></div>
        <div class="stat-meta">${storage ? `${formatBytes(storage.usedBytes)} used · ${formatBytes(storage.availBytes)} free` : 'Unavailable'}</div>
      </div>

      <div class="card stat-card">
        <div class="stat-label"><span>Battery</span>${icon('battery', 15)}</div>
        <div class="stat-value">${battery ? `${batPct}%` : '—'}</div>
        <div class="progress ${batPct < 20 ? 'progress-danger' : ''}"><div style="width:${batPct}%"></div></div>
        <div class="stat-meta">${battery ? `${escapeHtml(battery.status)} · ${battery.temperatureC ?? '—'}°C · ${battery.voltageMv} mV` : 'Unavailable'}</div>
      </div>

      <div class="card stat-card">
        <div class="stat-label"><span>Memory (RAM)</span>${icon('cpu', 15)}</div>
        <div class="stat-value">${memory ? `${memPct}%` : '—'}</div>
        <div class="progress ${memPct > 85 ? 'progress-warn' : ''}"><div style="width:${memPct}%"></div></div>
        <div class="stat-meta">${memory ? `${formatBytes(memory.usedBytes)} / ${formatBytes(memory.totalBytes)}` : 'Unavailable'}</div>
      </div>

      <div class="card stat-card">
        <div class="stat-label"><span>Android OS</span>${icon('android', 15)}</div>
        <div class="stat-value">v${escapeHtml(info.androidVersion || '?')}</div>
        <div class="flex flex-wrap mt-1">
          <span class="badge badge-cyan">SDK ${escapeHtml(info.sdk || '?')}</span>
          <span class="badge badge-indigo">${escapeHtml(info.abi || 'arm64')}</span>
        </div>
        <div class="stat-meta mt-1">Patch: ${escapeHtml(info.securityPatch || 'Unknown')}</div>
      </div>
    </div>

    <div class="card mt-3">
      <div class="card-header">
        <div>
          <h3 class="card-title">${icon('zap', 15)} Quick Actions</h3>
          <div class="card-sub">One-click device navigation, capture, and maintenance commands</div>
        </div>
        <div class="flex">
          <button class="btn btn-sm" id="dash-go-storage">${icon('hardDrive', 14)} Storage Explorer</button>
          <button class="btn btn-sm" id="dash-go-files">${icon('folder', 14)} File Manager</button>
        </div>
      </div>
      <div class="action-grid">
        <button class="action-tile" data-key="26">${icon('power', 18)}<span>Power / Wake</span></button>
        <button class="action-tile" data-key="3">${icon('home', 18)}<span>Home</span></button>
        <button class="action-tile" data-key="4">${icon('back', 18)}<span>Back</span></button>
        <button class="action-tile" data-key="187">${icon('layout', 18)}<span>Recents</span></button>
        <button class="action-tile" data-key="24">${icon('plus', 18)}<span>Volume Up</span></button>
        <button class="action-tile" data-key="25">${icon('sliders', 18)}<span>Volume Down</span></button>
        <button class="action-tile" id="dash-screenshot">${icon('camera', 18)}<span>Screenshot</span></button>
        <button class="action-tile" id="dash-trim-cache">${icon('trash', 18)}<span>Trim Caches</span></button>
        <button class="action-tile" id="dash-wifi-on">${icon('wifi', 18)}<span>Enable Wi-Fi</span></button>
        <button class="action-tile danger" id="dash-reboot">${icon('refresh', 18)}<span>Reboot Device</span></button>
      </div>
    </div>

    <div class="grid grid-2 mt-3">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">${icon('smartphone', 15)} Device Identity &amp; Hardware</h3>
        </div>
        <div class="kv-grid">
          <div class="kv-row"><span class="kv-k">Model</span><span class="kv-v">${escapeHtml(info.marketName || info.model || 'Unknown')}</span></div>
          <div class="kv-row"><span class="kv-k">Manufacturer / Brand</span><span class="kv-v">${escapeHtml(info.manufacturer)} / ${escapeHtml(info.brand)}</span></div>
          <div class="kv-row"><span class="kv-k">Codename</span><span class="kv-v">${escapeHtml(info.device || '—')}</span></div>
          <div class="kv-row"><span class="kv-k">Hardware / SoC</span><span class="kv-v">${escapeHtml(info.soc || info.hardware || '—')}</span></div>
          <div class="kv-row"><span class="kv-k">Build ID</span><span class="kv-v">${escapeHtml(info.buildId || '—')}</span></div>
          <div class="kv-row"><span class="kv-k">Serial Number</span><span class="kv-v">${escapeHtml(info.serialNo || serial)}</span></div>
          <div class="kv-row"><span class="kv-k">Display Size</span><span class="kv-v">${escapeHtml(info.wmSize || '—')}</span></div>
          <div class="kv-row"><span class="kv-k">Display Density</span><span class="kv-v">${escapeHtml(info.wmDensity || '—')}</span></div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">${icon('wifi', 15)} Connection &amp; Runtime</h3>
        </div>
        <div class="kv-grid">
          <div class="kv-row"><span class="kv-k">ADB Transport</span><span class="kv-v">${escapeHtml(serial)}</span></div>
          <div class="kv-row"><span class="kv-k">IP Address(es)</span><span class="kv-v">${escapeHtml(info.ips.join(', ') || '—')}</span></div>
          <div class="kv-row"><span class="kv-k">Timezone</span><span class="kv-v">${escapeHtml(info.timezone || '—')}</span></div>
          <div class="kv-row"><span class="kv-k">Locale</span><span class="kv-v">${escapeHtml(info.locale || '—')}</span></div>
          <div class="kv-row"><span class="kv-k">Power Source</span><span class="kv-v">${battery ? [battery.acPowered && 'AC', battery.usbPowered && 'USB', battery.wirelessPowered && 'Wireless'].filter(Boolean).join(', ') || 'Battery' : '—'}</span></div>
          <div class="kv-row"><span class="kv-k">Battery Health</span><span class="kv-v">${battery ? `${escapeHtml(battery.health)} (${escapeHtml(battery.technology)})` : '—'}</span></div>
          <div class="kv-row" style="grid-column: 1 / -1"><span class="kv-k">Uptime</span><span class="kv-v">${escapeHtml(info.uptime || '—')}</span></div>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#dash-go-storage').onclick = () => ctx.navigate('storage');
  container.querySelector('#dash-go-files').onclick = () => ctx.navigate('files');

  container.querySelectorAll('[data-key]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await apiPost('/api/screen/input', { serial, type: 'keyevent', key: btn.dataset.key });
        toast(`Sent keyevent ${btn.dataset.key}`);
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  });

  container.querySelector('#dash-screenshot').onclick = () => {
    const imgUrl = `/api/screen/capture?serial=${encodeURIComponent(serial)}&t=${Date.now()}`;
    openModal({
      title: 'Device Screenshot',
      large: true,
      bodyHtml: `<div style="text-align:center"><img src="${imgUrl}" alt="Device screenshot" style="max-width:100%;max-height:68vh;border-radius:10px;border:1px solid var(--border)" /></div>`,
      footerHtml: `
        <a class="btn btn-primary" href="${imgUrl}" download="screenshot-${Date.now()}.png">${icon('download', 14)} Download PNG</a>
        <button class="btn" data-close-modal>Close</button>
      `,
    });
  };

  container.querySelector('#dash-trim-cache').onclick = async () => {
    try {
      await apiPost('/api/apps/action', { serial, action: 'trim-caches', packageName: '' });
      toast('Requested Android to trim app caches');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  container.querySelector('#dash-wifi-on').onclick = async () => {
    try {
      await apiPost('/api/network/toggle', { serial, target: 'wifi', enabled: true });
      toast('Wi-Fi enable command sent');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  container.querySelector('#dash-reboot').onclick = () => {
    openModal({
      title: 'Reboot Device',
      bodyHtml: `<p class="text-muted">Choose a reboot target for <strong>${escapeHtml(serial)}</strong>:</p>
        <div class="action-grid mt-2">
          <button class="action-tile" data-reboot="normal">${icon('refresh', 18)}<span>Normal</span></button>
          <button class="action-tile" data-reboot="recovery">${icon('sliders', 18)}<span>Recovery</span></button>
          <button class="action-tile" data-reboot="bootloader">${icon('terminal', 18)}<span>Bootloader</span></button>
          <button class="action-tile danger" data-reboot="shutdown">${icon('power', 18)}<span>Shutdown</span></button>
        </div>`,
      onMount: ({ bodyEl, close }) => {
        bodyEl.querySelectorAll('[data-reboot]').forEach((b) => {
          b.onclick = async () => {
            try {
              const r = await apiPost('/api/power', { serial, mode: b.dataset.reboot });
              toast(r.output);
              close();
            } catch (err) {
              toast(err.message, 'error');
            }
          };
        });
      },
    });
  };
}

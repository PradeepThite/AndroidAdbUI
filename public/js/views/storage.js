import { apiGet, apiPost, escapeHtml, formatBytes, toast, openModal } from '../api.js';
import { icon } from '../icons.js';

const COLORS = {
  apps: '#10b981',
  appData: '#22d3ee',
  appCache: '#f59e0b',
  videos: '#818cf8',
  photos: '#fb7185',
  audio: '#c084fc',
  downloads: '#60a5fa',
  other: '#94a3b8',
  free: '#1e293b',
};

function buildDonutSvg(segments, total) {
  const r = 78;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const arcs = segments
    .filter((s) => s.value > 0)
    .map((s) => {
      const frac = total > 0 ? s.value / total : 0;
      const dash = frac * c;
      const svg = `<circle cx="105" cy="105" r="${r}" fill="none" stroke="${s.color}" stroke-width="22" stroke-dasharray="${dash} ${c}" stroke-dashoffset="${-offset}" transform="rotate(-90 105 105)" />`;
      offset += dash;
      return svg;
    });
  return `<svg viewBox="0 0 210 210" width="210" height="210">
    <circle cx="105" cy="105" r="${r}" fill="none" stroke="rgba(148,163,184,0.12)" stroke-width="22" />
    ${arcs.join('')}
  </svg>`;
}

export async function renderStorage(container, ctx) {
  const serial = ctx.getSerial();
  container.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>Reading all storage partitions and diskstats...</p></div>`;

  let summary;
  try {
    summary = await apiGet('/api/storage/summary', { serial });
  } catch (err) {
    container.innerHTML = `<div class="card"><p style="color:var(--rose)">Failed to load storage data: ${escapeHtml(err.message)}</p></div>`;
    return;
  }

  const state = {
    tab: 'overview',
    partFilter: 'main', // 'main' | 'system' | 'all'
    pkgSearch: '',
    pkgSort: 'totalBytes',
    analyzePath: '/sdcard',
    analyzeData: null,
    largeFilesPath: '/sdcard',
    largeFilesMinMb: 25,
    largeFilesData: null,
  };

  const dataPart = summary.dataPartition || summary.emulatedPartition;
  const cats = summary.diskstats?.categories || {};
  const breakdownItems = [
    { key: 'videos', label: 'Videos', value: cats.videos || 0, color: COLORS.videos },
    { key: 'appData', label: 'App Data', value: cats.appData || 0, color: COLORS.appData },
    { key: 'apps', label: 'Apps (APKs)', value: cats.apps || 0, color: COLORS.apps },
    { key: 'appCache', label: 'App Cache', value: cats.appCache || 0, color: COLORS.appCache },
    { key: 'other', label: 'Other Files', value: cats.other || 0, color: COLORS.other },
    { key: 'photos', label: 'Photos', value: cats.photos || 0, color: COLORS.photos },
    { key: 'audio', label: 'Audio', value: cats.audio || 0, color: COLORS.audio },
    { key: 'downloads', label: 'Downloads', value: cats.downloads || 0, color: COLORS.downloads },
  ].filter((i) => i.value > 0);

  const catSum = breakdownItems.reduce((a, b) => a + b.value, 0);
  const donutTotal = Math.max(catSum + (dataPart?.availBytes || 0), 1);

  function renderShell() {
    const extVolumes = summary.storages.filter((s) => s !== 'emulated' && s !== 'self');
    container.innerHTML = `
      <div class="grid grid-4">
        <div class="card stat-card">
          <div class="stat-label"><span>Data Partition Total</span>${icon('hardDrive', 15)}</div>
          <div class="stat-value">${dataPart ? formatBytes(dataPart.totalBytes) : '—'}</div>
          <div class="stat-meta">${cats.systemReported ? `Nominal chip: ${Math.round(cats.systemReported / 1e9)} GB` : 'Primary user partition (/data)'}</div>
        </div>
        <div class="card stat-card">
          <div class="stat-label"><span>Used Space</span>${icon('package', 15)}</div>
          <div class="stat-value">${dataPart ? formatBytes(dataPart.usedBytes) : '—'}</div>
          <div class="progress ${dataPart?.percent > 90 ? 'progress-danger' : dataPart?.percent > 75 ? 'progress-warn' : ''}">
            <div style="width:${dataPart?.percent || 0}%"></div>
          </div>
          <div class="stat-meta">${dataPart ? `${dataPart.percent}% occupied` : ''}</div>
        </div>
        <div class="card stat-card">
          <div class="stat-label"><span>Available Space</span>${icon('info', 15)}</div>
          <div class="stat-value" style="color:var(--primary)">${dataPart ? formatBytes(dataPart.availBytes) : '—'}</div>
          <div class="stat-meta">${summary.diskstats?.fileBasedEncryption ? 'File-Based Encryption: ON' : 'Ready to use'}</div>
        </div>
        <div class="card stat-card">
          <div class="stat-label"><span>Total App Cache</span>${icon('trash', 15)}</div>
          <div class="stat-value" style="color:var(--amber)">${formatBytes(cats.appCache || 0)}</div>
          <div class="stat-meta">${summary.diskstats?.writeSpeedKbps ? `Write speed: ${(summary.diskstats.writeSpeedKbps / 1024).toFixed(1)} MB/s` : `${summary.diskstats?.latencyMs ?? '—'} ms latency`}</div>
        </div>
      </div>

      <div class="flex-between mt-3 mb-2">
        <div class="tabs" id="storage-tabs">
          <button class="tab ${state.tab === 'overview' ? 'active' : ''}" data-tab="overview">Breakdown &amp; Partitions</button>
          <button class="tab ${state.tab === 'apps' ? 'active' : ''}" data-tab="apps">Top Apps (${summary.diskstats?.packages?.length || 0})</button>
          <button class="tab ${state.tab === 'analyzer' ? 'active' : ''}" data-tab="analyzer">Folder Analyzer</button>
          <button class="tab ${state.tab === 'large' ? 'active' : ''}" data-tab="large">Largest Files</button>
        </div>
        <div class="flex">
          ${extVolumes.length ? `<span class="badge badge-cyan">External: ${escapeHtml(extVolumes.join(', '))}</span>` : ''}
          <button class="btn btn-amber btn-sm" id="st-trim-cache">${icon('trash', 13)} Trim All App Caches</button>
          <button class="btn btn-sm" id="st-refresh">${icon('refresh', 13)} Refresh</button>
        </div>
      </div>

      <div id="storage-tab-content"></div>
    `;

    container.querySelector('#st-refresh').onclick = () => renderStorage(container, ctx);
    container.querySelector('#st-trim-cache').onclick = async () => {
      try {
        await apiPost('/api/apps/action', { serial, action: 'trim-caches', packageName: '' });
        toast('Sent cache trim request to Android');
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    container.querySelectorAll('#storage-tabs .tab').forEach((btn) => {
      btn.onclick = () => {
        state.tab = btn.dataset.tab;
        renderShell();
      };
    });

    const slot = container.querySelector('#storage-tab-content');
    if (state.tab === 'overview') renderOverviewTab(slot);
    else if (state.tab === 'apps') renderAppsTab(slot);
    else if (state.tab === 'analyzer') renderAnalyzerTab(slot);
    else if (state.tab === 'large') renderLargeFilesTab(slot);
  }

  function renderOverviewTab(slot) {
    const filteredParts = summary.partitions.filter((p) => {
      if (state.partFilter === 'all') return true;
      if (state.partFilter === 'system') return p.category === 'system' || p.category === 'user';
      return p.category === 'user' || ['/', '/system', '/system_ext', '/product', '/vendor', '/vendor_dlkm', '/mnt/product/persist'].includes(p.mountpoint);
    });

    const donutSegments = [...breakdownItems, { label: 'Free', value: dataPart?.availBytes || 0, color: COLORS.free }];

    slot.innerHTML = `
      <div class="grid grid-storage-top">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Storage Breakdown</h3>
              <div class="card-sub">From Android <code>dumpsys diskstats</code></div>
            </div>
          </div>
          <div class="donut-wrap">
            <div class="donut-svg-box">
              ${buildDonutSvg(donutSegments, donutTotal)}
              <div class="donut-center">
                <div class="donut-center-val">${dataPart ? `${dataPart.percent}%` : '—'}</div>
                <div class="donut-center-lbl">Used</div>
              </div>
            </div>
            <div class="legend-list">
              ${breakdownItems
                .sort((a, b) => b.value - a.value)
                .map(
                  (item) => `<div class="legend-row">
                    <span class="legend-name"><span class="legend-swatch" style="background:${item.color}"></span>${escapeHtml(item.label)}</span>
                    <span class="legend-val">${formatBytes(item.value)}</span>
                  </div>`
                )
                .join('')}
              <div class="legend-row">
                <span class="legend-name"><span class="legend-swatch" style="background:${COLORS.free}"></span>Free Space</span>
                <span class="legend-val">${dataPart ? formatBytes(dataPart.availBytes) : '—'}</span>
              </div>
            </div>
          </div>
          ${cats.appCache > 0 && cats.appData > 0 ? `<div class="card-sub mt-2">Note: Android reports App Cache inside or alongside App Data depending on OS version.</div>` : ''}
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">All Mounted Partitions (${filteredParts.length})</h3>
              <div class="card-sub">Click any accessible mountpoint to open in File Manager</div>
            </div>
            <div class="tabs" id="part-filter">
              <button class="tab ${state.partFilter === 'main' ? 'active' : ''}" data-f="main">Main</button>
              <button class="tab ${state.partFilter === 'system' ? 'active' : ''}" data-f="system">System</button>
              <button class="tab ${state.partFilter === 'all' ? 'active' : ''}" data-f="all">All (${summary.partitions.length})</button>
            </div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Mountpoint</th>
                  <th>Filesystem</th>
                  <th class="num">Total</th>
                  <th class="num">Used</th>
                  <th class="num">Free</th>
                  <th style="width:130px">Usage</th>
                </tr>
              </thead>
              <tbody>
                ${filteredParts
                  .map(
                    (p) => `<tr class="clickable" data-mount="${escapeHtml(p.mountpoint)}">
                      <td class="mono" style="color:var(--cyan)">${escapeHtml(p.mountpoint)}${p.isExternal ? ' <span class="badge badge-indigo">SD</span>' : ''}</td>
                      <td class="mono text-muted">${escapeHtml(p.filesystem)}</td>
                      <td class="num">${formatBytes(p.totalBytes)}</td>
                      <td class="num">${formatBytes(p.usedBytes)}</td>
                      <td class="num" style="color:${p.availBytes > 0 ? 'var(--primary)' : 'var(--text-dim)'}">${formatBytes(p.availBytes)}</td>
                      <td>
                        <div class="flex" style="gap:6px">
                          <div class="progress ${p.percent > 95 ? 'progress-danger' : p.percent > 80 ? 'progress-warn' : ''}" style="margin:0;flex:1">
                            <div style="width:${p.percent}%"></div>
                          </div>
                          <span class="text-sm mono" style="width:34px;text-align:right">${p.percent}%</span>
                        </div>
                      </td>
                    </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="card mt-3">
        <div class="card-header">
          <div>
            <h3 class="card-title">Quick Storage Volumes</h3>
            <div class="card-sub">Jump straight into inspecting or analyzing common Android directories</div>
          </div>
        </div>
        <div class="flex flex-wrap">
          ${['/sdcard', '/sdcard/DCIM', '/sdcard/Download', '/sdcard/Movies', '/sdcard/Pictures', '/sdcard/Documents', '/sdcard/Music', '/sdcard/WhatsApp', '/sdcard/Android/media', '/data/local/tmp']
            .map((p) => `<button class="btn btn-sm" data-analyze-jump="${p}">${icon('folder', 13)} ${p}</button>`)
            .join('')}
        </div>
      </div>
    `;

    slot.querySelectorAll('#part-filter .tab').forEach((btn) => {
      btn.onclick = () => {
        state.partFilter = btn.dataset.f;
        renderOverviewTab(slot);
      };
    });

    slot.querySelectorAll('[data-mount]').forEach((row) => {
      row.onclick = () => {
        const m = row.dataset.mount;
        ctx.openFilesAt(m === '/storage/emulated' ? '/storage/emulated/0' : m);
      };
    });

    slot.querySelectorAll('[data-analyze-jump]').forEach((btn) => {
      btn.onclick = () => {
        state.analyzePath = btn.dataset.analyzeJump;
        state.analyzeData = null;
        state.tab = 'analyzer';
        renderShell();
      };
    });
  }

  function renderAppsTab(slot) {
    const pkgs = (summary.diskstats?.packages || []).slice();
    const q = state.pkgSearch.trim().toLowerCase();
    const filtered = pkgs
      .filter((p) => !q || p.packageName.toLowerCase().includes(q))
      .sort((a, b) => b[state.pkgSort] - a[state.pkgSort])
      .slice(0, 120);

    const maxTotal = Math.max(filtered[0]?.totalBytes || 1, 1);

    slot.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Storage Usage by App</h3>
            <div class="card-sub">Showing top ${filtered.length} of ${pkgs.length} packages sorted by <strong>${escapeHtml(state.pkgSort)}</strong></div>
          </div>
          <div class="toolbar">
            <input class="input input-sm" id="st-pkg-search" placeholder="Search package..." value="${escapeHtml(state.pkgSearch)}" />
            <select class="select select-sm" id="st-pkg-sort">
              <option value="totalBytes" ${state.pkgSort === 'totalBytes' ? 'selected' : ''}>Sort: Total</option>
              <option value="appBytes" ${state.pkgSort === 'appBytes' ? 'selected' : ''}>Sort: APK Size</option>
              <option value="dataBytes" ${state.pkgSort === 'dataBytes' ? 'selected' : ''}>Sort: Data</option>
              <option value="cacheBytes" ${state.pkgSort === 'cacheBytes' ? 'selected' : ''}>Sort: Cache</option>
            </select>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Package</th>
                <th class="num">APK</th>
                <th class="num">Data</th>
                <th class="num">Cache</th>
                <th class="num">Total</th>
                <th style="width:140px">Share</th>
                <th class="num">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filtered
                .map(
                  (p) => `<tr>
                    <td class="mono">${escapeHtml(p.packageName)}</td>
                    <td class="num text-muted">${formatBytes(p.appBytes)}</td>
                    <td class="num" style="color:var(--cyan)">${formatBytes(p.dataBytes)}</td>
                    <td class="num" style="color:var(--amber)">${formatBytes(p.cacheBytes)}</td>
                    <td class="num"><strong>${formatBytes(p.totalBytes)}</strong></td>
                    <td>
                      <div class="stacked-bar" style="height:8px">
                        <div class="stacked-seg" style="width:${(p.appBytes / maxTotal) * 100}%;background:${COLORS.apps}" title="App"></div>
                        <div class="stacked-seg" style="width:${(p.dataBytes / maxTotal) * 100}%;background:${COLORS.appData}" title="Data"></div>
                      </div>
                    </td>
                    <td class="num">
                      <button class="btn btn-xs" data-app-info="${escapeHtml(p.packageName)}" title="Open App Info on phone">Info</button>
                      <button class="btn btn-xs" data-app-inspect="${escapeHtml(p.packageName)}" title="Inspect dumpsys">Inspect</button>
                      <button class="btn btn-xs btn-danger" data-app-clear="${escapeHtml(p.packageName)}" title="Clear ALL app data & cache">Clear</button>
                    </td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    slot.querySelector('#st-pkg-search').oninput = (e) => {
      state.pkgSearch = e.target.value;
      renderAppsTab(slot);
      const inp = slot.querySelector('#st-pkg-search');
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    };
    slot.querySelector('#st-pkg-sort').onchange = (e) => {
      state.pkgSort = e.target.value;
      renderAppsTab(slot);
    };
    slot.querySelectorAll('[data-app-info]').forEach((b) => {
      b.onclick = async () => {
        try {
          await apiPost('/api/apps/action', { serial, packageName: b.dataset.appInfo, action: 'app-info' });
          toast(`Opened App Info for ${b.dataset.appInfo}`);
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    });
    slot.querySelectorAll('[data-app-inspect]').forEach((b) => {
      b.onclick = async () => {
        try {
          const r = await apiGet('/api/apps/inspect', { serial, package: b.dataset.appInspect });
          openModal({
            title: `Package Info: ${b.dataset.appInspect}`,
            large: true,
            bodyHtml: `<pre class="console-output" style="max-height:65vh">${escapeHtml(r.output)}</pre>`,
          });
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    });
    slot.querySelectorAll('[data-app-clear]').forEach((b) => {
      b.onclick = () => {
        const pkg = b.dataset.appClear;
        openModal({
          title: 'Clear App Data',
          bodyHtml: `<p>This will permanently wipe <strong>all data and cache</strong> for <code class="mono">${escapeHtml(pkg)}</code> (like a fresh install).</p>`,
          footerHtml: `<button class="btn" data-close-modal>Cancel</button><button class="btn btn-danger" id="confirm-clear">Clear Data</button>`,
          onMount: ({ footerEl, close }) => {
            footerEl.querySelector('#confirm-clear').onclick = async () => {
              try {
                const r = await apiPost('/api/apps/action', { serial, packageName: pkg, action: 'clear' });
                toast(r.output || `Cleared ${pkg}`);
                close();
              } catch (err) {
                toast(err.message, 'error');
              }
            };
          },
        });
      };
    });
  }

  async function renderAnalyzerTab(slot) {
    slot.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Folder Size Analyzer (<code>du -sk</code>)</h3>
            <div class="card-sub">Drill down into any directory to see what consumes the most storage</div>
          </div>
          <div class="toolbar">
            <input class="input input-sm mono" id="az-path" value="${escapeHtml(state.analyzePath)}" style="min-width:260px" />
            <button class="btn btn-primary btn-sm" id="az-scan">${icon('search', 13)} Scan Folder</button>
            <button class="btn btn-sm" id="az-up">Up One Level</button>
            <button class="btn btn-sm" id="az-open-fm">${icon('folder', 13)} Open in Files</button>
          </div>
        </div>
        <div id="az-results"></div>
      </div>
    `;

    const resBox = slot.querySelector('#az-results');
    const scan = async (target) => {
      state.analyzePath = target;
      slot.querySelector('#az-path').value = target;
      resBox.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>Scanning <code>${escapeHtml(target)}</code>... large directories can take 10–30s.</p></div>`;
      try {
        state.analyzeData = await apiGet('/api/storage/analyze', { serial, path: target });
        drawResults();
      } catch (err) {
        resBox.innerHTML = `<p style="color:var(--rose)">Scan failed: ${escapeHtml(err.message)}</p>`;
      }
    };

    const drawResults = () => {
      const d = state.analyzeData;
      if (!d || !d.items.length) {
        resBox.innerHTML = `<div class="empty-state"><p>No accessible items or empty directory.</p></div>`;
        return;
      }
      const total = Math.max(d.totalScannedBytes, 1);
      resBox.innerHTML = `
        <div class="text-sm text-muted mb-2">Total scanned inside <code class="mono">${escapeHtml(d.path)}</code>: <strong>${formatBytes(d.totalScannedBytes)}</strong> (${d.items.length} entries)</div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Type</th>
                <th class="num">Size</th>
                <th style="width:180px">Share</th>
                <th class="num">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${d.items
                .map((it) => {
                  const pct = ((it.bytes / total) * 100).toFixed(1);
                  return `<tr class="${it.type === 'dir' ? 'clickable' : ''}" data-item-path="${escapeHtml(it.path)}" data-item-type="${it.type}">
                    <td class="mono">${it.type === 'dir' ? icon('folder', 13) : icon('file', 13)} ${escapeHtml(it.name)}</td>
                    <td><span class="badge ${it.type === 'dir' ? 'badge-cyan' : 'badge-muted'}">${it.type}</span></td>
                    <td class="num"><strong>${formatBytes(it.bytes)}</strong></td>
                    <td>
                      <div class="flex" style="gap:6px">
                        <div class="progress" style="margin:0;flex:1"><div style="width:${pct}%"></div></div>
                        <span class="text-sm mono" style="width:44px;text-align:right">${pct}%</span>
                      </div>
                    </td>
                    <td class="num">
                      <button class="btn btn-xs" data-fm-open="${escapeHtml(it.path)}" data-fm-type="${it.type}">Browse</button>
                      ${it.type === 'file' ? `<a class="btn btn-xs" href="/api/files/download?serial=${encodeURIComponent(serial)}&path=${encodeURIComponent(it.path)}">${icon('download', 12)}</a>` : ''}
                    </td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `;

      resBox.querySelectorAll('tr[data-item-type="dir"]').forEach((tr) => {
        tr.onclick = (e) => {
          if (e.target.closest('button,a')) return;
          scan(tr.dataset.itemPath);
        };
      });
      resBox.querySelectorAll('[data-fm-open]').forEach((b) => {
        b.onclick = () => {
          const p = b.dataset.fmOpen;
          const dir = b.dataset.fmType === 'dir' ? p : p.split('/').slice(0, -1).join('/') || '/';
          ctx.openFilesAt(dir);
        };
      });
    };

    slot.querySelector('#az-scan').onclick = () => scan(slot.querySelector('#az-path').value.trim() || '/sdcard');
    slot.querySelector('#az-path').onkeydown = (e) => {
      if (e.key === 'Enter') scan(e.target.value.trim() || '/sdcard');
    };
    slot.querySelector('#az-up').onclick = () => {
      const parent = state.analyzePath.replace(/\/+$/, '').split('/').slice(0, -1).join('/') || '/';
      scan(parent);
    };
    slot.querySelector('#az-open-fm').onclick = () => ctx.openFilesAt(state.analyzePath);

    if (state.analyzeData) drawResults();
    else scan(state.analyzePath);
  }

  function renderLargeFilesTab(slot) {
    slot.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Largest Files Finder</h3>
            <div class="card-sub">Find big videos, APKs, archives, and backups hogging space</div>
          </div>
          <div class="toolbar">
            <input class="input input-sm mono" id="lf-path" value="${escapeHtml(state.largeFilesPath)}" style="min-width:210px" />
            <select class="select select-sm" id="lf-min">
              <option value="5" ${state.largeFilesMinMb === 5 ? 'selected' : ''}>Min 5 MB</option>
              <option value="25" ${state.largeFilesMinMb === 25 ? 'selected' : ''}>Min 25 MB</option>
              <option value="50" ${state.largeFilesMinMb === 50 ? 'selected' : ''}>Min 50 MB</option>
              <option value="100" ${state.largeFilesMinMb === 100 ? 'selected' : ''}>Min 100 MB</option>
              <option value="250" ${state.largeFilesMinMb === 250 ? 'selected' : ''}>Min 250 MB</option>
            </select>
            <button class="btn btn-primary btn-sm" id="lf-scan">${icon('search', 13)} Find Large Files</button>
          </div>
        </div>
        <div id="lf-results"><div class="empty-state"><p>Click <strong>Find Large Files</strong> to scan <code>${escapeHtml(state.largeFilesPath)}</code>.</p></div></div>
      </div>
    `;

    const resBox = slot.querySelector('#lf-results');
    const draw = () => {
      const files = state.largeFilesData?.files || [];
      if (!files.length) {
        resBox.innerHTML = `<div class="empty-state"><p>No files found larger than ${state.largeFilesMinMb} MB under <code>${escapeHtml(state.largeFilesPath)}</code>.</p></div>`;
        return;
      }
      resBox.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>File</th><th>Path</th><th class="num">Size</th><th class="num">Actions</th></tr>
            </thead>
            <tbody>
              ${files
                .map(
                  (f) => `<tr>
                    <td class="mono"><strong>${escapeHtml(f.name)}</strong></td>
                    <td class="mono text-muted truncate" title="${escapeHtml(f.path)}">${escapeHtml(f.path)}</td>
                    <td class="num" style="color:var(--amber)"><strong>${formatBytes(f.bytes)}</strong></td>
                    <td class="num">
                      <a class="btn btn-xs" href="/api/files/download?serial=${encodeURIComponent(serial)}&path=${encodeURIComponent(f.path)}">${icon('download', 12)} Pull</a>
                      <button class="btn btn-xs btn-danger" data-del="${escapeHtml(f.path)}">${icon('trash', 12)}</button>
                    </td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;
      resBox.querySelectorAll('[data-del]').forEach((b) => {
        b.onclick = () => {
          const fp = b.dataset.del;
          openModal({
            title: 'Delete File',
            bodyHtml: `<p>Permanently delete <code class="mono">${escapeHtml(fp)}</code> from your phone?</p>`,
            footerHtml: `<button class="btn" data-close-modal>Cancel</button><button class="btn btn-danger" id="cf-del">Delete</button>`,
            onMount: ({ footerEl, close }) => {
              footerEl.querySelector('#cf-del').onclick = async () => {
                try {
                  await apiPost('/api/files/delete', { serial, path: fp });
                  toast(`Deleted ${fp}`);
                  state.largeFilesData.files = state.largeFilesData.files.filter((x) => x.path !== fp);
                  draw();
                  close();
                } catch (err) {
                  toast(err.message, 'error');
                }
              };
            },
          });
        };
      });
    };

    slot.querySelector('#lf-scan').onclick = async () => {
      state.largeFilesPath = slot.querySelector('#lf-path').value.trim() || '/sdcard';
      state.largeFilesMinMb = Number(slot.querySelector('#lf-min').value) || 25;
      resBox.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>Searching for files &gt; ${state.largeFilesMinMb} MB...</p></div>`;
      try {
        state.largeFilesData = await apiGet('/api/storage/large-files', {
          serial,
          path: state.largeFilesPath,
          minMb: state.largeFilesMinMb,
          limit: 100,
        });
        draw();
      } catch (err) {
        resBox.innerHTML = `<p style="color:var(--rose)">${escapeHtml(err.message)}</p>`;
      }
    };

    if (state.largeFilesData) draw();
  }

  renderShell();
}

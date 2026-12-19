import { apiGet, apiPost, api, escapeHtml, formatBytes, toast, openModal } from '../api.js';
import { icon } from '../icons.js';

const COMMON_PERMISSIONS = [
  'android.permission.CAMERA',
  'android.permission.RECORD_AUDIO',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.READ_CONTACTS',
  'android.permission.READ_SMS',
  'android.permission.READ_PHONE_STATE',
];

export async function renderApps(container, ctx) {
  const serial = ctx.getSerial();
  container.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>Loading installed packages...</p></div>`;

  let data;
  try {
    data = await apiGet('/api/apps/list', { serial });
  } catch (err) {
    container.innerHTML = `<div class="card"><p style="color:var(--rose)">${escapeHtml(err.message)}</p></div>`;
    return;
  }

  const state = { filter: 'user', search: '' };

  async function installApk(file) {
    if (!file) return;
    toast(`Installing ${file.name} (${formatBytes(file.size)})...`, 'success', 2500);
    try {
      const url = `/api/apps/install?serial=${encodeURIComponent(serial)}&name=${encodeURIComponent(file.name)}`;
      const res = await api(url, { method: 'POST', body: file });
      toast(res.output || `Installed ${file.name}`);
      renderApps(container, ctx);
    } catch (err) {
      toast(`Install failed: ${err.message}`, 'error', 5000);
    }
  }

  function render() {
    const q = state.search.trim().toLowerCase();
    const list = data.packages.filter((p) => {
      if (state.filter === 'user' && p.isSystem) return false;
      if (state.filter === 'system' && !p.isSystem) return false;
      if (state.filter === 'disabled' && !p.isDisabled) return false;
      if (q && !p.packageName.toLowerCase().includes(q)) return false;
      return true;
    });

    container.innerHTML = `
      <div class="card mb-2">
        <div class="flex-between">
          <div class="tabs" id="app-tabs">
            <button class="tab ${state.filter === 'user' ? 'active' : ''}" data-f="user">User Apps (${data.counts.user})</button>
            <button class="tab ${state.filter === 'system' ? 'active' : ''}" data-f="system">System (${data.counts.system})</button>
            <button class="tab ${state.filter === 'disabled' ? 'active' : ''}" data-f="disabled">Disabled (${data.counts.disabled})</button>
            <button class="tab ${state.filter === 'all' ? 'active' : ''}" data-f="all">All (${data.counts.total})</button>
          </div>
          <div class="toolbar">
            <input class="input input-sm" id="app-search" placeholder="Search package name..." value="${escapeHtml(state.search)}" style="width:220px" />
            <button class="btn btn-primary btn-sm" id="app-install-btn">${icon('upload', 13)} Install APK</button>
            <input type="file" id="app-apk-input" accept=".apk" class="hidden" />
            <button class="btn btn-sm" id="app-refresh">${icon('refresh', 13)}</button>
          </div>
        </div>
        <div class="dropzone mt-2" id="apk-dropzone">Drop an <strong>.apk</strong> file here to sideload via <code>adb install -r</code></div>
      </div>

      <div class="card">
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Package Name</th>
                <th>Type</th>
                <th class="num">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .slice(0, 300)
                .map(
                  (p) => `<tr>
                    <td class="mono">${escapeHtml(p.packageName)}</td>
                    <td>
                      <span class="badge ${p.isSystem ? 'badge-muted' : 'badge-green'}">${p.isSystem ? 'System' : 'User'}</span>
                      ${p.isDisabled ? '<span class="badge badge-amber">Disabled</span>' : ''}
                    </td>
                    <td class="num">
                      <button class="btn btn-xs btn-primary" data-act="launch" data-pkg="${escapeHtml(p.packageName)}" title="Launch">${icon('play', 12)}</button>
                      <button class="btn btn-xs" data-act="force-stop" data-pkg="${escapeHtml(p.packageName)}" title="Force Stop">Stop</button>
                      <button class="btn btn-xs" data-act="${p.isDisabled ? 'enable' : 'disable'}" data-pkg="${escapeHtml(p.packageName)}">${p.isDisabled ? 'Enable' : 'Disable'}</button>
                      <button class="btn btn-xs" data-act="app-info" data-pkg="${escapeHtml(p.packageName)}">Info</button>
                      <button class="btn btn-xs" data-perm="${escapeHtml(p.packageName)}">Perms</button>
                      <button class="btn btn-xs" data-inspect="${escapeHtml(p.packageName)}">Dump</button>
                      <a class="btn btn-xs" href="/api/apps/export?serial=${encodeURIComponent(serial)}&package=${encodeURIComponent(p.packageName)}" title="Export APK">${icon('download', 12)}</a>
                      <button class="btn btn-xs btn-amber" data-act="clear" data-pkg="${escapeHtml(p.packageName)}">Clear</button>
                      <button class="btn btn-xs btn-danger" data-uninstall="${escapeHtml(p.packageName)}" title="Uninstall">${icon('trash', 12)}</button>
                    </td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
          ${list.length > 300 ? `<p class="text-sm text-dim mt-2">Showing first 300 of ${list.length} matching packages. Refine search to see more.</p>` : ''}
        </div>
      </div>
    `;

    container.querySelectorAll('#app-tabs .tab').forEach((b) => {
      b.onclick = () => { state.filter = b.dataset.f; render(); };
    });
    container.querySelector('#app-search').oninput = (e) => {
      state.search = e.target.value;
      render();
      const inp = container.querySelector('#app-search');
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    };
    container.querySelector('#app-refresh').onclick = () => renderApps(container, ctx);

    const apkInp = container.querySelector('#app-apk-input');
    container.querySelector('#app-install-btn').onclick = () => apkInp.click();
    apkInp.onchange = () => installApk(apkInp.files[0]);

    const dz = container.querySelector('#apk-dropzone');
    dz.onclick = () => apkInp.click();
    dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('dragover'); };
    dz.ondragleave = () => dz.classList.remove('dragover');
    dz.ondrop = (e) => {
      e.preventDefault();
      dz.classList.remove('dragover');
      installApk(e.dataTransfer.files[0]);
    };

    container.querySelectorAll('[data-act]').forEach((b) => {
      b.onclick = async () => {
        const pkg = b.dataset.pkg;
        const action = b.dataset.act;
        if (action === 'clear' && !confirm(`Clear all data and cache for ${pkg}?`)) return;
        try {
          const r = await apiPost('/api/apps/action', { serial, packageName: pkg, action });
          toast(r.output || `${action} executed for ${pkg}`);
          if (action === 'disable' || action === 'enable') renderApps(container, ctx);
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    });

    container.querySelectorAll('[data-uninstall]').forEach((b) => {
      b.onclick = () => {
        const pkg = b.dataset.uninstall;
        openModal({
          title: `Uninstall ${pkg}`,
          bodyHtml: `<p>Select uninstall mode for <code class="mono">${escapeHtml(pkg)}</code>:</p>`,
          footerHtml: `
            <button class="btn" data-close-modal>Cancel</button>
            <button class="btn btn-amber" id="u-keep">Keep Data (-k --user 0)</button>
            <button class="btn btn-danger" id="u-full">Full Uninstall</button>
          `,
          onMount: ({ footerEl, close }) => {
            footerEl.querySelector('#u-keep').onclick = async () => {
              try {
                const r = await apiPost('/api/apps/action', { serial, packageName: pkg, action: 'uninstall', keepData: true });
                toast(r.output || `Removed ${pkg}`);
                close();
                renderApps(container, ctx);
              } catch (err) {
                toast(err.message, 'error');
              }
            };
            footerEl.querySelector('#u-full').onclick = async () => {
              try {
                const r = await apiPost('/api/apps/action', { serial, packageName: pkg, action: 'uninstall', keepData: false });
                toast(r.output || `Uninstalled ${pkg}`);
                close();
                renderApps(container, ctx);
              } catch (err) {
                toast(err.message, 'error');
              }
            };
          },
        });
      };
    });

    container.querySelectorAll('[data-inspect]').forEach((b) => {
      b.onclick = async () => {
        try {
          const r = await apiGet('/api/apps/inspect', { serial, package: b.dataset.inspect });
          openModal({
            title: `dumpsys package ${b.dataset.inspect}`,
            large: true,
            bodyHtml: `<pre class="console-output" style="max-height:65vh">${escapeHtml(r.output)}</pre>`,
          });
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    });

    container.querySelectorAll('[data-perm]').forEach((b) => {
      b.onclick = () => {
        const pkg = b.dataset.perm;
        openModal({
          title: `Permissions: ${pkg}`,
          bodyHtml: `
            <p class="text-sm text-muted">Grant or revoke runtime permissions via <code>pm grant / pm revoke</code>.</p>
            <div class="toolbar mt-2">
              <input class="input grow mono" id="perm-custom" placeholder="android.permission.CAMERA" list="perm-list" />
              <datalist id="perm-list">${COMMON_PERMISSIONS.map((x) => `<option value="${x}">`).join('')}</datalist>
              <button class="btn btn-primary btn-sm" id="perm-grant">Grant</button>
              <button class="btn btn-danger btn-sm" id="perm-revoke">Revoke</button>
            </div>
            <div class="mt-3">
              ${COMMON_PERMISSIONS.map(
                (perm) => `<div class="flex-between" style="padding:5px 0;border-bottom:1px solid rgba(148,163,184,0.08)">
                  <span class="mono text-sm">${perm.replace('android.permission.', '')}</span>
                  <div class="flex">
                    <button class="btn btn-xs" data-pm-mode="grant" data-pm="${perm}">Grant</button>
                    <button class="btn btn-xs btn-danger" data-pm-mode="revoke" data-pm="${perm}">Revoke</button>
                  </div>
                </div>`
              ).join('')}
            </div>`,
          onMount: ({ bodyEl }) => {
            const run = async (permission, mode) => {
              try {
                const r = await apiPost('/api/apps/permission', { serial, packageName: pkg, permission, mode });
                toast(r.output || `${mode} ${permission}`);
              } catch (err) {
                toast(err.message, 'error');
              }
            };
            bodyEl.querySelector('#perm-grant').onclick = () => run(bodyEl.querySelector('#perm-custom').value.trim(), 'grant');
            bodyEl.querySelector('#perm-revoke').onclick = () => run(bodyEl.querySelector('#perm-custom').value.trim(), 'revoke');
            bodyEl.querySelectorAll('[data-pm]').forEach((x) => {
              x.onclick = () => run(x.dataset.pm, x.dataset.pmMode);
            });
          },
        });
      };
    });
  }

  render();
}

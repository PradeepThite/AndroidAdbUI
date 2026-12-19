import { apiGet, apiPost, escapeHtml, toast, copyText } from '../api.js';
import { icon } from '../icons.js';

const DUMPSYS_SERVICES = [
  'battery', 'meminfo', 'cpuinfo', 'diskstats', 'storage', 'wifi',
  'netstats', 'display', 'window', 'activity', 'power', 'usb',
  'thermalservice', 'telephony.registry', 'notification', 'bluetooth_manager',
];

export async function renderSystem(container, ctx) {
  const serial = ctx.getSerial();
  let tab = 'network';

  function renderShell() {
    container.innerHTML = `
      <div class="tabs mb-3" id="sys-tabs">
        <button class="tab ${tab === 'network' ? 'active' : ''}" data-t="network">Wireless, Network &amp; Ports</button>
        <button class="tab ${tab === 'settings' ? 'active' : ''}" data-t="settings">Settings &amp; Props</button>
        <button class="tab ${tab === 'am' ? 'active' : ''}" data-t="am">Intents &amp; Battery Sim</button>
        <button class="tab ${tab === 'dumpsys' ? 'active' : ''}" data-t="dumpsys">Dumpsys &amp; Power</button>
      </div>
      <div id="sys-content"></div>
    `;
    container.querySelectorAll('#sys-tabs .tab').forEach((b) => {
      b.onclick = () => { tab = b.dataset.t; renderShell(); };
    });
    const slot = container.querySelector('#sys-content');
    if (tab === 'network') renderNetworkTab(slot);
    else if (tab === 'settings') renderSettingsTab(slot);
    else if (tab === 'am') renderAmTab(slot);
    else if (tab === 'dumpsys') renderDumpsysTab(slot);
  }

  async function renderNetworkTab(slot) {
    slot.innerHTML = `<div class="empty-state"><div class="spinner"></div></div>`;
    const [net, fwds] = await Promise.allSettled([
      apiGet('/api/network', { serial }),
      apiGet('/api/forwards', { serial }),
    ]);
    const netData = net.status === 'fulfilled' ? net.value : { ipAddr: '', wifi: '', dns: '' };
    const fwdData = fwds.status === 'fulfilled' ? fwds.value : { forwards: [], reverses: [] };

    slot.innerHTML = `
      <div class="grid grid-2">
        <div class="card">
          <div class="card-header"><h3 class="card-title">${icon('wifi', 15)} Wireless ADB &amp; Server</h3></div>
          <div class="toolbar mb-2">
            <input class="input input-sm mono grow" id="wl-pair-addr" placeholder="Pair IP:Port (e.g. 192.168.1.2:37123)" />
            <input class="input input-sm mono" id="wl-pair-code" placeholder="6-digit code" style="width:120px" />
            <button class="btn btn-primary btn-sm" id="wl-pair-btn">Pair</button>
          </div>
          <div class="toolbar mb-2">
            <input class="input input-sm mono grow" id="wl-conn-addr" placeholder="Connect IP:Port (e.g. 192.168.1.2:5555)" />
            <button class="btn btn-primary btn-sm" id="wl-conn-btn">Connect</button>
            <button class="btn btn-sm" id="wl-disc-btn">Disconnect</button>
          </div>
          <div class="flex flex-wrap mt-2">
            <button class="btn btn-sm" id="wl-tcpip">Enable TCP/IP :5555</button>
            <button class="btn btn-sm" id="adb-restart">Restart ADB Server</button>
            <button class="btn btn-danger btn-sm" id="adb-kill">Kill ADB Server</button>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h3 class="card-title">Radio &amp; Connectivity Toggles</h3></div>
          <div class="grid grid-2">
            <div class="flex-between"><span>Wi-Fi</span><div class="flex"><button class="btn btn-xs btn-primary" data-net="wifi" data-on="1">ON</button><button class="btn btn-xs" data-net="wifi" data-on="0">OFF</button></div></div>
            <div class="flex-between"><span>Mobile Data</span><div class="flex"><button class="btn btn-xs btn-primary" data-net="data" data-on="1">ON</button><button class="btn btn-xs" data-net="data" data-on="0">OFF</button></div></div>
            <div class="flex-between"><span>Bluetooth</span><div class="flex"><button class="btn btn-xs btn-primary" data-net="bluetooth" data-on="1">ON</button><button class="btn btn-xs" data-net="bluetooth" data-on="0">OFF</button></div></div>
            <div class="flex-between"><span>Airplane Mode</span><div class="flex"><button class="btn btn-xs btn-amber" data-net="airplane" data-on="1">ON</button><button class="btn btn-xs" data-net="airplane" data-on="0">OFF</button></div></div>
          </div>
          <pre class="console-output mt-3" style="min-height:110px;max-height:160px">${escapeHtml(netData.wifi || 'No Wi-Fi summary available')}</pre>
        </div>
      </div>

      <div class="card mt-3">
        <div class="card-header"><h3 class="card-title">${icon('link', 15)} Port Forwarding &amp; Reverse Tunnels</h3></div>
        <div class="toolbar mb-2">
          <select class="select select-sm" id="pf-kind">
            <option value="forward">adb forward (PC → Phone)</option>
            <option value="reverse">adb reverse (Phone → PC)</option>
          </select>
          <input class="input input-sm mono" id="pf-local" placeholder="tcp:8080" style="width:140px" />
          <input class="input input-sm mono" id="pf-remote" placeholder="tcp:8080" style="width:140px" />
          <button class="btn btn-primary btn-sm" id="pf-add">Add Rule</button>
          <button class="btn btn-danger btn-sm" id="pf-clear-all">Remove All</button>
        </div>
        <div class="grid grid-2">
          <div>
            <div class="text-sm text-muted mb-1">Active Forwards (${fwdData.forwards.length})</div>
            ${fwdData.forwards.map((f) => `<div class="mono text-sm">${escapeHtml(f.local)} → ${escapeHtml(f.remote)}</div>`).join('') || '<span class="text-dim text-sm">None</span>'}
          </div>
          <div>
            <div class="text-sm text-muted mb-1">Active Reverses (${fwdData.reverses.length})</div>
            ${fwdData.reverses.map((f) => `<div class="mono text-sm">${escapeHtml(f.local)} → ${escapeHtml(f.remote)}</div>`).join('') || '<span class="text-dim text-sm">None</span>'}
          </div>
        </div>
      </div>

      <div class="card mt-3">
        <div class="card-header"><h3 class="card-title">Network Interfaces (<code>ip addr</code>)</h3></div>
        <pre class="console-output" style="max-height:240px">${escapeHtml(netData.ipAddr || 'Unavailable')}</pre>
      </div>
    `;

    slot.querySelector('#wl-pair-btn').onclick = async () => {
      try {
        const r = await apiPost('/api/adb/pair', { address: slot.querySelector('#wl-pair-addr').value, code: slot.querySelector('#wl-pair-code').value });
        toast(r.output || 'Paired!');
        ctx.refreshDevices();
      } catch (err) { toast(err.message, 'error'); }
    };
    slot.querySelector('#wl-conn-btn').onclick = async () => {
      try {
        const r = await apiPost('/api/adb/connect', { address: slot.querySelector('#wl-conn-addr').value });
        toast(r.output || 'Connected!');
        ctx.refreshDevices();
      } catch (err) { toast(err.message, 'error'); }
    };
    slot.querySelector('#wl-disc-btn').onclick = async () => {
      try {
        const r = await apiPost('/api/adb/disconnect', { address: slot.querySelector('#wl-conn-addr').value.trim() || undefined });
        toast(r.output || 'Disconnected');
        ctx.refreshDevices();
      } catch (err) { toast(err.message, 'error'); }
    };
    slot.querySelector('#wl-tcpip').onclick = async () => {
      try {
        const r = await apiPost('/api/adb/tcpip', { serial, port: 5555 });
        toast(r.output || 'TCP/IP mode enabled on port 5555');
      } catch (err) { toast(err.message, 'error'); }
    };
    slot.querySelector('#adb-restart').onclick = async () => {
      try { const r = await apiPost('/api/adb/server', { action: 'restart' }); toast(r.output); ctx.refreshDevices(); }
      catch (err) { toast(err.message, 'error'); }
    };
    slot.querySelector('#adb-kill').onclick = async () => {
      try { const r = await apiPost('/api/adb/server', { action: 'kill' }); toast(r.output); ctx.refreshDevices(); }
      catch (err) { toast(err.message, 'error'); }
    };
    slot.querySelectorAll('[data-net]').forEach((b) => {
      b.onclick = async () => {
        try {
          const r = await apiPost('/api/network/toggle', { serial, target: b.dataset.net, enabled: b.dataset.on === '1' });
          toast(r.output);
        } catch (err) { toast(err.message, 'error'); }
      };
    });
    slot.querySelector('#pf-add').onclick = async () => {
      try {
        await apiPost('/api/forwards', {
          serial, action: 'add',
          kind: slot.querySelector('#pf-kind').value,
          local: slot.querySelector('#pf-local').value,
          remote: slot.querySelector('#pf-remote').value,
        });
        toast('Forward rule added');
        renderNetworkTab(slot);
      } catch (err) { toast(err.message, 'error'); }
    };
    slot.querySelector('#pf-clear-all').onclick = async () => {
      try {
        await apiPost('/api/forwards', { serial, action: 'remove-all', kind: slot.querySelector('#pf-kind').value });
        toast('Removed all rules');
        renderNetworkTab(slot);
      } catch (err) { toast(err.message, 'error'); }
    };
  }

  async function renderSettingsTab(slot) {
    slot.innerHTML = `<div class="empty-state"><div class="spinner"></div></div>`;
    let ns = 'global';
    let search = '';
    const propsRes = await apiGet('/api/props', { serial }).catch(() => ({ props: {} }));
    let settingsRes = await apiGet('/api/settings', { serial, ns }).catch(() => ({ settings: [] }));

    const draw = () => {
      const q = search.trim().toLowerCase();
      const filteredSettings = (settingsRes.settings || []).filter((s) => !q || s.key.toLowerCase().includes(q) || s.value.toLowerCase().includes(q));
      const propEntries = Object.entries(propsRes.props || {}).filter(([k, v]) => !q || k.toLowerCase().includes(q) || String(v).toLowerCase().includes(q));

      slot.innerHTML = `
        <div class="card mb-3">
          <div class="card-header"><h3 class="card-title">Animation Speed Scales</h3></div>
          <div class="flex flex-wrap">
            ${[0, 0.5, 1, 1.5, 2].map((v) => `<button class="btn btn-sm" data-anim="${v}">${v}x Speed</button>`).join('')}
          </div>
        </div>

        <div class="card mb-3">
          <div class="card-header">
            <h3 class="card-title">Android Settings Editor</h3>
            <div class="toolbar">
              <select class="select select-sm" id="set-ns">
                <option value="global" ${ns === 'global' ? 'selected' : ''}>global</option>
                <option value="secure" ${ns === 'secure' ? 'selected' : ''}>secure</option>
                <option value="system" ${ns === 'system' ? 'selected' : ''}>system</option>
              </select>
              <input class="input input-sm" id="set-search" placeholder="Search settings & props..." value="${escapeHtml(search)}" />
            </div>
          </div>
          <div class="toolbar mb-2">
            <input class="input input-sm mono grow" id="set-key" placeholder="Setting key (e.g. animator_duration_scale)" />
            <input class="input input-sm mono" id="set-val" placeholder="Value" style="width:160px" />
            <button class="btn btn-primary btn-sm" id="set-put">Put Value</button>
          </div>
          <div class="table-wrap" style="max-height:260px;overflow-y:auto">
            <table class="data-table">
              <thead><tr><th>Key</th><th>Value</th><th class="num">Action</th></tr></thead>
              <tbody>
                ${filteredSettings.slice(0, 120).map((s) => `<tr>
                  <td class="mono">${escapeHtml(s.key)}</td>
                  <td class="mono text-muted truncate">${escapeHtml(s.value)}</td>
                  <td class="num"><button class="btn btn-xs" data-pick-key="${escapeHtml(s.key)}" data-pick-val="${escapeHtml(s.value)}">Edit</button></td>
                </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h3 class="card-title">System Properties (<code>getprop</code> — ${propEntries.length})</h3></div>
          <div class="table-wrap" style="max-height:300px;overflow-y:auto">
            <table class="data-table">
              <thead><tr><th>Property</th><th>Value</th></tr></thead>
              <tbody>
                ${propEntries.slice(0, 200).map(([k, v]) => `<tr><td class="mono text-muted">${escapeHtml(k)}</td><td class="mono">${escapeHtml(v)}</td></tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;

      slot.querySelectorAll('[data-anim]').forEach((b) => {
        b.onclick = async () => {
          const v = b.dataset.anim;
          try {
            await Promise.all([
              apiPost('/api/settings', { serial, namespace: 'global', key: 'window_animation_scale', value: v }),
              apiPost('/api/settings', { serial, namespace: 'global', key: 'transition_animation_scale', value: v }),
              apiPost('/api/settings', { serial, namespace: 'global', key: 'animator_duration_scale', value: v }),
            ]);
            toast(`All animation scales set to ${v}x`);
          } catch (err) { toast(err.message, 'error'); }
        };
      });
      slot.querySelector('#set-ns').onchange = async (e) => {
        ns = e.target.value;
        settingsRes = await apiGet('/api/settings', { serial, ns }).catch(() => ({ settings: [] }));
        draw();
      };
      slot.querySelector('#set-search').oninput = (e) => {
        search = e.target.value;
        draw();
        const inp = slot.querySelector('#set-search');
        inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length);
      };
      slot.querySelector('#set-put').onclick = async () => {
        try {
          await apiPost('/api/settings', { serial, namespace: ns, key: slot.querySelector('#set-key').value.trim(), value: slot.querySelector('#set-val').value });
          toast('Setting saved');
          settingsRes = await apiGet('/api/settings', { serial, ns });
          draw();
        } catch (err) { toast(err.message, 'error'); }
      };
      slot.querySelectorAll('[data-pick-key]').forEach((b) => {
        b.onclick = () => {
          slot.querySelector('#set-key').value = b.dataset.pickKey;
          slot.querySelector('#set-val').value = b.dataset.pickVal;
        };
      });
    };
    draw();
  }

  function renderAmTab(slot) {
    slot.innerHTML = `
      <div class="grid grid-2">
        <div class="card">
          <div class="card-header"><h3 class="card-title">Activity Manager (<code>am</code>)</h3></div>
          <div class="mb-3">
            <label class="text-sm text-muted">Open URL or Deep Link</label>
            <div class="toolbar mt-1">
              <input class="input input-sm mono grow" id="am-url" placeholder="https://example.com or tel:12345" />
              <button class="btn btn-primary btn-sm" id="am-url-btn">Open</button>
            </div>
          </div>
          <div class="mb-3">
            <label class="text-sm text-muted">Launch Component / Activity</label>
            <div class="toolbar mt-1">
              <input class="input input-sm mono grow" id="am-comp" placeholder="com.android.settings/.Settings" />
              <button class="btn btn-primary btn-sm" id="am-comp-btn">Start</button>
            </div>
          </div>
          <div>
            <label class="text-sm text-muted">Send Broadcast Intent</label>
            <div class="toolbar mt-1">
              <input class="input input-sm mono grow" id="am-bcast" placeholder="android.intent.action.LOCALE_CHANGED" />
              <button class="btn btn-sm" id="am-bcast-btn">Broadcast</button>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h3 class="card-title">${icon('battery', 15)} Battery Simulator</h3></div>
          <p class="text-sm text-muted">Simulate battery percentage and charging state for testing apps. Always click <strong>Reset</strong> when done.</p>
          <div class="toolbar mt-2">
            <input class="input input-sm mono" id="bat-lvl" type="number" min="0" max="100" value="50" style="width:90px" />
            <button class="btn btn-primary btn-sm" id="bat-set">Set Level %</button>
          </div>
          <div class="flex flex-wrap mt-3">
            <button class="btn btn-sm" id="bat-unplug">Simulate Unplug</button>
            <button class="btn btn-sm" id="bat-ac-on">Simulate AC Charge</button>
            <button class="btn btn-amber btn-sm" id="bat-reset">Reset to Real Battery</button>
          </div>
        </div>
      </div>
    `;

    slot.querySelector('#am-url-btn').onclick = async () => {
      try { const r = await apiPost('/api/am', { serial, type: 'url', url: slot.querySelector('#am-url').value }); toast(r.output || 'Opened URL'); }
      catch (err) { toast(err.message, 'error'); }
    };
    slot.querySelector('#am-comp-btn').onclick = async () => {
      try { const r = await apiPost('/api/am', { serial, type: 'component', component: slot.querySelector('#am-comp').value }); toast(r.output || 'Started component'); }
      catch (err) { toast(err.message, 'error'); }
    };
    slot.querySelector('#am-bcast-btn').onclick = async () => {
      try { const r = await apiPost('/api/am', { serial, type: 'broadcast', action: slot.querySelector('#am-bcast').value }); toast(r.output || 'Broadcast sent'); }
      catch (err) { toast(err.message, 'error'); }
    };
    slot.querySelector('#bat-set').onclick = async () => {
      try { await apiPost('/api/battery/mock', { serial, action: 'level', level: slot.querySelector('#bat-lvl').value }); toast('Battery level simulated'); }
      catch (err) { toast(err.message, 'error'); }
    };
    slot.querySelector('#bat-unplug').onclick = async () => {
      try { await apiPost('/api/battery/mock', { serial, action: 'unplug' }); toast('Battery unplug simulated'); }
      catch (err) { toast(err.message, 'error'); }
    };
    slot.querySelector('#bat-ac-on').onclick = async () => {
      try { await apiPost('/api/battery/mock', { serial, action: 'charging', enabled: true }); toast('AC charging simulated'); }
      catch (err) { toast(err.message, 'error'); }
    };
    slot.querySelector('#bat-reset').onclick = async () => {
      try { await apiPost('/api/battery/mock', { serial, action: 'reset' }); toast('Battery reset to real hardware values'); }
      catch (err) { toast(err.message, 'error'); }
    };
  }

  function renderDumpsysTab(slot) {
    slot.innerHTML = `
      <div class="card mb-3">
        <div class="card-header"><h3 class="card-title">${icon('power', 15)} Power &amp; Diagnostics</h3></div>
        <div class="flex flex-wrap">
          <button class="btn btn-sm" data-pwr="normal">Reboot Normal</button>
          <button class="btn btn-sm" data-pwr="recovery">Reboot Recovery</button>
          <button class="btn btn-sm" data-pwr="bootloader">Reboot Bootloader</button>
          <button class="btn btn-sm" data-pwr="fastboot">Reboot Fastboot</button>
          <button class="btn btn-danger btn-sm" data-pwr="shutdown">Shutdown Device</button>
          <a class="btn btn-primary btn-sm" href="/api/bugreport?serial=${encodeURIComponent(serial)}" style="margin-left:auto">${icon('download', 13)} Generate Bugreport (.zip)</a>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Dumpsys Inspector</h3>
          <div class="toolbar">
            <select class="select select-sm mono" id="ds-svc">
              ${DUMPSYS_SERVICES.map((s) => `<option value="${s}">${s}</option>`).join('')}
            </select>
            <input class="input input-sm mono" id="ds-custom" placeholder="or custom service..." style="width:160px" />
            <button class="btn btn-primary btn-sm" id="ds-run">Dump</button>
            <button class="btn btn-sm" id="ds-copy">${icon('copy', 12)} Copy</button>
          </div>
        </div>
        <pre class="console-output" id="ds-out">Select a service and click Dump.</pre>
      </div>
    `;

    slot.querySelectorAll('[data-pwr]').forEach((b) => {
      b.onclick = async () => {
        const mode = b.dataset.pwr;
        if (!confirm(`Send "${mode}" command to ${serial}?`)) return;
        try { const r = await apiPost('/api/power', { serial, mode }); toast(r.output); }
        catch (err) { toast(err.message, 'error'); }
      };
    });

    const out = slot.querySelector('#ds-out');
    slot.querySelector('#ds-run').onclick = async () => {
      const service = slot.querySelector('#ds-custom').value.trim() || slot.querySelector('#ds-svc').value;
      out.textContent = `Running dumpsys ${service}...`;
      try {
        const r = await apiGet('/api/dumpsys', { serial, service });
        out.textContent = r.output.slice(0, 300000) || '(empty output)';
      } catch (err) {
        out.textContent = `ERROR: ${err.message}`;
      }
    };
    slot.querySelector('#ds-copy').onclick = () => copyText(out.textContent);
  }

  renderShell();
}

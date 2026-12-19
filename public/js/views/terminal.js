import { apiPost, escapeHtml, toast, copyText, downloadTextFile } from '../api.js';
import { icon } from '../icons.js';

const PRESET_CATEGORIES = [
  {
    name: 'Storage & Files',
    items: [
      { title: 'All mounted partitions', cmd: 'df -h', mode: 'shell' },
      { title: 'Diskstats breakdown', cmd: 'dumpsys diskstats | head -n 25', mode: 'shell' },
      { title: 'Top folders in /sdcard', cmd: 'du -sh /sdcard/* 2>/dev/null | sort -hr | head -n 25', mode: 'shell' },
      { title: 'Find files > 100 MB', cmd: 'find /sdcard -type f -size +100M 2>/dev/null', mode: 'shell' },
      { title: 'Trim all app caches', cmd: 'pm trim-caches 999999999999', mode: 'shell' },
      { title: 'List external storage', cmd: 'ls -la /storage', mode: 'shell' },
    ],
  },
  {
    name: 'Device & System',
    items: [
      { title: 'Android version & build', cmd: 'getprop ro.build.version.release; getprop ro.build.display.id', mode: 'shell' },
      { title: 'Battery status', cmd: 'dumpsys battery', mode: 'shell' },
      { title: 'Memory info (RAM)', cmd: 'cat /proc/meminfo | head -n 15', mode: 'shell' },
      { title: 'CPU info', cmd: 'cat /proc/cpuinfo | head -n 30', mode: 'shell' },
      { title: 'Thermal temperatures', cmd: 'dumpsys thermalservice | head -n 40', mode: 'shell' },
      { title: 'List running processes', cmd: 'ps -A | head -n 50', mode: 'shell' },
    ],
  },
  {
    name: 'Packages & Apps',
    items: [
      { title: 'List 3rd-party packages', cmd: 'pm list packages -3', mode: 'shell' },
      { title: 'List disabled packages', cmd: 'pm list packages -d', mode: 'shell' },
      { title: 'Current foreground app', cmd: 'dumpsys activity activities | grep -E "mResumedActivity|topResumedActivity"', mode: 'shell' },
      { title: 'Show installed users', cmd: 'pm list users', mode: 'shell' },
    ],
  },
  {
    name: 'Network & ADB',
    items: [
      { title: 'List ADB devices', cmd: 'adb devices -l', mode: 'adb' },
      { title: 'IP addresses', cmd: 'ip -4 addr show', mode: 'shell' },
      { title: 'Wi-Fi info', cmd: 'dumpsys wifi | grep -E "Wi-Fi is|mWifiInfo" | head -n 10', mode: 'shell' },
      { title: 'Open listening ports', cmd: 'ss -tulnp 2>/dev/null || netstat -tuln', mode: 'shell' },
      { title: 'Ping google.com', cmd: 'ping -c 4 8.8.8.8', mode: 'shell' },
    ],
  },
  {
    name: 'Display & Activity',
    items: [
      { title: 'Screen size & density', cmd: 'wm size && wm density', mode: 'shell' },
      { title: 'Open Android Settings', cmd: 'am start -a android.settings.SETTINGS', mode: 'shell' },
      { title: 'Open Storage Settings', cmd: 'am start -a android.settings.INTERNAL_STORAGE_SETTINGS', mode: 'shell' },
      { title: 'Open Developer Options', cmd: 'am start -a android.settings.APPLICATION_DEVELOPMENT_SETTINGS', mode: 'shell' },
    ],
  },
];

export async function renderTerminal(container, ctx) {
  const serial = ctx.getSerial();
  const history = JSON.parse(localStorage.getItem('adb_studio_cmd_history') || '[]');
  let histIdx = history.length;
  let lastOutput = '';

  const savedPresets = JSON.parse(localStorage.getItem('adb_studio_saved_cmds') || '[]');

  container.innerHTML = `
    <div class="grid grid-terminal">
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">${icon('terminal', 15)} Interactive ADB &amp; Shell Console</h3>
            <div class="card-sub">Run any <code>adb ...</code> or <code>adb shell ...</code> command on <code>${escapeHtml(serial)}</code></div>
          </div>
          <div class="flex">
            <select class="select select-sm" id="term-mode">
              <option value="auto">Auto-detect</option>
              <option value="shell">adb shell</option>
              <option value="adb">adb (direct)</option>
            </select>
            <button class="btn btn-xs" id="term-save-cmd" title="Save current command">+ Save</button>
            <button class="btn btn-xs" id="term-copy">${icon('copy', 12)} Copy</button>
            <button class="btn btn-xs" id="term-dl">${icon('download', 12)} Save Log</button>
            <button class="btn btn-xs" id="term-clear">Clear</button>
          </div>
        </div>

        <div class="toolbar mb-2">
          <span class="mono" style="color:var(--primary);font-weight:700">$</span>
          <input class="input mono grow" id="term-input" placeholder="e.g. df -h, dumpsys battery, adb devices -l, pm list packages -3" autocomplete="off" />
          <button class="btn btn-primary" id="term-run">${icon('play', 14)} Run</button>
        </div>

        <div class="text-sm text-dim mb-2" id="term-meta">Ready. Use ↑ / ↓ to navigate command history.</div>
        <pre class="console-output" id="term-out" style="height:calc(100vh - 300px);max-height:none">ADB Studio Console ready.\nPick a command preset on the right or type any command above.</pre>
      </div>

      <div class="card" style="max-height:calc(100vh - 120px);overflow-y:auto">
        <h3 class="card-title">${icon('zap', 15)} Command Library</h3>
        <div class="card-sub mb-2">Click to insert, double-click to run</div>

        ${savedPresets.length ? `
          <div class="preset-cat">Your Saved Commands</div>
          ${savedPresets.map((p, i) => `
            <div class="preset-item" data-preset-cmd="${escapeHtml(p.cmd)}" data-preset-mode="${escapeHtml(p.mode || 'auto')}">
              <div class="flex-between">
                <div class="preset-title">${escapeHtml(p.title)}</div>
                <button class="btn btn-xs btn-ghost" data-del-saved="${i}" style="padding:1px 5px">×</button>
              </div>
              <div class="preset-cmd">${escapeHtml(p.cmd)}</div>
            </div>`).join('')}
        ` : ''}

        ${PRESET_CATEGORIES.map(
          (cat) => `
            <div class="preset-cat">${escapeHtml(cat.name)}</div>
            ${cat.items
              .map(
                (it) => `<button class="preset-item" data-preset-cmd="${escapeHtml(it.cmd)}" data-preset-mode="${it.mode}">
                  <div class="preset-title">${escapeHtml(it.title)}</div>
                  <div class="preset-cmd">${escapeHtml(it.cmd)}</div>
                </button>`
              )
              .join('')}
          `
        ).join('')}
      </div>
    </div>
  `;

  const inp = container.querySelector('#term-input');
  const out = container.querySelector('#term-out');
  const meta = container.querySelector('#term-meta');
  const modeSel = container.querySelector('#term-mode');

  async function execute(cmdText, overrideMode) {
    const command = (cmdText ?? inp.value).trim();
    if (!command) return;
    const mode = overrideMode || modeSel.value;
    if (history[history.length - 1] !== command) {
      history.push(command);
      if (history.length > 100) history.shift();
      localStorage.setItem('adb_studio_cmd_history', JSON.stringify(history));
    }
    histIdx = history.length;

    meta.textContent = `Running: ${command} ...`;
    out.textContent = 'Executing...';
    try {
      const r = await apiPost('/api/command', { serial, command, mode });
      const combined = [r.stdout, r.stderr ? `\n[stderr]\n${r.stderr}` : ''].filter(Boolean).join('\n').trim() || '(no output)';
      lastOutput = `# ${r.executed}\n\n${combined}`;
      out.textContent = combined;
      meta.innerHTML = `Executed <code>${escapeHtml(r.executed)}</code> in <strong>${r.durationMs} ms</strong>`;
    } catch (err) {
      lastOutput = `ERROR: ${err.message}`;
      out.textContent = `ERROR: ${err.message}${err.stdout ? '\n\n' + err.stdout : ''}`;
      meta.innerHTML = `<span style="color:var(--rose)">Command failed</span>`;
    }
  }

  container.querySelector('#term-run').onclick = () => execute();
  inp.onkeydown = (e) => {
    if (e.key === 'Enter') execute();
    else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (histIdx > 0) { histIdx--; inp.value = history[histIdx] || ''; }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx < history.length - 1) { histIdx++; inp.value = history[histIdx] || ''; }
      else { histIdx = history.length; inp.value = ''; }
    }
  };

  container.querySelectorAll('[data-preset-cmd]').forEach((el) => {
    el.onclick = (e) => {
      if (e.target.closest('[data-del-saved]')) return;
      inp.value = el.dataset.presetCmd;
      modeSel.value = el.dataset.presetMode || 'auto';
      inp.focus();
    };
    el.ondblclick = () => {
      inp.value = el.dataset.presetCmd;
      modeSel.value = el.dataset.presetMode || 'auto';
      execute(el.dataset.presetCmd, el.dataset.presetMode);
    };
  });

  container.querySelector('#term-save-cmd').onclick = () => {
    const cmd = inp.value.trim();
    if (!cmd) return toast('Type a command first', 'warn');
    const title = prompt('Label for saved command:', cmd.slice(0, 32));
    if (!title) return;
    savedPresets.unshift({ title, cmd, mode: modeSel.value });
    localStorage.setItem('adb_studio_saved_cmds', JSON.stringify(savedPresets.slice(0, 40)));
    toast('Saved to your command library');
    renderTerminal(container, ctx);
  };

  container.querySelectorAll('[data-del-saved]').forEach((b) => {
    b.onclick = () => {
      savedPresets.splice(Number(b.dataset.delSaved), 1);
      localStorage.setItem('adb_studio_saved_cmds', JSON.stringify(savedPresets));
      renderTerminal(container, ctx);
    };
  });

  container.querySelector('#term-copy').onclick = () => copyText(lastOutput || out.textContent);
  container.querySelector('#term-dl').onclick = () => downloadTextFile(`adb-output-${Date.now()}.txt`, lastOutput || out.textContent);
  container.querySelector('#term-clear').onclick = () => { out.textContent = ''; lastOutput = ''; meta.textContent = 'Cleared.'; };

  const prefill = ctx.consumePendingCmd?.();
  if (prefill) {
    inp.value = prefill;
    execute(prefill);
  }
}

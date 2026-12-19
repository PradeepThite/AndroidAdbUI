import { apiPost, escapeHtml, toast, downloadTextFile } from '../api.js';
import { icon } from '../icons.js';

export async function renderLogs(container, ctx) {
  const serial = ctx.getSerial();
  let source = null;
  let paused = false;
  let autoScroll = true;
  let lines = [];
  const MAX_LINES = 1500;

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">${icon('scroll', 15)} Live Logcat Stream</h3>
          <div class="card-sub">Real-time streaming from <code>${escapeHtml(serial)}</code> · <span id="lc-count">0 lines</span></div>
        </div>
        <div class="toolbar">
          <select class="select select-sm" id="lc-buffer">
            <option value="main">Buffer: main</option>
            <option value="system">Buffer: system</option>
            <option value="crash">Buffer: crash</option>
            <option value="events">Buffer: events</option>
            <option value="radio">Buffer: radio</option>
            <option value="all">Buffer: all</option>
          </select>
          <select class="select select-sm" id="lc-level">
            <option value="V">Level: Verbose</option>
            <option value="D" selected>Level: Debug</option>
            <option value="I">Level: Info</option>
            <option value="W">Level: Warn</option>
            <option value="E">Level: Error</option>
            <option value="F">Level: Fatal</option>
          </select>
          <input class="input input-sm mono" id="lc-tag" placeholder="Tag (optional)" style="width:130px" />
          <input class="input input-sm" id="lc-filter" placeholder="Search text..." style="width:170px" />
          <button class="btn btn-sm btn-primary" id="lc-restart">Connect</button>
          <button class="btn btn-sm" id="lc-pause">Pause</button>
          <button class="btn btn-sm" id="lc-export">${icon('download', 13)} Export</button>
          <button class="btn btn-sm btn-danger" id="lc-clear-dev">Clear Device</button>
        </div>
      </div>
      <div class="flex-between mb-2">
        <label class="flex text-sm text-muted" style="cursor:pointer">
          <input type="checkbox" id="lc-autoscroll" checked /> Auto-scroll to bottom
        </label>
        <button class="btn btn-xs" id="lc-clear-ui">Clear View</button>
      </div>
      <div class="log-viewer" id="lc-view"></div>
    </div>
  `;

  const view = container.querySelector('#lc-view');
  const countEl = container.querySelector('#lc-count');
  const filterInp = container.querySelector('#lc-filter');

  function detectLevel(line) {
    const m = line.match(/\s([VDIWEF])\//);
    return m ? m[1] : 'V';
  }

  function matchesFilter(line) {
    const q = filterInp.value.trim().toLowerCase();
    return !q || line.toLowerCase().includes(q);
  }

  function appendDomLine(line) {
    if (!matchesFilter(line)) return;
    const div = document.createElement('div');
    div.className = `log-line log-${detectLevel(line)}`;
    div.textContent = line;
    view.appendChild(div);
    if (view.children.length > MAX_LINES) view.firstChild?.remove();
    if (autoScroll) view.scrollTop = view.scrollHeight;
  }

  function redrawAll() {
    view.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const line of lines) {
      if (!matchesFilter(line)) continue;
      const div = document.createElement('div');
      div.className = `log-line log-${detectLevel(line)}`;
      div.textContent = line;
      frag.appendChild(div);
    }
    view.appendChild(frag);
    if (autoScroll) view.scrollTop = view.scrollHeight;
  }

  function connect() {
    if (source) { source.close(); source = null; }
    const buffer = container.querySelector('#lc-buffer').value;
    const level = container.querySelector('#lc-level').value;
    const tag = container.querySelector('#lc-tag').value.trim();
    const qs = new URLSearchParams({ serial, buffer, level, tag }).toString();
    source = new EventSource(`/api/logcat/stream?${qs}`);

    source.onmessage = (e) => {
      if (paused) return;
      try {
        const line = JSON.parse(e.data);
        lines.push(line);
        if (lines.length > MAX_LINES) lines.shift();
        countEl.textContent = `${lines.length} lines`;
        appendDomLine(line);
      } catch {
        // ignore
      }
    };
    source.onerror = () => {
      // EventSource automatically reconnects unless closed
    };
  }

  container.querySelector('#lc-restart').onclick = connect;
  container.querySelector('#lc-buffer').onchange = connect;
  container.querySelector('#lc-level').onchange = connect;
  filterInp.oninput = redrawAll;
  container.querySelector('#lc-autoscroll').onchange = (e) => { autoScroll = e.target.checked; };
  container.querySelector('#lc-pause').onclick = (e) => {
    paused = !paused;
    e.target.textContent = paused ? 'Resume' : 'Pause';
  };
  container.querySelector('#lc-clear-ui').onclick = () => {
    lines = [];
    view.innerHTML = '';
    countEl.textContent = '0 lines';
  };
  container.querySelector('#lc-clear-dev').onclick = async () => {
    try {
      await apiPost('/api/logcat/clear', { serial });
      lines = [];
      view.innerHTML = '';
      countEl.textContent = '0 lines';
      toast('Device logcat cleared');
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  container.querySelector('#lc-export').onclick = () => {
    downloadTextFile(`logcat-${Date.now()}.txt`, lines.join('\n'));
  };

  connect();

  return () => {
    if (source) source.close();
  };
}

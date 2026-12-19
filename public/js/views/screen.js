import { apiPost, escapeHtml, toast } from '../api.js';
import { icon } from '../icons.js';

const KEYEVENTS = [
  ['Home', 3], ['Back', 4], ['Recents', 187], ['Power', 26],
  ['Wake', 224], ['Sleep', 223], ['Vol +', 24], ['Vol −', 25],
  ['Mute', 164], ['Play/Pause', 85], ['Next', 87], ['Prev', 88],
  ['Camera', 27], ['Search', 84], ['Enter', 66], ['Tab', 61],
  ['Backspace', 67], ['Menu', 82], ['Notifs', 83], ['Quick Set', 284],
];

export async function renderScreen(container, ctx) {
  const serial = ctx.getSerial();
  let autoTimer = null;
  let recordingPath = null;
  let dragStart = null;

  container.innerHTML = `
    <div class="grid grid-screen">
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">${icon('smartphone', 15)} Live Screen Capture</h3>
            <div class="card-sub">Click to tap · Drag to swipe directly on screen</div>
          </div>
          <div class="flex">
            <button class="btn btn-sm btn-primary" id="sc-refresh">${icon('refresh', 13)} Capture</button>
            <a class="btn btn-sm" id="sc-save" download="screen-${Date.now()}.png">${icon('download', 13)}</a>
          </div>
        </div>

        <div class="screen-frame" id="sc-frame">
          <img class="screen-img" id="sc-img" alt="Device screen preview" />
        </div>

        <div class="flex-between mt-2">
          <div class="flex" style="gap:6px">
            <label class="flex text-sm text-muted" style="cursor:pointer">
              <input type="checkbox" id="sc-auto" /> Auto-refresh
            </label>
            <input type="number" class="input input-sm mono" id="sc-interval" min="0" step="any" value="1.5" style="width:68px;padding:3px 6px" title="Refresh interval in seconds (0 = continuous back-to-back)" aria-label="Auto-refresh interval in seconds" />
            <span class="text-sm text-dim">sec</span>
          </div>
          <span class="text-sm mono text-dim" id="sc-res">Ready</span>
        </div>

        <div class="flex mt-2">
          <button class="btn btn-sm full-width" id="sc-rec-start">${icon('play', 13)} Start Screen Record</button>
          <button class="btn btn-danger btn-sm full-width hidden" id="sc-rec-stop">${icon('stop', 13)} Stop &amp; Download MP4</button>
        </div>
      </div>

      <div class="grid" style="align-content:start">
        <div class="card">
          <div class="card-header"><h3 class="card-title">Text Input</h3></div>
          <div class="toolbar">
            <input class="input grow" id="sc-text" placeholder="Type text to send to phone..." />
            <button class="btn btn-primary" id="sc-send-text">Send</button>
          </div>
          <p class="text-sm text-dim mt-1">Spaces are automatically encoded as <code>%s</code> for <code>adb shell input text</code>.</p>
        </div>

        <div class="card">
          <div class="card-header"><h3 class="card-title">Hardware &amp; Navigation Keys</h3></div>
          <div class="flex flex-wrap">
            ${KEYEVENTS.map(([label, code]) => `<button class="btn btn-sm" data-ke="${code}">${escapeHtml(label)}</button>`).join('')}
          </div>
          <div class="mt-3 flex" style="justify-content:center">
            <div class="dpad">
              <div></div><button class="btn btn-sm" data-ke="19">▲</button><div></div>
              <button class="btn btn-sm" data-ke="21">◀</button><button class="btn btn-sm btn-primary" data-ke="23">OK</button><button class="btn btn-sm" data-ke="22">▶</button>
              <div></div><button class="btn btn-sm" data-ke="20">▼</button><div></div>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h3 class="card-title">Display &amp; Window Controls</h3></div>
          <div class="grid grid-2">
            <div>
              <label class="text-sm text-muted">Resolution (<code>wm size</code>)</label>
              <div class="toolbar mt-1">
                <input class="input input-sm mono grow" id="disp-size" placeholder="e.g. 1080x2400" />
                <button class="btn btn-xs btn-primary" id="disp-size-set">Set</button>
                <button class="btn btn-xs" id="disp-size-reset">Reset</button>
              </div>
            </div>
            <div>
              <label class="text-sm text-muted">Density / DPI (<code>wm density</code>)</label>
              <div class="toolbar mt-1">
                <input class="input input-sm mono grow" id="disp-dpi" type="number" placeholder="e.g. 420" />
                <button class="btn btn-xs btn-primary" id="disp-dpi-set">Set</button>
                <button class="btn btn-xs" id="disp-dpi-reset">Reset</button>
              </div>
            </div>
          </div>

          <div class="mt-3">
            <label class="text-sm text-muted">Manual Brightness: <span id="disp-bright-val" class="mono">128</span></label>
            <div class="toolbar mt-1">
              <input type="range" min="0" max="255" value="128" id="disp-bright" class="grow" />
              <button class="btn btn-xs" id="disp-bright-auto">Auto</button>
            </div>
          </div>

          <div class="flex flex-wrap mt-3">
            <button class="btn btn-sm" data-rot="0">0° Portrait</button>
            <button class="btn btn-sm" data-rot="1">90° Landscape</button>
            <button class="btn btn-sm" data-rot="2">180°</button>
            <button class="btn btn-sm" data-rot="3">270°</button>
            <button class="btn btn-sm" id="disp-autorot">Auto-Rotate ON</button>
            <button class="btn btn-sm" id="disp-awake-on">Stay Awake ON</button>
            <button class="btn btn-sm" id="disp-awake-off">Stay Awake OFF</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const img = container.querySelector('#sc-img');
  const saveLink = container.querySelector('#sc-save');
  const resEl = container.querySelector('#sc-res');
  const autoChk = container.querySelector('#sc-auto');
  const intervalInp = container.querySelector('#sc-interval');

  const savedInterval = localStorage.getItem('adb_studio_refresh_sec');
  if (savedInterval !== null && savedInterval !== '' && Number.isFinite(Number(savedInterval)) && Number(savedInterval) >= 0) {
    intervalInp.value = savedInterval;
  }

  let isCapturing = false;
  let autoLoopActive = false;

  const getIntervalMs = () => {
    const raw = parseFloat(intervalInp.value);
    const val = Number.isFinite(raw) && raw >= 0 ? raw : 1.5;
    intervalInp.value = String(val);
    localStorage.setItem('adb_studio_refresh_sec', String(val));
    return Math.round(val * 1000);
  };

  const scheduleNext = () => {
    if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
    if (!autoLoopActive || !autoChk.checked) return;
    const ms = getIntervalMs();
    autoTimer = setTimeout(() => {
      if (autoLoopActive && autoChk.checked && !isCapturing) refreshCapture();
    }, ms);
  };

  const refreshCapture = () => {
    isCapturing = true;
    const url = `/api/screen/capture?serial=${encodeURIComponent(serial)}&t=${Date.now()}`;
    img.src = url;
    saveLink.href = url;
  };

  img.onload = () => {
    isCapturing = false;
    resEl.textContent = `${img.naturalWidth} × ${img.naturalHeight}`;
    scheduleNext();
  };
  img.onerror = () => {
    isCapturing = false;
    resEl.textContent = 'Capture failed';
    scheduleNext();
  };

  const startAutoRefresh = () => {
    if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
    autoLoopActive = autoChk.checked;
    if (!autoLoopActive) return;
    getIntervalMs();
    if (!isCapturing) refreshCapture();
  };

  const toDeviceCoords = (e) => {
    const rect = img.getBoundingClientRect();
    const scaleX = img.naturalWidth / rect.width;
    const scaleY = img.naturalHeight / rect.height;
    return {
      x: Math.max(0, Math.round((e.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.round((e.clientY - rect.top) * scaleY)),
    };
  };

  img.onmousedown = (e) => {
    e.preventDefault();
    if (!img.naturalWidth) return;
    dragStart = toDeviceCoords(e);
  };
  img.onmouseup = async (e) => {
    if (!dragStart || !img.naturalWidth) return;
    const end = toDeviceCoords(e);
    const start = dragStart;
    dragStart = null;
    const dist = Math.hypot(end.x - start.x, end.y - start.y);
    try {
      if (dist < 18) {
        await apiPost('/api/screen/input', { serial, type: 'tap', x: end.x, y: end.y });
        toast(`Tap (${end.x}, ${end.y})`, 'success', 1200);
      } else {
        await apiPost('/api/screen/input', {
          serial, type: 'swipe',
          x1: start.x, y1: start.y, x2: end.x, y2: end.y, duration: 280,
        });
        toast(`Swipe (${start.x},${start.y}) → (${end.x},${end.y})`, 'success', 1200);
      }
      setTimeout(refreshCapture, 350);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  container.querySelector('#sc-refresh').onclick = refreshCapture;
  autoChk.onchange = startAutoRefresh;
  intervalInp.onchange = () => {
    getIntervalMs();
    if (autoChk.checked) startAutoRefresh();
  };
  intervalInp.onkeydown = (e) => {
    if (e.key === 'Enter') {
      getIntervalMs();
      if (autoChk.checked) startAutoRefresh();
    }
  };

  container.querySelector('#sc-rec-start').onclick = async () => {
    try {
      const r = await apiPost('/api/screen/record/start', { serial, timeLimit: 120 });
      recordingPath = r.remotePath;
      container.querySelector('#sc-rec-start').classList.add('hidden');
      container.querySelector('#sc-rec-stop').classList.remove('hidden');
      toast('Screen recording started on device');
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  container.querySelector('#sc-rec-stop').onclick = async () => {
    try {
      const r = await apiPost('/api/screen/record/stop', { serial });
      container.querySelector('#sc-rec-start').classList.remove('hidden');
      container.querySelector('#sc-rec-stop').classList.add('hidden');
      const dl = `/api/files/download?serial=${encodeURIComponent(serial)}&path=${encodeURIComponent(r.remotePath || recordingPath)}`;
      window.open(dl, '_blank');
      toast('Recording saved! Downloading MP4...');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const sendText = async () => {
    const inp = container.querySelector('#sc-text');
    const text = inp.value;
    if (!text) return;
    try {
      await apiPost('/api/screen/input', { serial, type: 'text', text });
      inp.value = '';
      toast('Text sent');
      setTimeout(refreshCapture, 300);
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  container.querySelector('#sc-send-text').onclick = sendText;
  container.querySelector('#sc-text').onkeydown = (e) => { if (e.key === 'Enter') sendText(); };

  container.querySelectorAll('[data-ke]').forEach((b) => {
    b.onclick = async () => {
      try {
        await apiPost('/api/screen/input', { serial, type: 'keyevent', key: b.dataset.ke });
        setTimeout(refreshCapture, 300);
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  });

  const dispAct = async (payload, okMsg) => {
    try {
      await apiPost('/api/screen/display', { serial, ...payload });
      toast(okMsg);
      setTimeout(refreshCapture, 300);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  container.querySelector('#disp-size-set').onclick = () => dispAct({ action: 'size', value: container.querySelector('#disp-size').value }, 'Resolution updated');
  container.querySelector('#disp-size-reset').onclick = () => dispAct({ action: 'size', value: '' }, 'Resolution reset');
  container.querySelector('#disp-dpi-set').onclick = () => dispAct({ action: 'density', value: container.querySelector('#disp-dpi').value }, 'DPI updated');
  container.querySelector('#disp-dpi-reset').onclick = () => dispAct({ action: 'density', value: '' }, 'DPI reset');
  container.querySelector('#disp-bright').oninput = (e) => { container.querySelector('#disp-bright-val').textContent = e.target.value; };
  container.querySelector('#disp-bright').onchange = (e) => dispAct({ action: 'brightness', value: e.target.value }, `Brightness set to ${e.target.value}`);
  container.querySelector('#disp-bright-auto').onclick = () => dispAct({ action: 'auto-brightness', enabled: true }, 'Auto brightness enabled');
  container.querySelectorAll('[data-rot]').forEach((b) => (b.onclick = () => dispAct({ action: 'rotation', value: b.dataset.rot }, 'Rotation updated')));
  container.querySelector('#disp-autorot').onclick = () => dispAct({ action: 'auto-rotate', enabled: true }, 'Auto-rotate enabled');
  container.querySelector('#disp-awake-on').onclick = () => dispAct({ action: 'stay-awake', enabled: true }, 'Stay awake ON');
  container.querySelector('#disp-awake-off').onclick = () => dispAct({ action: 'stay-awake', enabled: false }, 'Stay awake OFF');

  refreshCapture();

  return () => {
    autoLoopActive = false;
    if (autoTimer) clearTimeout(autoTimer);
  };
}

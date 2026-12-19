export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatBytes(bytes, decimals = 2) {
  const num = Number(bytes) || 0;
  if (num <= 0) return '0 B';
  const k = 1024;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(num) / Math.log(k)));
  const val = num / Math.pow(k, i);
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(decimals)} ${units[i]}`;
}

export function formatBytesSI(bytes, decimals = 2) {
  const num = Number(bytes) || 0;
  if (num <= 0) return '0 B';
  const k = 1000;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(num) / Math.log(k)));
  const val = num / Math.pow(k, i);
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(decimals)} ${units[i]}`;
}

export function toast(message, type = 'success', duration = 3400) {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = String(message);
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, duration);
}

export async function api(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: {
      ...(opts.body && !(opts.body instanceof File) && !(opts.body instanceof Blob)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(opts.headers || {}),
    },
  });
  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    let errMsg = `HTTP ${res.status}`;
    if (contentType.includes('application/json')) {
      const data = await res.json().catch(() => null);
      if (data && data.error) errMsg = data.error;
    } else {
      errMsg = (await res.text().catch(() => '')) || errMsg;
    }
    throw new Error(errMsg);
  }
  if (contentType.includes('application/json')) return res.json();
  return res;
}

export function apiGet(path, params = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  }
  const qs = q.toString();
  return api(qs ? `${path}?${qs}` : path);
}

export function apiPost(path, body = {}) {
  return api(path, { method: 'POST', body: JSON.stringify(body) });
}

export function openModal({ title, bodyHtml, footerHtml = '', large = false, onMount = null }) {
  const backdrop = document.getElementById('modal-backdrop');
  const dialog = document.getElementById('modal-dialog');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  const footerEl = document.getElementById('modal-footer');

  dialog.classList.toggle('modal-lg', Boolean(large));
  titleEl.textContent = title;
  bodyEl.innerHTML = bodyHtml;
  footerEl.innerHTML = footerHtml || `<button class="btn" data-close-modal>Close</button>`;
  backdrop.classList.remove('hidden');

  footerEl.querySelectorAll('[data-close-modal]').forEach((b) => {
    b.addEventListener('click', closeModal);
  });
  if (onMount) onMount({ bodyEl, footerEl, close: closeModal });
}

export function closeModal() {
  document.getElementById('modal-backdrop')?.classList.add('hidden');
}

export async function copyText(text, label = 'Copied to clipboard') {
  try {
    await navigator.clipboard.writeText(String(text));
    toast(label);
  } catch {
    toast('Could not copy to clipboard', 'warn');
  }
}

export function downloadTextFile(filename, content) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

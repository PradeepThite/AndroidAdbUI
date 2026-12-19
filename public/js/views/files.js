import { apiGet, apiPost, api, escapeHtml, formatBytes, toast, openModal, copyText } from '../api.js';
import { icon } from '../icons.js';

export async function renderFiles(container, ctx) {
  const serial = ctx.getSerial();
  const state = {
    path: ctx.consumePendingPath() || '/sdcard',
    entries: [],
    search: '',
    showHidden: false,
    sortBy: 'name',
    loading: false,
    permissionDenied: false,
  };

  async function loadDir(targetPath) {
    state.path = targetPath;
    state.loading = true;
    render();
    try {
      const res = await apiGet('/api/files/list', { serial, path: targetPath });
      state.path = res.path;
      state.entries = res.entries || [];
      state.permissionDenied = Boolean(res.permissionDenied);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      state.loading = false;
      render();
    }
  }

  function renderBreadcrumbs() {
    const parts = state.path.split('/').filter(Boolean);
    let acc = '';
    const crumbs = [`<button class="crumb" data-crumb="/">/</button>`];
    parts.forEach((p, i) => {
      acc += '/' + p;
      if (i > 0) crumbs.push(`<span class="crumb-sep">/</span>`);
      crumbs.push(`<button class="crumb" data-crumb="${escapeHtml(acc)}">${escapeHtml(p)}</button>`);
    });
    return crumbs.join('');
  }

  async function uploadFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    for (const file of files) {
      try {
        toast(`Uploading ${file.name} (${formatBytes(file.size)})...`, 'success', 2000);
        const url = `/api/files/upload?serial=${encodeURIComponent(serial)}&dir=${encodeURIComponent(state.path)}&name=${encodeURIComponent(file.name)}`;
        await api(url, { method: 'POST', body: file });
        toast(`Pushed ${file.name} to ${state.path}`);
      } catch (err) {
        toast(`Upload failed (${file.name}): ${err.message}`, 'error');
      }
    }
    loadDir(state.path);
  }

  function previewEntry(entry) {
    const isImg = /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(entry.name);
    if (isImg) {
      const imgUrl = `/api/files/preview?serial=${encodeURIComponent(serial)}&path=${encodeURIComponent(entry.path)}&t=${Date.now()}`;
      openModal({
        title: entry.name,
        large: true,
        bodyHtml: `<div style="text-align:center"><img src="${imgUrl}" style="max-width:100%;max-height:68vh;border-radius:8px" /></div>`,
        footerHtml: `<a class="btn btn-primary" href="/api/files/download?serial=${encodeURIComponent(serial)}&path=${encodeURIComponent(entry.path)}">${icon('download', 14)} Download</a><button class="btn" data-close-modal>Close</button>`,
      });
      return;
    }

    apiGet('/api/files/preview', { serial, path: entry.path })
      .then((res) => {
        openModal({
          title: `${entry.name} (${formatBytes(res.size)}${res.truncated ? ', truncated' : ''})`,
          large: true,
          bodyHtml: `<pre class="console-output" style="max-height:65vh">${escapeHtml(res.text)}</pre>`,
          footerHtml: `<button class="btn" id="pv-copy">${icon('copy', 13)} Copy</button><a class="btn btn-primary" href="/api/files/download?serial=${encodeURIComponent(serial)}&path=${encodeURIComponent(entry.path)}">${icon('download', 14)} Download</a><button class="btn" data-close-modal>Close</button>`,
          onMount: ({ footerEl }) => {
            footerEl.querySelector('#pv-copy').onclick = () => copyText(res.text);
          },
        });
      })
      .catch((err) => toast(err.message, 'warn'));
  }

  function render() {
    const q = state.search.trim().toLowerCase();
    const list = state.entries
      .filter((e) => (state.showHidden || !e.hidden) && (!q || e.name.toLowerCase().includes(q)))
      .sort((a, b) => {
        if (a.type === 'dir' && b.type !== 'dir') return -1;
        if (a.type !== 'dir' && b.type === 'dir') return 1;
        if (state.sortBy === 'size') return b.size - a.size;
        if (state.sortBy === 'modified') return b.modified.localeCompare(a.modified);
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      });

    container.innerHTML = `
      <div class="card mb-2">
        <div class="flex-between mb-2">
          <div class="flex flex-wrap">
            ${['/sdcard', '/sdcard/Download', '/sdcard/DCIM', '/sdcard/Pictures', '/sdcard/Movies', '/sdcard/Documents', '/data/local/tmp', '/storage', '/']
              .map((r) => `<button class="btn btn-xs ${state.path === r ? 'btn-primary' : ''}" data-root="${r}">${r}</button>`)
              .join('')}
          </div>
          <div class="flex">
            <button class="btn btn-sm" id="fm-mkdir">${icon('plus', 13)} New Folder</button>
            <button class="btn btn-primary btn-sm" id="fm-upload-btn">${icon('upload', 13)} Push File</button>
            <input type="file" id="fm-file-input" class="hidden" multiple />
          </div>
        </div>

        <div class="toolbar">
          <button class="btn btn-sm" id="fm-up" ${state.path === '/' ? 'disabled' : ''}>↑ Up</button>
          <div class="breadcrumbs grow" id="fm-crumbs">${renderBreadcrumbs()}</div>
          <input class="input input-sm mono" id="fm-go-input" placeholder="Go to path..." value="${escapeHtml(state.path)}" style="width:190px" />
          <button class="btn btn-sm" id="fm-refresh">${icon('refresh', 13)}</button>
        </div>

        <div class="toolbar mt-2">
          <input class="input input-sm" id="fm-search" placeholder="Filter current folder..." value="${escapeHtml(state.search)}" style="width:220px" />
          <select class="select select-sm" id="fm-sort">
            <option value="name" ${state.sortBy === 'name' ? 'selected' : ''}>Sort: Name</option>
            <option value="size" ${state.sortBy === 'size' ? 'selected' : ''}>Sort: Size</option>
            <option value="modified" ${state.sortBy === 'modified' ? 'selected' : ''}>Sort: Modified</option>
          </select>
          <label class="flex text-sm text-muted" style="cursor:pointer">
            <input type="checkbox" id="fm-hidden" ${state.showHidden ? 'checked' : ''} /> Show hidden
          </label>
          <span class="text-sm text-dim" style="margin-left:auto">${list.length} items</span>
        </div>
      </div>

      <div class="dropzone mb-2" id="fm-dropzone">
        Drop files here to push directly into <code class="mono">${escapeHtml(state.path)}</code> via <code>adb push</code>
      </div>

      <div class="card">
        ${
          state.loading
            ? `<div class="empty-state"><div class="spinner"></div><p>Listing ${escapeHtml(state.path)}...</p></div>`
            : state.permissionDenied
              ? `<div class="empty-state"><p style="color:var(--amber)">Permission denied by Android sandbox for <code>${escapeHtml(state.path)}</code> (requires root for restricted system/data paths).</p></div>`
              : list.length === 0
                ? `<div class="empty-state"><p>This folder is empty.</p></div>`
                : `<div class="table-wrap">
                    <table class="data-table">
                      <thead>
                        <tr>
                          <th>Name</th>
                          <th class="num">Size</th>
                          <th>Modified</th>
                          <th>Permissions</th>
                          <th class="num">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${list
                          .map((e) => {
                            const ico = e.type === 'dir' ? 'folder' : e.type === 'symlink' ? 'link' : 'file';
                            const color = e.type === 'dir' ? 'var(--cyan)' : e.type === 'symlink' ? 'var(--indigo)' : 'var(--text)';
                            return `<tr class="${e.type === 'dir' || e.type === 'symlink' ? 'clickable' : ''}" data-open-path="${escapeHtml(e.path)}" data-open-type="${e.type}">
                              <td class="mono" style="color:${color}">${icon(ico, 14)} ${escapeHtml(e.name)}${e.linkTarget ? ` <span class="text-dim">→ ${escapeHtml(e.linkTarget)}</span>` : ''}</td>
                              <td class="num text-muted">${e.type === 'dir' ? '—' : formatBytes(e.size)}</td>
                              <td class="mono text-muted text-sm">${escapeHtml(e.modified)}</td>
                              <td class="mono text-dim text-sm">${escapeHtml(e.permissions)}</td>
                              <td class="num">
                                ${e.type === 'file' ? `<button class="btn btn-xs" data-preview="${escapeHtml(e.path)}" title="Preview">${icon('eye', 12)}</button>` : ''}
                                <a class="btn btn-xs" href="/api/files/download?serial=${encodeURIComponent(serial)}&path=${encodeURIComponent(e.path)}" title="Pull / Download">${icon('download', 12)}</a>
                                <button class="btn btn-xs" data-rename="${escapeHtml(e.path)}" data-name="${escapeHtml(e.name)}" title="Rename">${icon('edit', 12)}</button>
                                <button class="btn btn-xs" data-stat="${escapeHtml(e.path)}" title="Inspect / chmod">${icon('info', 12)}</button>
                                <button class="btn btn-xs btn-danger" data-delete="${escapeHtml(e.path)}" title="Delete">${icon('trash', 12)}</button>
                              </td>
                            </tr>`;
                          })
                          .join('')}
                      </tbody>
                    </table>
                  </div>`
        }
      </div>
    `;

    container.querySelectorAll('[data-root]').forEach((b) => (b.onclick = () => loadDir(b.dataset.root)));
    container.querySelectorAll('[data-crumb]').forEach((b) => (b.onclick = () => loadDir(b.dataset.crumb)));
    container.querySelector('#fm-up').onclick = () => {
      const parent = state.path.replace(/\/+$/, '').split('/').slice(0, -1).join('/') || '/';
      loadDir(parent);
    };
    container.querySelector('#fm-refresh').onclick = () => loadDir(state.path);
    container.querySelector('#fm-go-input').onkeydown = (e) => {
      if (e.key === 'Enter') loadDir(e.target.value.trim() || '/sdcard');
    };
    container.querySelector('#fm-search').oninput = (e) => {
      state.search = e.target.value;
      render();
      const inp = container.querySelector('#fm-search');
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    };
    container.querySelector('#fm-sort').onchange = (e) => {
      state.sortBy = e.target.value;
      render();
    };
    container.querySelector('#fm-hidden').onchange = (e) => {
      state.showHidden = e.target.checked;
      render();
    };

    const fileInp = container.querySelector('#fm-file-input');
    container.querySelector('#fm-upload-btn').onclick = () => fileInp.click();
    fileInp.onchange = () => uploadFiles(fileInp.files);

    const dz = container.querySelector('#fm-dropzone');
    dz.onclick = () => fileInp.click();
    dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('dragover'); };
    dz.ondragleave = () => dz.classList.remove('dragover');
    dz.ondrop = (e) => {
      e.preventDefault();
      dz.classList.remove('dragover');
      uploadFiles(e.dataTransfer.files);
    };

    container.querySelector('#fm-mkdir').onclick = () => {
      openModal({
        title: 'Create New Folder',
        bodyHtml: `<label class="text-sm text-muted">Folder name inside <code class="mono">${escapeHtml(state.path)}</code></label>
          <input class="input full-width mt-1 mono" id="new-dir-name" placeholder="MyFolder" autofocus />`,
        footerHtml: `<button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="do-mkdir">Create</button>`,
        onMount: ({ bodyEl, footerEl, close }) => {
          footerEl.querySelector('#do-mkdir').onclick = async () => {
            const name = bodyEl.querySelector('#new-dir-name').value.trim();
            if (!name) return;
            const full = (state.path.endsWith('/') ? state.path : state.path + '/') + name;
            try {
              await apiPost('/api/files/mkdir', { serial, path: full });
              toast(`Created ${full}`);
              close();
              loadDir(state.path);
            } catch (err) {
              toast(err.message, 'error');
            }
          };
        },
      });
    };

    container.querySelectorAll('tr[data-open-path]').forEach((tr) => {
      tr.onclick = (e) => {
        if (e.target.closest('button,a')) return;
        const p = tr.dataset.openPath;
        const t = tr.dataset.openType;
        if (t === 'dir' || t === 'symlink') loadDir(p);
      };
    });

    container.querySelectorAll('[data-preview]').forEach((b) => {
      b.onclick = () => {
        const entry = state.entries.find((x) => x.path === b.dataset.preview);
        if (entry) previewEntry(entry);
      };
    });

    container.querySelectorAll('[data-rename]').forEach((b) => {
      b.onclick = () => {
        const oldPath = b.dataset.rename;
        const oldName = b.dataset.name;
        openModal({
          title: 'Rename / Move',
          bodyHtml: `<label class="text-sm text-muted">New full path or name for <code class="mono">${escapeHtml(oldName)}</code></label>
            <input class="input full-width mt-1 mono" id="rn-input" value="${escapeHtml(oldPath)}" />`,
          footerHtml: `<button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="do-rn">Move / Rename</button>`,
          onMount: ({ bodyEl, footerEl, close }) => {
            footerEl.querySelector('#do-rn').onclick = async () => {
              const target = bodyEl.querySelector('#rn-input').value.trim();
              if (!target) return;
              try {
                await apiPost('/api/files/rename', { serial, from: oldPath, to: target });
                toast('Renamed successfully');
                close();
                loadDir(state.path);
              } catch (err) {
                toast(err.message, 'error');
              }
            };
          },
        });
      };
    });

    container.querySelectorAll('[data-stat]').forEach((b) => {
      b.onclick = async () => {
        const p = b.dataset.stat;
        try {
          const r = await apiGet('/api/files/stat', { serial, path: p });
          openModal({
            title: `Properties: ${p}`,
            bodyHtml: `<pre class="console-output" style="min-height:140px">${escapeHtml(r.output)}</pre>
              <div class="toolbar mt-2">
                <input class="input input-sm mono" id="chmod-val" placeholder="e.g. 644 or 755" style="width:140px" />
                <button class="btn btn-sm" id="do-chmod">Apply chmod</button>
                <button class="btn btn-sm" id="copy-path-btn">${icon('copy', 12)} Copy Path</button>
              </div>`,
            onMount: ({ bodyEl }) => {
              bodyEl.querySelector('#copy-path-btn').onclick = () => copyText(p);
              bodyEl.querySelector('#do-chmod').onclick = async () => {
                const mode = bodyEl.querySelector('#chmod-val').value.trim();
                try {
                  await apiPost('/api/files/chmod', { serial, path: p, mode });
                  toast(`chmod ${mode} applied`);
                  loadDir(state.path);
                } catch (err) {
                  toast(err.message, 'error');
                }
              };
            },
          });
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    });

    container.querySelectorAll('[data-delete]').forEach((b) => {
      b.onclick = () => {
        const p = b.dataset.delete;
        openModal({
          title: 'Delete Item',
          bodyHtml: `<p>Are you sure you want to permanently delete <code class="mono">${escapeHtml(p)}</code>?</p>`,
          footerHtml: `<button class="btn" data-close-modal>Cancel</button><button class="btn btn-danger" id="do-del">Delete</button>`,
          onMount: ({ footerEl, close }) => {
            footerEl.querySelector('#do-del').onclick = async () => {
              try {
                await apiPost('/api/files/delete', { serial, path: p });
                toast(`Deleted ${p}`);
                close();
                loadDir(state.path);
              } catch (err) {
                toast(err.message, 'error');
              }
            };
          },
        });
      };
    });
  }

  loadDir(state.path);
}

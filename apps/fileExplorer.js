/**
 * ParallelOS Apps - File Explorer
 * VFS browser with folder navigation, file creation, upload, open dispatch, and trash integration.
 */

export class FileExplorerApp {
    /**
     * @param {Object} options
     * @param {import('../kernel/kernel.js').Kernel} options.kernel
     * @param {string} [options.initialPath='/Users/Guest/Documents']
     * @param {import('./recycleBin.js').RecycleBinManager|null} [options.recycleBin]
     * @param {import('../system/fileAssociations.js').FileAssociationManager|null} [options.associations]
     */
    constructor(options) {
        this.kernel = options.kernel;
        this.vfs = this.kernel.services.get('vfs');
        this.recycleBin = options.recycleBin || null;
        this.associations = options.associations || null;
        this.currentPath = this._normalize(options.initialPath || '/');
        this._selectedPath = null;
        this._root = null;
        this._unsubs = [];
    }

    get vfsService() {
        return this.vfs || this.kernel.services.get('vfs');
    }

    /**
     * Open File Explorer inside a ParallelOS window if WindowManager is available.
     * @param {string} [startPath]
     */
    async openWindow(startPath) {
        if (startPath) this.currentPath = this._normalize(startPath);
        const winMgr = this.kernel.services.get('windows');
        const view = this.render();

        if (winMgr) {
            return winMgr.createWindow({
                title: 'File Explorer',
                icon: '📁',
                width: 740,
                height: 470,
                content: view,
                onClose: () => this.destroy()
            });
        }
        return view;
    }

    render() {
        this._injectStyles();
        const root = document.createElement('div');
        root.className = 'pos-fe-root';
        root.innerHTML = `
            <div class="pos-fe-toolbar">
                <button type="button" class="pos-fe-btn" data-act="up" title="Up">↑</button>
                <button type="button" class="pos-fe-btn" data-act="home" title="Home">⌂</button>
                <input type="text" class="pos-fe-path" aria-label="Path" />
                <button type="button" class="pos-fe-btn" data-act="mkdir">+ Folder</button>
                <button type="button" class="pos-fe-btn" data-act="newfile">+ File</button>
                <button type="button" class="pos-fe-btn" data-act="upload">Import</button>
                <button type="button" class="pos-fe-btn" data-act="refresh">↻</button>
                <input type="file" class="pos-fe-file-input" multiple hidden />
            </div>
            <div class="pos-fe-inline-prompt" hidden></div>
            <div class="pos-fe-main">
                <aside class="pos-fe-sidebar">
                    <button type="button" class="pos-fe-nav" data-nav="/">/ (Root)</button>
                    <button type="button" class="pos-fe-nav" data-nav="/System">System</button>
                    <button type="button" class="pos-fe-nav" data-nav="/Users">Users</button>
                    <button type="button" class="pos-fe-nav" data-nav="/Applications">Applications</button>
                    <button type="button" class="pos-fe-nav" data-nav="/Trash">Trash</button>
                </aside>
                <div class="pos-fe-list-wrap">
                    <div class="pos-fe-list" role="list"></div>
                </div>
            </div>
            <footer class="pos-fe-statusbar">
                <span class="pos-fe-status-text">Ready</span>
                <span class="pos-fe-status-meta"></span>
            </footer>
        `;

        this._root = root;
        this._bindEvents();
        this._bindBus();
        this.navigate(this.currentPath);
        return root;
    }

    destroy() {
        while (this._unsubs.length) {
            const off = this._unsubs.pop();
            if (typeof off === 'function') off();
        }
        this._root = null;
    }

    async navigate(targetPath) {
        const fs = this.vfsService;
        if (!fs) {
            this._setStatus('VFS service is not mounted.');
            return;
        }

        const norm = this._normalize(targetPath);
        try {
            const entries = await fs.readdir(norm);
            this.currentPath = norm;
            this._selectedPath = null;
            const pathInput = this._root?.querySelector('.pos-fe-path');
            if (pathInput) pathInput.value = norm;
            this._renderEntries(entries);
            this._setStatus(`${entries.length} item(s)`);
        } catch (err) {
            this._setStatus(err.message || 'Failed to read directory');
        }
    }

    /** @private */
    _bindEvents() {
        const root = this._root;
        if (!root) return;

        const pathInput = root.querySelector('.pos-fe-path');
        const fileInput = root.querySelector('.pos-fe-file-input');

        pathInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') this.navigate(pathInput.value);
        });

        root.querySelector('[data-act="up"]').addEventListener('click', () => {
            if (this.currentPath === '/') return;
            const idx = this.currentPath.lastIndexOf('/');
            this.navigate(idx <= 0 ? '/' : this.currentPath.slice(0, idx));
        });

        root.querySelector('[data-act="home"]').addEventListener('click', () => {
            const accounts = this.kernel.services.get('accounts');
            const active = accounts ? accounts.getActiveUser() : null;
            this.navigate(active ? `/Users/${active.username}` : '/Users/Guest');
        });

        root.querySelector('[data-act="mkdir"]').addEventListener('click', () => {
            this._openNameBar('New folder name', 'Untitled Folder', async (name) => {
                const target = this._join(this.currentPath, name);
                await this.vfsService.mkdir(target, true);
                await this.navigate(this.currentPath);
            });
        });

        root.querySelector('[data-act="newfile"]').addEventListener('click', () => {
            this._openNameBar('New file name', 'note.txt', async (name) => {
                const target = this._join(this.currentPath, name);
                await this.vfsService.writeFile(target, '', { mimeType: 'text/plain;charset=utf-8' });
                await this.navigate(this.currentPath);
            });
        });

        root.querySelector('[data-act="upload"]').addEventListener('click', () => fileInput.click());

        fileInput.addEventListener('change', async () => {
            const files = Array.from(fileInput.files || []);
            for (const file of files) {
                const target = this._join(this.currentPath, file.name);
                await this.vfsService.writeFile(target, file, { mimeType: file.type || 'application/octet-stream' });
            }
            fileInput.value = '';
            await this.navigate(this.currentPath);
        });

        root.querySelector('[data-act="refresh"]').addEventListener('click', () => {
            this.navigate(this.currentPath);
        });

        root.querySelectorAll('.pos-fe-nav').forEach(btn => {
            btn.addEventListener('click', () => this.navigate(btn.getAttribute('data-nav')));
        });
    }

    /** @private */
    _bindBus() {
        const bus = this.kernel.eventBus;
        const refresh = () => {
            if (this._root) this.navigate(this.currentPath);
        };
        this._unsubs.push(
            bus.on('fs:write', refresh),
            bus.on('fs:mkdir', refresh),
            bus.on('fs:remove', refresh),
            bus.on('fs:move', refresh),
            bus.on('trash:updated', refresh)
        );
    }

    /** @private */
    _openNameBar(placeholder, defaultValue, onSubmit) {
        const bar = this._root?.querySelector('.pos-fe-inline-prompt');
        if (!bar) return;
        bar.hidden = false;
        bar.innerHTML = `
            <input type="text" placeholder="${this._escape(placeholder)}" value="${this._escape(defaultValue)}" />
            <button type="button" class="pos-fe-btn primary" data-ok>Create</button>
            <button type="button" class="pos-fe-btn" data-cancel>Cancel</button>
        `;
        const input = bar.querySelector('input');
        input.focus();
        input.select();

        const close = () => {
            bar.hidden = true;
            bar.innerHTML = '';
        };
        const submit = async () => {
            const val = input.value.trim();
            if (!val) return;
            try {
                await onSubmit(val);
                close();
            } catch (err) {
                this._setStatus(err.message || 'Operation failed');
            }
        };

        bar.querySelector('[data-ok]').addEventListener('click', submit);
        bar.querySelector('[data-cancel]').addEventListener('click', close);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') submit();
            if (e.key === 'Escape') close();
        });
    }

    /** @private */
    _renderEntries(entries) {
        const list = this._root?.querySelector('.pos-fe-list');
        if (!list) return;

        if (!entries.length) {
            list.innerHTML = `<div class="pos-fe-empty">Empty directory</div>`;
            return;
        }

        list.innerHTML = entries.map(entry => {
            const isDir = entry.type === 'dir';
            const sizeLabel = isDir ? 'Folder' : `${entry.size || 0} B`;
            const selected = this._selectedPath === entry.path ? 'selected' : '';
            return `
                <div class="pos-fe-row ${selected}" data-path="${this._escape(entry.path)}" data-type="${entry.type}" role="listitem">
                    <span class="pos-fe-row-icon">${isDir ? '📁' : '📄'}</span>
                    <span class="pos-fe-row-name">${this._escape(entry.name)}</span>
                    <span class="pos-fe-row-meta">${this._escape(sizeLabel)}</span>
                    <span class="pos-fe-row-actions">
                        ${!isDir ? '<button type="button" class="pos-fe-mini" data-open>Open</button>' : ''}
                        <button type="button" class="pos-fe-mini danger" data-del>Delete</button>
                    </span>
                </div>
            `;
        }).join('');

        list.querySelectorAll('.pos-fe-row').forEach(row => {
            const path = row.getAttribute('data-path');
            const type = row.getAttribute('data-type');

            row.addEventListener('click', () => {
                this._selectedPath = path;
                list.querySelectorAll('.pos-fe-row').forEach(r => r.classList.toggle('selected', r === row));
                this._setMeta(path);
            });

            row.addEventListener('dblclick', () => this._openEntry(path, type));

            const openBtn = row.querySelector('[data-open]');
            if (openBtn) {
                openBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this._openEntry(path, type);
                });
            }

            const delBtn = row.querySelector('[data-del]');
            if (delBtn) {
                delBtn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    if (this.recycleBin && this.currentPath !== '/Trash') {
                        await this.recycleBin.moveToTrash(path);
                    } else {
                        await this.vfsService.remove(path, true);
                    }
                    await this.navigate(this.currentPath);
                });
            }
        });
    }

    /** @private */
    async _openEntry(path, type) {
        if (type === 'dir') {
            await this.navigate(path);
            return;
        }
        if (this.associations) {
            const handled = await this.associations.openFile(path, this.kernel);
            if (handled) return;
        }
        this.kernel.eventBus.emit('file:open', { path });
    }

    /** @private */
    _setStatus(text) {
        const el = this._root?.querySelector('.pos-fe-status-text');
        if (el) el.textContent = text;
    }

    /** @private */
    async _setMeta(path) {
        const el = this._root?.querySelector('.pos-fe-status-meta');
        if (!el || !this.vfsService) return;
        try {
            const st = await this.vfsService.stat(path);
            const appId = this.associations ? this.associations.resolveAppId(path) : null;
            el.textContent = appId ? `Handler: ${appId} · ${st.mimeType}` : st.mimeType;
        } catch (_err) {
            el.textContent = '';
        }
    }

    /** @private */
    _normalize(p) {
        return this.vfsService ? this.vfsService.normalizePath(p) : (p || '/');
    }

    /** @private */
    _join(base, name) {
        const cleanBase = base === '/' ? '' : base.replace(/\/+$/, '');
        return `${cleanBase}/${name.replace(/^\/+/, '')}`;
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-file-explorer-style';
        if (document.getElementById(id)) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-fe-root { display: flex; flex-direction: column; height: 100%; gap: 8px; }
            .pos-fe-toolbar { display: flex; gap: 6px; align-items: center; }
            .pos-fe-path { flex: 1; padding: 6px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.16); background: rgba(9,13,21,0.72); color: #f8fafc; font-size: 12px; }
            .pos-fe-btn, .pos-fe-mini { padding: 6px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.16); background: rgba(255,255,255,0.08); color: #f8fafc; font-size: 12px; cursor: pointer; }
            .pos-fe-btn.primary { background: #0284c7; border-color: #38bdf8; }
            .pos-fe-mini { padding: 3px 8px; font-size: 11px; }
            .pos-fe-mini.danger { color: #fecaca; border-color: rgba(248,113,113,0.45); }
            .pos-fe-inline-prompt { display: flex; gap: 6px; align-items: center; padding: 6px; border-radius: 10px; background: rgba(255,255,255,0.06); }
            .pos-fe-inline-prompt input { flex: 1; padding: 5px 8px; border-radius: 7px; border: 1px solid #38bdf8; background: rgba(9,13,21,0.9); color: #fff; font-size: 12px; }
            .pos-fe-main { flex: 1; min-height: 0; display: grid; grid-template-columns: 148px 1fr; gap: 8px; }
            .pos-fe-sidebar { display: flex; flex-direction: column; gap: 4px; padding: 6px; border-radius: 10px; background: rgba(255,255,255,0.04); }
            .pos-fe-nav { padding: 7px 10px; border-radius: 8px; border: none; background: transparent; color: #e2e8f0; text-align: left; font-size: 12px; cursor: pointer; }
            .pos-fe-nav:hover { background: rgba(56,189,248,0.18); }
            .pos-fe-list-wrap { overflow: auto; border-radius: 10px; border: 1px solid rgba(255,255,255,0.08); background: rgba(9,13,21,0.45); }
            .pos-fe-row { display: grid; grid-template-columns: 24px 1fr 84px auto; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid rgba(255,255,255,0.05); font-size: 12.5px; cursor: pointer; }
            .pos-fe-row.selected { background: rgba(56,189,248,0.22); }
            .pos-fe-row-meta { color: rgba(226,232,240,0.62); font-size: 11px; text-align: right; }
            .pos-fe-row-actions { display: flex; gap: 4px; }
            .pos-fe-empty { padding: 28px; text-align: center; color: rgba(226,232,240,0.62); font-size: 12.5px; }
            .pos-fe-statusbar { display: flex; justify-content: space-between; font-size: 11.5px; color: rgba(226,232,240,0.72); padding: 2px 4px; }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escape(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
}

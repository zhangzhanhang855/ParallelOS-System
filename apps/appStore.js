/**
 * ParallelOS Apps - App Store
 * Browse, install, uninstall, import, and export .npkg applications.
 */

import { packNpkgBundle } from '../packages/npkgSpec.js';

export class AppStoreApp {
    /**
     * @param {Object} options
     * @param {import('../kernel/kernel.js').Kernel} options.kernel
     * @param {import('../packages/packageManager.js').PackageManager} options.packageManager
     */
    constructor(options) {
        this.kernel = options.kernel;
        this.packageManager = options.packageManager;
        this._root = null;
        this._query = '';
        this._catalog = [];
        this._unsubs = [];
    }

    async openWindow() {
        await this._ensureDefaultCatalog();
        const winMgr = this.kernel.services.get('windows');
        const view = this.render();
        if (winMgr) {
            return winMgr.createWindow({
                title: 'ParallelOS App Store',
                icon: '🛍',
                width: 760,
                height: 490,
                content: view,
                onClose: () => this.destroy()
            });
        }
        return view;
    }

    render() {
        this._injectStyles();
        const root = document.createElement('div');
        root.className = 'pos-store-root';
        root.innerHTML = `
            <div class="pos-store-bar">
                <input type="search" class="pos-store-search" placeholder="Search .npkg apps..." />
                <button type="button" class="pos-store-btn" data-import>Import .npkg</button>
                <input type="file" class="pos-store-file" accept=".npkg,.json" hidden />
            </div>
            <div class="pos-store-status" id="pos-store-status"></div>
            <div class="pos-store-grid" id="pos-store-grid"></div>
        `;
        this._root = root;

        const search = root.querySelector('.pos-store-search');
        const fileInput = root.querySelector('.pos-store-file');

        search.addEventListener('input', () => {
            this._query = search.value.trim().toLowerCase();
            this._renderGrid();
        });

        root.querySelector('[data-import]').addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files?.[0];
            if (!file) return;
            try {
                const text = await file.text();
                const rec = await this.packageManager.install(text);
                this._setStatus(`Installed ${rec.manifest.name} v${rec.manifest.version}`);
                this._renderGrid();
            } catch (err) {
                this._setStatus(err.message || 'Import failed');
            }
            fileInput.value = '';
        });

        const bus = this.kernel.eventBus;
        this._unsubs.push(
            bus.on('package:installed', () => this._renderGrid()),
            bus.on('package:uninstalled', () => this._renderGrid())
        );

        this._renderGrid();
        return root;
    }

    destroy() {
        while (this._unsubs.length) {
            const off = this._unsubs.pop();
            if (typeof off === 'function') off();
        }
        this._root = null;
    }

    /** @private */
    async _ensureDefaultCatalog() {
        if (this._catalog.length > 0) return;

        const quickNotesBundle = await packNpkgBundle(
            {
                id: 'com.parallelos.scratchpad',
                name: 'Scratchpad',
                version: '1.0.0',
                description: 'Sandboxed note pad with VFS save support.',
                author: 'ParallelOS Team',
                icon: '📝',
                category: 'Utilities',
                permissions: ['fs.read', 'fs.write', 'notify'],
                window: { width: 520, height: 360 }
            },
            {
                'index.html': `
                    <style>body{margin:0;padding:12px;font-family:system-ui;background:#0f172a;color:#f8fafc;display:flex;flex-direction:column;gap:8px;height:100vh;box-sizing:border-box;}textarea{flex:1;background:#020617;color:#f8fafc;border:1px solid #334155;border-radius:8px;padding:10px;}button{padding:8px 12px;border-radius:8px;border:0;background:#0284c7;color:#fff;cursor:pointer;}</style>
                    <textarea id="pad" placeholder="Write notes to /Users/Guest/Documents/scratchpad.txt..."></textarea>
                    <button id="save">Save to VFS</button>
                    <script>
                        const pad = document.getElementById('pad');
                        window.ParallelOSApp.fs.readText('/Users/Guest/Documents/scratchpad.txt').then(t => { pad.value = t; }).catch(() => {});
                        document.getElementById('save').addEventListener('click', async () => {
                            await window.ParallelOSApp.fs.writeText('/Users/Guest/Documents/scratchpad.txt', pad.value);
                            await window.ParallelOSApp.notify('Scratchpad', 'Saved to VFS');
                        });
                    </script>
                `
            }
        );

        const sysPulseBundle = await packNpkgBundle(
            {
                id: 'com.parallelos.syspulse',
                name: 'SysPulse',
                version: '1.0.0',
                description: 'Minimal sandboxed kernel telemetry probe.',
                author: 'ParallelOS Team',
                icon: '💓',
                category: 'System',
                permissions: ['system.info', 'notify'],
                window: { width: 420, height: 240 }
            },
            {
                'index.html': `
                    <style>body{margin:0;padding:16px;font-family:system-ui;background:#0b1120;color:#e2e8f0;}pre{background:#020617;padding:12px;border-radius:8px;}</style>
                    <h3>SysPulse Telemetry</h3>
                    <pre id="out">Loading...</pre>
                    <script>
                        window.ParallelOSApp.systemInfo().then(info => {
                            document.getElementById('out').textContent = JSON.stringify(info, null, 2);
                        });
                    </script>
                `
            }
        );

        this._catalog = [
            { id: 'com.parallelos.scratchpad', name: 'Scratchpad', version: '1.0.0', icon: '📝', category: 'Utilities', description: 'Sandboxed note pad with VFS save support.', bundle: quickNotesBundle },
            { id: 'com.parallelos.syspulse', name: 'SysPulse', version: '1.0.0', icon: '💓', category: 'System', description: 'Minimal sandboxed kernel telemetry probe.', bundle: sysPulseBundle }
        ];
    }

    /** @private */
    _renderGrid() {
        const grid = this._root?.querySelector('#pos-store-grid');
        if (!grid) return;

        const items = this._catalog.filter(item =>
            !this._query ||
            item.name.toLowerCase().includes(this._query) ||
            item.description.toLowerCase().includes(this._query) ||
            item.category.toLowerCase().includes(this._query)
        );

        grid.innerHTML = items.map(item => {
            const installed = Boolean(this.packageManager.getInstalled(item.id));
            return `
                <article class="pos-store-card">
                    <div class="pos-store-card-top">
                        <span class="pos-store-icon">${this._escape(item.icon)}</span>
                        <div>
                            <div class="pos-store-title">${this._escape(item.name)}</div>
                            <div class="pos-store-meta">${this._escape(item.category)} · v${this._escape(item.version)}</div>
                        </div>
                    </div>
                    <p class="pos-store-desc">${this._escape(item.description)}</p>
                    <div class="pos-store-actions">
                        ${installed
                            ? `<button type="button" class="pos-store-btn" data-export="${this._escape(item.id)}">Export</button>
                               <button type="button" class="pos-store-btn danger" data-uninstall="${this._escape(item.id)}">Uninstall</button>`
                            : `<button type="button" class="pos-store-btn primary" data-install="${this._escape(item.id)}">Install</button>`}
                    </div>
                </article>
            `;
        }).join('');

        grid.querySelectorAll('[data-install]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const id = btn.getAttribute('data-install');
                const entry = this._catalog.find(c => c.id === id);
                if (!entry) return;
                await this.packageManager.install(entry.bundle);
                this._setStatus(`Installed ${entry.name}`);
            });
        });

        grid.querySelectorAll('[data-uninstall]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const id = btn.getAttribute('data-uninstall');
                await this.packageManager.uninstall(id);
                this._setStatus(`Uninstalled ${id}`);
            });
        });

        grid.querySelectorAll('[data-export]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const id = btn.getAttribute('data-export');
                const json = await this.packageManager.packInstalled(id);
                const blob = new Blob([json], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${id}.npkg`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                this._setStatus(`Exported ${id}.npkg`);
            });
        });
    }

    /** @private */
    _setStatus(text) {
        const el = this._root?.querySelector('#pos-store-status');
        if (el) el.textContent = text;
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-app-store-style';
        if (document.getElementById(id)) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-store-root { display: flex; flex-direction: column; height: 100%; gap: 10px; }
            .pos-store-bar { display: flex; gap: 8px; }
            .pos-store-search { flex: 1; padding: 7px 11px; border-radius: 9px; border: 1px solid rgba(255,255,255,0.16); background: rgba(9,13,21,0.75); color: #f8fafc; font-size: 12.5px; }
            .pos-store-btn { padding: 7px 12px; border-radius: 9px; border: 1px solid rgba(255,255,255,0.16); background: rgba(255,255,255,0.08); color: #f8fafc; font-size: 12px; cursor: pointer; }
            .pos-store-btn.primary { background: #0284c7; border-color: #38bdf8; font-weight: 600; }
            .pos-store-btn.danger { color: #fecaca; border-color: rgba(248,113,113,0.45); }
            .pos-store-status { min-height: 16px; font-size: 12px; color: #7dd3fc; }
            .pos-store-grid { flex: 1; overflow: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; align-content: start; }
            .pos-store-card { padding: 14px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.04); display: flex; flex-direction: column; gap: 8px; }
            .pos-store-card-top { display: flex; gap: 10px; align-items: center; }
            .pos-store-icon { width: 38px; height: 38px; border-radius: 10px; display: grid; place-items: center; background: rgba(56,189,248,0.16); font-size: 20px; }
            .pos-store-title { font-size: 13.5px; font-weight: 600; }
            .pos-store-meta { font-size: 11px; color: #94a3b8; }
            .pos-store-desc { margin: 0; font-size: 12px; color: #cbd5e1; line-height: 1.4; }
            .pos-store-actions { display: flex; gap: 6px; margin-top: auto; }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escape(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
}

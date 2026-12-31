/**
 * ParallelOS Desktop - Global Search Overlay
 */

export class GlobalSearch {
    /**
     * @param {Object} options
     * @param {import('../kernel/kernel.js').Kernel} options.kernel
     * @param {HTMLElement} [options.container]
     */
    constructor(options) {
        this.kernel = options.kernel;
        this.container = options.container || document.body;
        this._el = null;
        this._open = false;
    }

    open() {
        this._injectStyles();
        if (!this._el) {
            this._el = document.createElement('div');
            this._el.className = 'pos-gs-backdrop';
            this.container.appendChild(this._el);
        }
        this._open = true;
        this._el.hidden = false;
        this._render();
        const input = this._el.querySelector('#pos-gs-input');
        if (input) {
            input.value = '';
            input.focus();
            this._search('');
        }
    }

    close() {
        this._open = false;
        if (this._el) this._el.hidden = true;
    }

    toggle() {
        if (this._open) this.close();
        else this.open();
    }

    /** @private */
    _render() {
        this._el.innerHTML = `
            <div class="pos-gs-card" role="dialog" aria-label="Global Search">
                <input id="pos-gs-input" type="search" placeholder="Search apps, VFS files, or actions..." autocomplete="off" />
                <div id="pos-gs-results" class="pos-gs-results"></div>
            </div>
        `;
        this._el.addEventListener('click', (e) => {
            if (e.target === this._el) this.close();
        });
        const input = this._el.querySelector('#pos-gs-input');
        input.addEventListener('input', () => this._search(input.value));
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') this.close();
        });
    }

    /** @private */
    async _search(rawQuery) {
        const q = String(rawQuery || '').trim().toLowerCase();
        const results = [];

        const desktop = this.kernel.services.get('desktop');
        if (desktop) {
            for (const app of desktop.listApps()) {
                if (!q || app.title.toLowerCase().includes(q) || app.category.toLowerCase().includes(q)) {
                    results.push({
                        kind: 'App',
                        label: app.title,
                        sub: app.category,
                        run: () => app.launch(this.kernel)
                    });
                }
            }
        }

        const vfs = this.kernel.services.get('vfs');
        if (vfs && q) {
            try {
                const matches = (await vfs.search(q, '/Users')).slice(0, 8);
                for (const m of matches) {
                    results.push({
                        kind: m.type === 'dir' ? 'Folder' : 'File',
                        label: m.name,
                        sub: m.path,
                        run: () => this.kernel.eventBus.emit('file:open', { path: m.path })
                    });
                }
            } catch (_err) {
                // Ignore VFS search errors
            }
        }

        results.push({
            kind: 'Action',
            label: 'Lock Session',
            sub: 'Session',
            run: () => this.kernel.services.get('session')?.lock()
        });

        const host = this._el?.querySelector('#pos-gs-results');
        if (!host) return;
        host.innerHTML = results.map((r, i) => `
            <button type="button" class="pos-gs-item" data-idx="${i}">
                <span><strong>${this._escape(r.label)}</strong> <small>${this._escape(r.sub)}</small></span>
                <span class="pos-gs-tag">${this._escape(r.kind)}</span>
            </button>
        `).join('');

        host.querySelectorAll('.pos-gs-item').forEach((btn, i) => {
            btn.addEventListener('click', async () => {
                const item = results[i];
                this.close();
                if (item) await item.run();
            });
        });
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-global-search-style';
        if (document.getElementById(id)) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-gs-backdrop { position: fixed; inset: 0; z-index: 99985; display: flex; justify-content: center; padding-top: 12vh; background: rgba(6,9,15,0.58); backdrop-filter: blur(10px); }
            .pos-gs-card { width: min(560px, calc(100vw - 28px)); max-height: 62vh; display: flex; flex-direction: column; border-radius: 18px; border: 1px solid rgba(255,255,255,0.18); background: rgba(15,20,31,0.94); overflow: hidden; box-shadow: 0 24px 64px rgba(0,0,0,0.58); }
            .pos-gs-card input { padding: 14px 16px; border: none; border-bottom: 1px solid rgba(255,255,255,0.1); background: transparent; color: #f8fafc; font-size: 15px; outline: none; }
            .pos-gs-results { overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 4px; }
            .pos-gs-item { display: flex; justify-content: space-between; align-items: center; padding: 9px 12px; border-radius: 10px; border: none; background: transparent; color: #f1f5f9; text-align: left; cursor: pointer; font-size: 13px; }
            .pos-gs-item:hover { background: rgba(56,189,248,0.2); }
            .pos-gs-item small { color: #94a3b8; margin-left: 6px; font-size: 11px; }
            .pos-gs-tag { font-size: 10.5px; color: #7dd3fc; padding: 2px 7px; border-radius: 999px; background: rgba(56,189,248,0.14); }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escape(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
}

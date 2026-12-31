/**
 * ParallelOS Apps - Web Browser
 * Sandboxed iframe browser with history navigation and VFS-backed bookmarks.
 */

const BOOKMARKS_PATH = '/System/Config/bookmarks.json';

export class BrowserApp {
    /**
     * @param {import('../kernel/kernel.js').Kernel} kernel
     * @param {string} [initialUrl='about:blank']
     */
    constructor(kernel, initialUrl = 'about:blank') {
        this.kernel = kernel;
        this._history = [initialUrl];
        this._idx = 0;
        this._bookmarks = [];
        this._root = null;
    }

    async openWindow(url) {
        if (url) {
            this._history = [url];
            this._idx = 0;
        }
        await this._loadBookmarks();
        const winMgr = this.kernel.services.get('windows');
        const view = this.render();
        if (winMgr) {
            return winMgr.createWindow({
                title: 'ParallelOS Browser',
                icon: '🌐',
                width: 820,
                height: 520,
                content: view,
                onClose: () => { this._root = null; }
            });
        }
        return view;
    }

    render() {
        this._injectStyles();
        const currentUrl = this._history[this._idx] || 'about:blank';
        const root = document.createElement('div');
        root.className = 'pos-br-root';
        root.innerHTML = `
            <div class="pos-br-bar">
                <button type="button" class="pos-br-btn" data-back>←</button>
                <button type="button" class="pos-br-btn" data-fwd>→</button>
                <button type="button" class="pos-br-btn" data-reload>↻</button>
                <input type="text" class="pos-br-url" value="${this._escape(currentUrl)}" />
                <button type="button" class="pos-br-btn primary" data-go>Go</button>
                <button type="button" class="pos-br-btn" data-bookmark>★</button>
            </div>
            <div class="pos-br-bookmarks" id="pos-br-bookmarks"></div>
            <div class="pos-br-notice">Note: External sites sending X-Frame-Options or CSP frame-ancestors headers may block iframe embedding.</div>
            <iframe class="pos-br-frame" id="pos-br-frame" sandbox="allow-scripts allow-forms allow-same-origin" src="${this._escape(currentUrl)}"></iframe>
        `;
        this._root = root;

        const urlInput = root.querySelector('.pos-br-url');
        const frame = root.querySelector('#pos-br-frame');

        const navigate = (raw) => {
            const normalized = this._normalizeUrl(raw);
            if (normalized !== this._history[this._idx]) {
                this._history = this._history.slice(0, this._idx + 1);
                this._history.push(normalized);
                this._idx = this._history.length - 1;
            }
            urlInput.value = normalized;
            frame.src = normalized;
        };

        root.querySelector('[data-back]').addEventListener('click', () => {
            if (this._idx > 0) {
                this._idx -= 1;
                const u = this._history[this._idx];
                urlInput.value = u;
                frame.src = u;
            }
        });
        root.querySelector('[data-fwd]').addEventListener('click', () => {
            if (this._idx < this._history.length - 1) {
                this._idx += 1;
                const u = this._history[this._idx];
                urlInput.value = u;
                frame.src = u;
            }
        });
        root.querySelector('[data-reload]').addEventListener('click', () => {
            frame.src = this._history[this._idx] || 'about:blank';
        });
        root.querySelector('[data-go]').addEventListener('click', () => navigate(urlInput.value));
        urlInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') navigate(urlInput.value);
        });
        root.querySelector('[data-bookmark]').addEventListener('click', async () => {
            const target = this._normalizeUrl(urlInput.value);
            if (!this._bookmarks.some(b => b.url === target)) {
                this._bookmarks.push({ title: target, url: target });
                await this._saveBookmarks();
                this._renderBookmarks();
            }
        });

        this._renderBookmarks();
        return root;
    }

    /** @private */
    _normalizeUrl(raw) {
        const trimmed = String(raw || '').trim();
        if (!trimmed || trimmed === 'about:blank') return 'about:blank';
        if (/^https?:\/\//i.test(trimmed)) return trimmed;
        return `https://${trimmed}`;
    }

    /** @private */
    async _loadBookmarks() {
        const vfs = this.kernel.services.get('vfs');
        if (!vfs) return;
        try {
            if (await vfs.exists(BOOKMARKS_PATH)) {
                const parsed = await vfs.readJSON(BOOKMARKS_PATH);
                if (Array.isArray(parsed)) this._bookmarks = parsed;
            }
        } catch (_err) {
            this._bookmarks = [];
        }
    }

    /** @private */
    async _saveBookmarks() {
        const vfs = this.kernel.services.get('vfs');
        if (!vfs) return;
        await vfs.writeFile(BOOKMARKS_PATH, JSON.stringify(this._bookmarks, null, 2), {
            mimeType: 'application/json;charset=utf-8'
        });
    }

    /** @private */
    _renderBookmarks() {
        const bar = this._root?.querySelector('#pos-br-bookmarks');
        if (!bar) return;
        bar.innerHTML = this._bookmarks.map(b =>
            `<button type="button" class="pos-br-chip" data-url="${this._escape(b.url)}">${this._escape(b.title)}</button>`
        ).join('');
        bar.querySelectorAll('.pos-br-chip').forEach(btn => {
            btn.addEventListener('click', () => {
                const u = btn.getAttribute('data-url');
                const input = this._root?.querySelector('.pos-br-url');
                const frame = this._root?.querySelector('#pos-br-frame');
                if (input) input.value = u;
                if (frame) frame.src = u;
            });
        });
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-browser-style';
        if (document.getElementById(id)) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-br-root { display: flex; flex-direction: column; height: 100%; gap: 6px; }
            .pos-br-bar { display: flex; gap: 6px; }
            .pos-br-url { flex: 1; padding: 6px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.16); background: rgba(9,13,21,0.75); color: #f8fafc; font-size: 12px; }
            .pos-br-btn { padding: 6px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.16); background: rgba(255,255,255,0.08); color: #f8fafc; font-size: 12px; cursor: pointer; }
            .pos-br-btn.primary { background: #0284c7; border-color: #38bdf8; }
            .pos-br-bookmarks { display: flex; gap: 6px; flex-wrap: wrap; }
            .pos-br-chip { padding: 3px 8px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.06); color: #cbd5e1; font-size: 11px; cursor: pointer; }
            .pos-br-notice { font-size: 11px; color: #94a3b8; }
            .pos-br-frame { flex: 1; width: 100%; border: 1px solid rgba(255,255,255,0.12); border-radius: 10px; background: #ffffff; }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escape(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
}

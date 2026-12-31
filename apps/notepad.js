/**
 * ParallelOS Apps - Notepad
 */

export class NotepadApp {
    /**
     * @param {import('../kernel/kernel.js').Kernel} kernel
     * @param {string} [filePath='/Users/Guest/Documents/untitled.txt']
     */
    constructor(kernel, filePath = '/Users/Guest/Documents/untitled.txt') {
        this.kernel = kernel;
        this.filePath = filePath;
        this._root = null;
        this._dirty = false;
    }

    async openWindow(filePath) {
        if (filePath) this.filePath = filePath;
        const winMgr = this.kernel.services.get('windows');
        const view = await this.render();
        if (winMgr) {
            return winMgr.createWindow({
                title: `Notepad — ${this.filePath.split('/').pop()}`,
                icon: '✎',
                width: 620,
                height: 430,
                content: view,
                onClose: () => { this._root = null; }
            });
        }
        return view;
    }

    async render() {
        this._injectStyles();
        const root = document.createElement('div');
        root.className = 'pos-np-root';
        root.innerHTML = `
            <div class="pos-np-bar">
                <input type="text" class="pos-np-path" value="${this._escape(this.filePath)}" />
                <button type="button" class="pos-np-btn" data-load>Load</button>
                <button type="button" class="pos-np-btn primary" data-save>Save</button>
                <span class="pos-np-status" id="pos-np-status">Ready</span>
            </div>
            <textarea class="pos-np-area" id="pos-np-area" placeholder="Type notes..."></textarea>
            <footer class="pos-np-footer" id="pos-np-footer">0 chars · 0 lines</footer>
        `;
        this._root = root;

        const pathInput = root.querySelector('.pos-np-path');
        const area = root.querySelector('#pos-np-area');

        const updateStats = () => {
            const text = area.value;
            const lines = text ? text.split('\n').length : 0;
            const footer = root.querySelector('#pos-np-footer');
            if (footer) footer.textContent = `${text.length} chars · ${lines} lines${this._dirty ? ' · Modified' : ''}`;
        };

        const loadFile = async () => {
            const vfs = this.kernel.services.get('vfs');
            this.filePath = pathInput.value.trim() || this.filePath;
            if (!vfs) return;
            try {
                if (await vfs.exists(this.filePath)) {
                    area.value = await vfs.readText(this.filePath);
                    this._setStatus('Loaded');
                } else {
                    this._setStatus('New buffer');
                }
                this._dirty = false;
                updateStats();
            } catch (err) {
                this._setStatus(err.message || 'Load failed');
            }
        };

        root.querySelector('[data-load]').addEventListener('click', loadFile);
        root.querySelector('[data-save]').addEventListener('click', async () => {
            const vfs = this.kernel.services.get('vfs');
            this.filePath = pathInput.value.trim() || this.filePath;
            if (!vfs) return;
            try {
                await vfs.writeFile(this.filePath, area.value, { mimeType: 'text/plain;charset=utf-8' });
                this._dirty = false;
                this._setStatus('Saved to VFS');
                updateStats();
            } catch (err) {
                this._setStatus(err.message || 'Save failed');
            }
        });

        area.addEventListener('input', () => {
            this._dirty = true;
            updateStats();
        });

        await loadFile();
        return root;
    }

    /** @private */
    _setStatus(text) {
        const el = this._root?.querySelector('#pos-np-status');
        if (el) el.textContent = text;
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-notepad-style';
        if (document.getElementById(id)) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-np-root { display: flex; flex-direction: column; height: 100%; gap: 8px; }
            .pos-np-bar { display: flex; gap: 6px; align-items: center; }
            .pos-np-path { flex: 1; padding: 6px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.16); background: rgba(9,13,21,0.75); color: #f8fafc; font-size: 12px; }
            .pos-np-btn { padding: 6px 11px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.16); background: rgba(255,255,255,0.08); color: #f8fafc; font-size: 12px; cursor: pointer; }
            .pos-np-btn.primary { background: #0284c7; border-color: #38bdf8; }
            .pos-np-status { font-size: 11.5px; color: #7dd3fc; min-width: 72px; text-align: right; }
            .pos-np-area { flex: 1; resize: none; padding: 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.12); background: rgba(9,13,21,0.65); color: #f8fafc; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; line-height: 1.5; outline: none; }
            .pos-np-footer { font-size: 11.5px; color: #94a3b8; }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escape(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
}

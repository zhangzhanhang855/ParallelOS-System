/**
 * ParallelOS Apps - Image Viewer
 * Displays VFS images with zoom, rotation, and automatic object-URL cleanup.
 */

export class ImageViewerApp {
    /**
     * @param {import('../kernel/kernel.js').Kernel} kernel
     * @param {string} [filePath='']
     */
    constructor(kernel, filePath = '') {
        this.kernel = kernel;
        this.filePath = filePath;
        this._scale = 1;
        this._rotation = 0;
        this._objectUrl = null;
        this._root = null;
    }

    async openWindow(filePath) {
        if (filePath) this.filePath = filePath;
        const winMgr = this.kernel.services.get('windows');
        const view = await this.render();
        if (winMgr) {
            return winMgr.createWindow({
                title: this.filePath ? `Image Viewer — ${this.filePath.split('/').pop()}` : 'Image Viewer',
                icon: '🖼',
                width: 680,
                height: 480,
                content: view,
                onClose: () => this.destroy()
            });
        }
        return view;
    }

    async render() {
        this._injectStyles();
        const root = document.createElement('div');
        root.className = 'pos-iv-root';
        root.innerHTML = `
            <div class="pos-iv-bar">
                <input type="text" class="pos-iv-path" value="${this._escape(this.filePath)}" placeholder="/Users/Guest/Pictures/photo.png" />
                <button type="button" class="pos-iv-btn" data-load>Load</button>
                <button type="button" class="pos-iv-btn" data-zoom-out>-</button>
                <button type="button" class="pos-iv-btn" data-zoom-in>+</button>
                <button type="button" class="pos-iv-btn" data-rotate>Rotate</button>
                <button type="button" class="pos-iv-btn" data-reset>Reset</button>
            </div>
            <div class="pos-iv-stage" id="pos-iv-stage">
                <div class="pos-iv-empty" id="pos-iv-empty">Enter a VFS image path and click Load.</div>
                <img id="pos-iv-img" class="pos-iv-img" alt="Preview" hidden />
            </div>
            <footer class="pos-iv-status" id="pos-iv-status">Ready</footer>
        `;
        this._root = root;

        const pathInput = root.querySelector('.pos-iv-path');
        const applyTransform = () => {
            const img = root.querySelector('#pos-iv-img');
            if (!img) return;
            img.style.transform = `scale(${this._scale}) rotate(${this._rotation}deg)`;
            this._setStatus(`${Math.round(this._scale * 100)}% · ${this._rotation}deg`);
        };

        root.querySelector('[data-load]').addEventListener('click', () => this.loadPath(pathInput.value.trim()));
        pathInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') this.loadPath(pathInput.value.trim());
        });
        root.querySelector('[data-zoom-in]').addEventListener('click', () => {
            this._scale = Math.min(4, Number((this._scale + 0.25).toFixed(2)));
            applyTransform();
        });
        root.querySelector('[data-zoom-out]').addEventListener('click', () => {
            this._scale = Math.max(0.25, Number((this._scale - 0.25).toFixed(2)));
            applyTransform();
        });
        root.querySelector('[data-rotate]').addEventListener('click', () => {
            this._rotation = (this._rotation + 90) % 360;
            applyTransform();
        });
        root.querySelector('[data-reset]').addEventListener('click', () => {
            this._scale = 1;
            this._rotation = 0;
            applyTransform();
        });

        if (this.filePath) {
            await this.loadPath(this.filePath);
        }
        return root;
    }

    async loadPath(targetPath) {
        if (!targetPath) return;
        const vfs = this.kernel.services.get('vfs');
        if (!vfs) {
            this._setStatus('VFS service is not mounted.');
            return;
        }
        try {
            const blob = await vfs.readBlob(targetPath);
            this._revokeUrl();
            this._objectUrl = URL.createObjectURL(blob);
            this.filePath = targetPath;
            this._scale = 1;
            this._rotation = 0;

            const img = this._root?.querySelector('#pos-iv-img');
            const empty = this._root?.querySelector('#pos-iv-empty');
            if (img) {
                img.src = this._objectUrl;
                img.hidden = false;
                img.style.transform = 'scale(1) rotate(0deg)';
            }
            if (empty) empty.hidden = true;
            this._setStatus(`Loaded ${targetPath} (${blob.size} B)`);
        } catch (err) {
            this._setStatus(err.message || 'Failed to load image');
        }
    }

    destroy() {
        this._revokeUrl();
        this._root = null;
    }

    /** @private */
    _revokeUrl() {
        if (this._objectUrl) {
            URL.revokeObjectURL(this._objectUrl);
            this._objectUrl = null;
        }
    }

    /** @private */
    _setStatus(text) {
        const el = this._root?.querySelector('#pos-iv-status');
        if (el) el.textContent = text;
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-image-viewer-style';
        if (document.getElementById(id)) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-iv-root { display: flex; flex-direction: column; height: 100%; gap: 8px; }
            .pos-iv-bar { display: flex; gap: 6px; align-items: center; }
            .pos-iv-path { flex: 1; padding: 6px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.16); background: rgba(9,13,21,0.75); color: #f8fafc; font-size: 12px; }
            .pos-iv-btn { padding: 6px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.16); background: rgba(255,255,255,0.08); color: #f8fafc; font-size: 12px; cursor: pointer; }
            .pos-iv-stage { flex: 1; overflow: auto; display: grid; place-items: center; border-radius: 10px; border: 1px solid rgba(255,255,255,0.08); background: rgba(4,7,13,0.75); }
            .pos-iv-img { max-width: 92%; max-height: 92%; transition: transform 0.16s ease; }
            .pos-iv-empty { font-size: 12.5px; color: #94a3b8; }
            .pos-iv-status { font-size: 11.5px; color: #94a3b8; }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escape(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
}

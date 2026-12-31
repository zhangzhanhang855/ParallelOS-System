/**
 * ParallelOS Apps - Audio & Video Media Player
 */

export class MediaPlayerApp {
    /**
     * @param {import('../kernel/kernel.js').Kernel} kernel
     * @param {Array<{ title: string, source: string, isVfs?: boolean, kind?: 'audio'|'video' }>} [playlist]
     */
    constructor(kernel, playlist = []) {
        this.kernel = kernel;
        this.playlist = [...playlist];
        this._currentIdx = -1;
        this._objectUrl = null;
        this._root = null;
    }

    openWindow() {
        const winMgr = this.kernel.services.get('windows');
        const view = this.render();
        if (winMgr) {
            return winMgr.createWindow({
                title: 'Media Player',
                icon: '▶',
                width: 640,
                height: 440,
                content: view,
                onClose: () => this.destroy()
            });
        }
        return view;
    }

    render() {
        this._injectStyles();
        const root = document.createElement('div');
        root.className = 'pos-mp-root';
        root.innerHTML = `
            <div class="pos-mp-bar">
                <input type="text" class="pos-mp-input" placeholder="VFS path (/Users/Guest/Music/track.mp3) or https:// URL" />
                <select class="pos-mp-kind">
                    <option value="audio">Audio</option>
                    <option value="video">Video</option>
                </select>
                <button type="button" class="pos-mp-btn primary" data-add>Add &amp; Play</button>
            </div>
            <div class="pos-mp-stage" id="pos-mp-stage"></div>
            <div class="pos-mp-queue" id="pos-mp-queue"></div>
            <footer class="pos-mp-status" id="pos-mp-status">Queue empty</footer>
        `;
        this._root = root;

        const input = root.querySelector('.pos-mp-input');
        const kindSel = root.querySelector('.pos-mp-kind');

        root.querySelector('[data-add]').addEventListener('click', async () => {
            const raw = input.value.trim();
            if (!raw) return;
            const isVfs = raw.startsWith('/');
            const kind = kindSel.value === 'video' ? 'video' : 'audio';
            this.playlist.push({
                title: raw.split('/').pop() || raw,
                source: raw,
                isVfs,
                kind
            });
            input.value = '';
            await this.playIndex(this.playlist.length - 1);
        });

        this._renderQueue();
        if (this.playlist.length > 0) {
            this.playIndex(0);
        }
        return root;
    }

    async playIndex(index) {
        const item = this.playlist[index];
        if (!item || !this._root) return;
        this._currentIdx = index;

        this._revokeUrl();
        let src = item.source;

        if (item.isVfs) {
            const vfs = this.kernel.services.get('vfs');
            if (!vfs) {
                this._setStatus('VFS service is not mounted.');
                return;
            }
            try {
                const blob = await vfs.readBlob(item.source);
                this._objectUrl = URL.createObjectURL(blob);
                src = this._objectUrl;
            } catch (err) {
                this._setStatus(err.message || 'Failed to read VFS media');
                return;
            }
        }

        const stage = this._root.querySelector('#pos-mp-stage');
        if (stage) {
            if (item.kind === 'video') {
                stage.innerHTML = `<video class="pos-mp-el" controls autoplay src="${this._escape(src)}"></video>`;
            } else {
                stage.innerHTML = `
                    <div class="pos-mp-audio-card">
                        <div class="pos-mp-audio-title">${this._escape(item.title)}</div>
                        <audio class="pos-mp-el" controls autoplay src="${this._escape(src)}"></audio>
                    </div>
                `;
            }
        }

        this._setStatus(`Playing: ${item.title}`);
        this._renderQueue();
    }

    destroy() {
        this._revokeUrl();
        this._root = null;
    }

    /** @private */
    _renderQueue() {
        const q = this._root?.querySelector('#pos-mp-queue');
        if (!q) return;
        if (!this.playlist.length) {
            q.innerHTML = `<div class="pos-mp-empty">No items in queue</div>`;
            return;
        }
        q.innerHTML = this.playlist.map((item, idx) => `
            <button type="button" class="pos-mp-item ${idx === this._currentIdx ? 'active' : ''}" data-idx="${idx}">
                <span>${item.kind === 'video' ? '🎬' : '🎵'} ${this._escape(item.title)}</span>
                <span>${item.isVfs ? 'VFS' : 'URL'}</span>
            </button>
        `).join('');

        q.querySelectorAll('.pos-mp-item').forEach(btn => {
            btn.addEventListener('click', () => this.playIndex(Number(btn.getAttribute('data-idx'))));
        });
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
        const el = this._root?.querySelector('#pos-mp-status');
        if (el) el.textContent = text;
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-media-player-style';
        if (document.getElementById(id)) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-mp-root { display: flex; flex-direction: column; height: 100%; gap: 8px; }
            .pos-mp-bar { display: flex; gap: 6px; }
            .pos-mp-input { flex: 1; padding: 6px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.16); background: rgba(9,13,21,0.75); color: #f8fafc; font-size: 12px; }
            .pos-mp-kind { padding: 6px 8px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.16); background: rgba(9,13,21,0.75); color: #f8fafc; font-size: 12px; }
            .pos-mp-btn { padding: 6px 12px; border-radius: 8px; border: 1px solid #38bdf8; background: #0284c7; color: #fff; font-size: 12px; cursor: pointer; }
            .pos-mp-stage { flex: 1; min-height: 150px; display: grid; place-items: center; border-radius: 10px; border: 1px solid rgba(255,255,255,0.08); background: rgba(4,7,13,0.72); padding: 10px; }
            .pos-mp-el { width: 100%; max-height: 100%; }
            .pos-mp-audio-card { width: 100%; display: flex; flex-direction: column; gap: 10px; align-items: center; }
            .pos-mp-audio-title { font-size: 14px; font-weight: 600; }
            .pos-mp-queue { max-height: 112px; overflow: auto; display: flex; flex-direction: column; gap: 4px; }
            .pos-mp-item { display: flex; justify-content: space-between; padding: 6px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.05); color: #e2e8f0; font-size: 12px; cursor: pointer; }
            .pos-mp-item.active { border-color: #38bdf8; background: rgba(56,189,248,0.2); }
            .pos-mp-empty, .pos-mp-status { font-size: 11.5px; color: #94a3b8; }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escape(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
}

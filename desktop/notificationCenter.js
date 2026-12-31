/**
 * ParallelOS Desktop - Notification Center & Non-Blocking Toasts
 */

export class NotificationCenter {
    /**
     * @param {Object} options
     * @param {import('../kernel/kernel.js').Kernel} options.kernel
     * @param {HTMLElement} [options.container]
     */
    constructor(options) {
        this.kernel = options.kernel;
        this.container = options.container || document.body;
        this.doNotDisturb = false;
        this._items = [];
        this._drawerOpen = false;
        this._toastHost = null;
        this._drawerEl = null;
        this._unsub = null;
    }

    init() {
        this._injectStyles();
        if (!this._toastHost) {
            this._toastHost = document.createElement('div');
            this._toastHost.className = 'pos-toast-host';
            this.container.appendChild(this._toastHost);
        }
        if (!this._drawerEl) {
            this._drawerEl = document.createElement('aside');
            this._drawerEl.className = 'pos-notif-drawer';
            this._drawerEl.hidden = true;
            this.container.appendChild(this._drawerEl);
        }

        if (!this._unsub) {
            this._unsub = this.kernel.eventBus.on('notification:push', (payload) => {
                this.push(payload || {});
            });
        }
        this._renderDrawer();
    }

    destroy() {
        if (this._unsub) {
            this._unsub();
            this._unsub = null;
        }
        this._toastHost?.remove();
        this._drawerEl?.remove();
        this._toastHost = null;
        this._drawerEl = null;
    }

    push({ title = 'ParallelOS', body = '', source = 'System', ttlMs = 4200 } = {}) {
        const entry = {
            id: `ntf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            title: String(title),
            body: String(body),
            source: String(source),
            createdAt: Date.now(),
            read: false
        };
        this._items.unshift(entry);
        this._items = this._items.slice(0, 100);
        this._renderDrawer();

        if (!this.doNotDisturb && this._toastHost) {
            const toast = document.createElement('div');
            toast.className = 'pos-toast';
            toast.innerHTML = `
                <div class="pos-toast-src">${this._escape(entry.source)}</div>
                <div class="pos-toast-title">${this._escape(entry.title)}</div>
                <div class="pos-toast-body">${this._escape(entry.body)}</div>
            `;
            toast.addEventListener('click', () => toast.remove());
            this._toastHost.appendChild(toast);
            setTimeout(() => toast.remove(), ttlMs);
        }

        this.kernel.eventBus.emit('notification:updated', { count: this._items.length });
        return entry;
    }

    toggleDrawer(forceState) {
        if (!this._drawerEl) return;
        this._drawerOpen = typeof forceState === 'boolean' ? forceState : !this._drawerOpen;
        this._drawerEl.hidden = !this._drawerOpen;
        if (this._drawerOpen) {
            this._items.forEach(i => { i.read = true; });
            this._renderDrawer();
        }
    }

    setDoNotDisturb(enabled) {
        this.doNotDisturb = Boolean(enabled);
        this.kernel.eventBus.emit('notification:dnd', { enabled: this.doNotDisturb });
    }

    clearAll() {
        this._items = [];
        this._renderDrawer();
        this.kernel.eventBus.emit('notification:updated', { count: 0 });
    }

    list() {
        return [...this._items];
    }

    /** @private */
    _renderDrawer() {
        if (!this._drawerEl) return;
        this._drawerEl.innerHTML = `
            <div class="pos-notif-head">
                <strong>Notifications (${this._items.length})</strong>
                <div class="pos-notif-head-actions">
                    <button type="button" class="pos-notif-btn" data-clear>Clear</button>
                    <button type="button" class="pos-notif-btn" data-close>✕</button>
                </div>
            </div>
            <div class="pos-notif-list">
                ${this._items.length
                    ? this._items.map(i => `
                        <div class="pos-notif-item">
                            <div class="pos-toast-src">${this._escape(i.source)}</div>
                            <div class="pos-toast-title">${this._escape(i.title)}</div>
                            <div class="pos-toast-body">${this._escape(i.body)}</div>
                        </div>
                    `).join('')
                    : '<div class="pos-notif-empty">No notifications</div>'}
            </div>
        `;
        this._drawerEl.querySelector('[data-clear]')?.addEventListener('click', () => this.clearAll());
        this._drawerEl.querySelector('[data-close]')?.addEventListener('click', () => this.toggleDrawer(false));
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-notif-center-style';
        if (document.getElementById(id)) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-toast-host { position: fixed; top: 14px; right: 14px; z-index: 99970; display: flex; flex-direction: column; gap: 8px; width: min(320px, calc(100vw - 28px)); pointer-events: none; }
            .pos-toast { pointer-events: auto; padding: 11px 14px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.16); background: rgba(15,20,31,0.88); backdrop-filter: blur(20px); color: #f8fafc; box-shadow: 0 14px 36px rgba(0,0,0,0.42); cursor: pointer; }
            .pos-toast-src { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #7dd3fc; }
            .pos-toast-title { font-size: 13px; font-weight: 600; margin-top: 2px; }
            .pos-toast-body { font-size: 12px; color: #cbd5e1; margin-top: 2px; }
            .pos-notif-drawer { position: fixed; top: 14px; right: 14px; bottom: 72px; z-index: 99975; width: min(350px, calc(100vw - 28px)); border-radius: 18px; border: 1px solid rgba(255,255,255,0.16); background: rgba(15,20,31,0.92); backdrop-filter: blur(24px); color: #f8fafc; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 24px 60px rgba(0,0,0,0.52); }
            .pos-notif-head { padding: 12px 14px; display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.1); font-size: 13px; }
            .pos-notif-head-actions { display: flex; gap: 6px; }
            .pos-notif-btn { padding: 4px 9px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.16); background: rgba(255,255,255,0.08); color: #f8fafc; font-size: 11px; cursor: pointer; }
            .pos-notif-list { flex: 1; overflow-y: auto; padding: 10px; display: flex; flex-direction: column; gap: 8px; }
            .pos-notif-item { padding: 10px 12px; border-radius: 12px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.08); }
            .pos-notif-empty { padding: 24px; text-align: center; font-size: 12px; color: #94a3b8; }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escape(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
}

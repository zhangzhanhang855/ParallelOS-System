/**
 * ParallelOS Desktop - Control Center Popover
 */

export class ControlCenter {
    /**
     * @param {Object} options
     * @param {import('../kernel/kernel.js').Kernel} options.kernel
     * @param {import('./notificationCenter.js').NotificationCenter} [options.notifications]
     * @param {HTMLElement} [options.container]
     */
    constructor(options) {
        this.kernel = options.kernel;
        this.notifications = options.notifications || null;
        this.container = options.container || document.body;
        this._el = null;
        this._open = false;
    }

    init() {
        this._injectStyles();
        if (!this._el) {
            this._el = document.createElement('div');
            this._el.className = 'pos-cc-panel';
            this._el.hidden = true;
            this.container.appendChild(this._el);
        }
        this._render();
    }

    destroy() {
        this._el?.remove();
        this._el = null;
    }

    toggle(forceState) {
        if (!this._el) this.init();
        this._open = typeof forceState === 'boolean' ? forceState : !this._open;
        this._el.hidden = !this._open;
        if (this._open) this._render();
    }

    /** @private */
    _render() {
        if (!this._el) return;
        const accounts = this.kernel.services.get('accounts');
        const network = this.kernel.services.get('network');
        const theme = accounts ? accounts.getPreferences().theme : 'dark';
        const online = network ? network.online : navigator.onLine;
        const dnd = this.notifications ? this.notifications.doNotDisturb : false;

        this._el.innerHTML = `
            <div class="pos-cc-title">Control Center</div>
            <div class="pos-cc-grid">
                <button type="button" class="pos-cc-tile ${theme === 'monochrome' ? 'active' : ''}" data-cc="theme">
                    <span>Theme</span>
                    <strong>${this._escape(theme)}</strong>
                </button>
                <button type="button" class="pos-cc-tile ${dnd ? 'active' : ''}" data-cc="dnd">
                    <span>Focus / DND</span>
                    <strong>${dnd ? 'On' : 'Off'}</strong>
                </button>
                <button type="button" class="pos-cc-tile ${online ? 'active' : ''}" data-cc="net">
                    <span>Network</span>
                    <strong>${online ? 'Online' : 'Offline'}</strong>
                </button>
                <button type="button" class="pos-cc-tile" data-cc="lock">
                    <span>Session</span>
                    <strong>Lock Now</strong>
                </button>
            </div>
            <div class="pos-cc-foot">
                <button type="button" class="pos-cc-link" data-cc="notif">Open Notifications</button>
            </div>
        `;

        this._el.querySelector('[data-cc="theme"]')?.addEventListener('click', async () => {
            if (!accounts) return;
            const order = ['dark', 'monochrome', 'light'];
            const next = order[(order.indexOf(theme) + 1) % order.length];
            await accounts.updatePreferences({ theme: next });
            this._render();
        });

        this._el.querySelector('[data-cc="dnd"]')?.addEventListener('click', () => {
            if (!this.notifications) return;
            this.notifications.setDoNotDisturb(!this.notifications.doNotDisturb);
            this._render();
        });

        this._el.querySelector('[data-cc="lock"]')?.addEventListener('click', () => {
            this.toggle(false);
            this.kernel.services.get('session')?.lock();
        });

        this._el.querySelector('[data-cc="notif"]')?.addEventListener('click', () => {
            this.toggle(false);
            this.notifications?.toggleDrawer(true);
        });
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-control-center-style';
        if (document.getElementById(id)) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-cc-panel { position: fixed; right: 14px; bottom: 72px; z-index: 99975; width: 288px; padding: 14px; border-radius: 18px; border: 1px solid rgba(255,255,255,0.16); background: rgba(15,20,31,0.92); backdrop-filter: blur(24px); color: #f8fafc; box-shadow: 0 24px 60px rgba(0,0,0,0.52); }
            .pos-cc-title { font-size: 13px; font-weight: 600; margin-bottom: 10px; }
            .pos-cc-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
            .pos-cc-tile { padding: 10px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.05); color: #f8fafc; display: flex; flex-direction: column; gap: 3px; text-align: left; cursor: pointer; font-size: 11px; }
            .pos-cc-tile.active { border-color: #38bdf8; background: rgba(56,189,248,0.2); }
            .pos-cc-tile strong { font-size: 12.5px; }
            .pos-cc-foot { margin-top: 10px; display: flex; justify-content: flex-end; }
            .pos-cc-link { background: none; border: none; color: #7dd3fc; font-size: 12px; cursor: pointer; text-decoration: underline; }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escape(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
}

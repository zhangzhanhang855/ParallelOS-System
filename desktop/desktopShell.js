/**
 * ParallelOS Desktop - Desktop Shell, Taskbar & Start Menu
 */

export class DesktopShell {
    /**
     * @param {Object} options
     * @param {import('../kernel/kernel.js').Kernel} options.kernel
     * @param {HTMLElement} [options.container]
     */
    constructor(options) {
        this.kernel = options.kernel;
        this.container = options.container || document.body;

        this._root = null;
        this._startOpen = false;
        this._clockTimer = null;
        this._unsubs = [];

        /** @type {Map<string, { id: string, title: string, icon: string, category: string, launch: Function }>} */
        this._apps = new Map();

        /** @type {Map<string, { id: string, title: string, icon: string, minimized: boolean, focused: boolean }>} */
        this._windows = new Map();

        this._wallpaperCss = 'radial-gradient(circle at 18% 20%, rgba(56, 189, 248, 0.28), transparent 45%), radial-gradient(circle at 82% 76%, rgba(14, 165, 233, 0.2), transparent 50%), linear-gradient(155deg, #090d16 0%, #111827 55%, #0b1220 100%)';
    }

    /**
     * Register a launchable app entry in the Start Menu and taskbar ecosystem.
     * @param {{ id: string, title: string, icon?: string, category?: string, launch: Function }} app
     */
    registerApp(app) {
        if (!app || !app.id || typeof app.launch !== 'function') {
            throw new Error('DesktopShell.registerApp: app requires id, title, and launch()');
        }
        this._apps.set(app.id, {
            id: app.id,
            title: app.title || app.id,
            icon: app.icon || '◆',
            category: app.category || 'System',
            launch: app.launch
        });
        this.kernel.eventBus.emit('app:registered', { id: app.id, title: app.title });
        this._renderStartApps();
    }

    listApps() {
        return Array.from(this._apps.values());
    }

    setWallpaper(cssBackground) {
        if (typeof cssBackground === 'string' && cssBackground.trim()) {
            this._wallpaperCss = cssBackground;
            if (this._root) {
                const wp = this._root.querySelector('#pos-desktop-wallpaper');
                if (wp) wp.style.background = this._wallpaperCss;
            }
        }
    }

    mount() {
        if (this._root) {
            this._syncTheme();
            return this._root;
        }

        this._injectStyles();

        const root = document.createElement('div');
        root.className = 'pos-desktop-root';
        root.innerHTML = `
            <div id="pos-desktop-wallpaper" class="pos-desktop-wallpaper" style="background:${this._escapeAttr(this._wallpaperCss)}"></div>
            <main id="pos-desktop-workspace" class="pos-desktop-workspace" aria-label="ParallelOS Desktop">
                <div id="pos-desktop-icons" class="pos-desktop-icons"></div>
                <div id="pos-window-layer" class="pos-window-layer"></div>
            </main>

            <section id="pos-start-menu" class="pos-start-menu" aria-label="Start Menu" hidden>
                <div class="pos-start-header">
                    <input id="pos-start-search" type="search" placeholder="Search apps & actions..." autocomplete="off" />
                </div>
                <div id="pos-start-apps" class="pos-start-apps"></div>
                <div class="pos-start-footer">
                    <div class="pos-start-user" id="pos-start-user">Guest</div>
                    <div class="pos-start-power">
                        <button type="button" id="pos-act-lock" title="Lock">Lock</button>
                        <button type="button" id="pos-act-reboot" title="Restart">Restart</button>
                        <button type="button" id="pos-act-shutdown" class="danger" title="Shutdown">Off</button>
                    </div>
                </div>
            </section>

            <footer class="pos-taskbar" role="navigation" aria-label="Taskbar">
                <button type="button" id="pos-start-btn" class="pos-start-btn" aria-expanded="false">
                    <span class="pos-start-mark">P</span>
                    <span>Start</span>
                </button>
                <div id="pos-taskbar-items" class="pos-taskbar-items"></div>
                <div class="pos-tray">
                    <button type="button" id="pos-tray-lock" class="pos-tray-btn" title="Lock Session">Lock</button>
                    <div class="pos-tray-clock">
                        <span id="pos-tray-time">--:--</span>
                        <span id="pos-tray-date"></span>
                    </div>
                </div>
            </footer>
        `;

        this._root = root;
        this.container.appendChild(root);

        this._bindUI();
        this._bindBusEvents();
        this._syncTheme();
        this._renderStartApps();
        this._renderTaskbar();
        this._startClock();

        this.kernel.eventBus.emit('desktop:mounted');
        return root;
    }

    unmount() {
        if (this._clockTimer) {
            clearInterval(this._clockTimer);
            this._clockTimer = null;
        }
        while (this._unsubs.length) {
            const off = this._unsubs.pop();
            if (typeof off === 'function') off();
        }
        if (this._root && this._root.parentNode) {
            this._root.parentNode.removeChild(this._root);
        }
        this._root = null;
    }

    getWorkspaceElements() {
        if (!this._root) return { iconsLayer: null, windowLayer: null };
        return {
            iconsLayer: this._root.querySelector('#pos-desktop-icons'),
            windowLayer: this._root.querySelector('#pos-window-layer')
        };
    }

    toggleStartMenu(forceState) {
        if (!this._root) return;
        this._startOpen = typeof forceState === 'boolean' ? forceState : !this._startOpen;
        const menu = this._root.querySelector('#pos-start-menu');
        const btn = this._root.querySelector('#pos-start-btn');
        if (menu) menu.hidden = !this._startOpen;
        if (btn) btn.setAttribute('aria-expanded', String(this._startOpen));
        if (this._startOpen) {
            const search = this._root.querySelector('#pos-start-search');
            if (search) {
                search.value = '';
                this._renderStartApps('');
                search.focus();
            }
            this._refreshUserBadge();
        }
    }

    /** @private */
    _bindUI() {
        const startBtn = this._root.querySelector('#pos-start-btn');
        const searchInput = this._root.querySelector('#pos-start-search');
        const lockBtn = this._root.querySelector('#pos-act-lock');
        const trayLockBtn = this._root.querySelector('#pos-tray-lock');
        const rebootBtn = this._root.querySelector('#pos-act-reboot');
        const shutdownBtn = this._root.querySelector('#pos-act-shutdown');

        startBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleStartMenu();
        });

        searchInput.addEventListener('input', () => {
            this._renderStartApps(searchInput.value);
        });

        const triggerLock = () => {
            this.toggleStartMenu(false);
            const session = this.kernel.services.get('session');
            if (session) session.lock();
        };

        lockBtn.addEventListener('click', triggerLock);
        trayLockBtn.addEventListener('click', triggerLock);

        rebootBtn.addEventListener('click', async () => {
            this.toggleStartMenu(false);
            await this.kernel.reboot();
        });

        shutdownBtn.addEventListener('click', async () => {
            this.toggleStartMenu(false);
            await this.kernel.shutdown();
        });

        this._root.addEventListener('click', (e) => {
            if (this._startOpen && !e.target.closest('#pos-start-menu') && !e.target.closest('#pos-start-btn')) {
                this.toggleStartMenu(false);
            }
        });
    }

    /** @private */
    _bindBusEvents() {
        const bus = this.kernel.eventBus;

        this._unsubs.push(
            bus.on('window:opened', (win) => {
                if (!win || !win.id) return;
                this._windows.set(win.id, {
                    id: win.id,
                    title: win.title || 'Window',
                    icon: win.icon || '□',
                    minimized: Boolean(win.minimized),
                    focused: true
                });
                for (const [id, item] of this._windows.entries()) {
                    item.focused = id === win.id;
                }
                this._renderTaskbar();
            }),
            bus.on('window:focused', ({ id }) => {
                if (!this._windows.has(id)) return;
                for (const [wid, item] of this._windows.entries()) {
                    item.focused = wid === id;
                    if (wid === id) item.minimized = false;
                }
                this._renderTaskbar();
            }),
            bus.on('window:minimized', ({ id, minimized }) => {
                const item = this._windows.get(id);
                if (!item) return;
                item.minimized = minimized !== false;
                if (item.minimized) item.focused = false;
                this._renderTaskbar();
            }),
            bus.on('window:closed', ({ id }) => {
                this._windows.delete(id);
                this._renderTaskbar();
            }),
            bus.on('account:preferences_updated', () => this._syncTheme()),
            bus.on('session:unlocked', () => {
                this._syncTheme();
                this._refreshUserBadge();
            })
        );
    }

    /** @private */
    _syncTheme() {
        if (!this._root) return;
        const accounts = this.kernel.services.get('accounts');
        const theme = accounts ? accounts.getPreferences().theme : 'dark';
        this._root.setAttribute('data-theme', theme || 'dark');
        this._refreshUserBadge();
    }

    /** @private */
    _refreshUserBadge() {
        if (!this._root) return;
        const el = this._root.querySelector('#pos-start-user');
        if (!el) return;
        const accounts = this.kernel.services.get('accounts');
        const active = accounts ? accounts.getActiveUser() : null;
        el.textContent = active ? `${active.displayName} (@${active.username})` : 'Guest Session';
    }

    /** @private */
    _renderStartApps(query = '') {
        if (!this._root) return;
        const listEl = this._root.querySelector('#pos-start-apps');
        if (!listEl) return;

        const q = String(query || '').trim().toLowerCase();
        const apps = this.listApps().filter(app =>
            !q || app.title.toLowerCase().includes(q) || app.category.toLowerCase().includes(q)
        );

        if (apps.length === 0) {
            listEl.innerHTML = `<div class="pos-start-empty">No matching applications</div>`;
            return;
        }

        listEl.innerHTML = apps.map(app => `
            <button type="button" class="pos-start-app" data-app-id="${this._escapeAttr(app.id)}">
                <span class="pos-start-app-icon">${this._escapeHtml(app.icon)}</span>
                <span class="pos-start-app-meta">
                    <span class="pos-start-app-title">${this._escapeHtml(app.title)}</span>
                    <span class="pos-start-app-cat">${this._escapeHtml(app.category)}</span>
                </span>
            </button>
        `).join('');

        listEl.querySelectorAll('.pos-start-app').forEach(btn => {
            btn.addEventListener('click', async () => {
                const appId = btn.getAttribute('data-app-id');
                const app = this._apps.get(appId);
                this.toggleStartMenu(false);
                if (app) {
                    await app.launch(this.kernel);
                }
            });
        });
    }

    /** @private */
    _renderTaskbar() {
        if (!this._root) return;
        const bar = this._root.querySelector('#pos-taskbar-items');
        if (!bar) return;

        const items = Array.from(this._windows.values());
        bar.innerHTML = items.map(win => `
            <button
                type="button"
                class="pos-task-item ${win.focused ? 'active' : ''} ${win.minimized ? 'minimized' : ''}"
                data-win-id="${this._escapeAttr(win.id)}"
            >
                <span>${this._escapeHtml(win.icon)}</span>
                <span>${this._escapeHtml(win.title)}</span>
            </button>
        `).join('');

        bar.querySelectorAll('.pos-task-item').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-win-id');
                const item = this._windows.get(id);
                if (!item) return;
                if (item.minimized) {
                    this.kernel.eventBus.emit('window:restore_request', { id });
                } else {
                    this.kernel.eventBus.emit('window:focus_request', { id });
                }
            });
        });
    }

    /** @private */
    _startClock() {
        if (this._clockTimer) clearInterval(this._clockTimer);
        const update = () => {
            if (!this._root) return;
            const now = new Date();
            const t = this._root.querySelector('#pos-tray-time');
            const d = this._root.querySelector('#pos-tray-date');
            if (t) t.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            if (d) d.textContent = now.toLocaleDateString([], { month: 'short', day: 'numeric' });
        };
        update();
        this._clockTimer = setInterval(update, 1000);
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-desktop-shell-style';
        if (document.getElementById(id)) return;

        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-desktop-root {
                position: fixed;
                inset: 0;
                overflow: hidden;
                display: flex;
                flex-direction: column;
                font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
                color: #f3f6fb;
            }
            .pos-desktop-root[data-theme="light"] {
                color: #0f172a;
            }
            .pos-desktop-wallpaper {
                position: absolute;
                inset: 0;
                z-index: 0;
            }
            .pos-desktop-workspace {
                position: relative;
                z-index: 1;
                flex: 1;
                overflow: hidden;
            }
            .pos-desktop-icons {
                position: relative;
                width: 100%;
                height: 100%;
                padding: 18px;
                display: grid;
                grid-template-columns: repeat(auto-fill, 88px);
                grid-auto-rows: 96px;
                gap: 10px;
                align-content: start;
                pointer-events: none;
            }
            .pos-window-layer {
                position: absolute;
                inset: 0;
                pointer-events: none;
            }
            .pos-window-layer > * {
                pointer-events: auto;
            }
            .pos-taskbar {
                position: relative;
                z-index: 20;
                height: 50px;
                margin: 0 12px 10px;
                padding: 0 10px;
                border-radius: 16px;
                display: flex;
                align-items: center;
                gap: 8px;
                background: rgba(15, 20, 31, 0.72);
                border: 1px solid rgba(255, 255, 255, 0.14);
                backdrop-filter: blur(22px);
                -webkit-backdrop-filter: blur(22px);
            }
            .pos-start-btn {
                display: inline-flex;
                align-items: center;
                gap: 8px;
                padding: 7px 14px;
                border-radius: 11px;
                border: 1px solid rgba(125, 211, 252, 0.35);
                background: rgba(2, 132, 199, 0.28);
                color: #f8fafc;
                font-size: 13px;
                font-weight: 600;
                cursor: pointer;
            }
            .pos-start-mark {
                width: 18px;
                height: 18px;
                border-radius: 6px;
                display: grid;
                place-items: center;
                background: #38bdf8;
                color: #06101c;
                font-size: 11px;
                font-weight: 800;
            }
            .pos-taskbar-items {
                flex: 1;
                display: flex;
                align-items: center;
                gap: 6px;
                overflow-x: auto;
            }
            .pos-task-item {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                padding: 6px 12px;
                border-radius: 10px;
                border: 1px solid rgba(255, 255, 255, 0.1);
                background: rgba(255, 255, 255, 0.06);
                color: #e2e8f0;
                font-size: 12px;
                cursor: pointer;
                white-space: nowrap;
            }
            .pos-task-item.active {
                border-color: rgba(56, 189, 248, 0.65);
                background: rgba(56, 189, 248, 0.2);
            }
            .pos-task-item.minimized {
                opacity: 0.62;
            }
            .pos-tray {
                display: flex;
                align-items: center;
                gap: 10px;
            }
            .pos-tray-btn {
                padding: 5px 10px;
                border-radius: 9px;
                border: 1px solid rgba(255, 255, 255, 0.14);
                background: rgba(255, 255, 255, 0.07);
                color: #f8fafc;
                font-size: 12px;
                cursor: pointer;
            }
            .pos-tray-clock {
                display: flex;
                flex-direction: column;
                align-items: flex-end;
                font-size: 11px;
                line-height: 1.2;
                color: #e2e8f0;
                min-width: 64px;
            }
            #pos-tray-time {
                font-weight: 600;
                font-size: 12px;
            }
            .pos-start-menu {
                position: absolute;
                left: 12px;
                bottom: 70px;
                z-index: 30;
                width: min(380px, calc(100vw - 24px));
                border-radius: 18px;
                border: 1px solid rgba(255, 255, 255, 0.15);
                background: rgba(15, 20, 31, 0.88);
                backdrop-filter: blur(26px);
                -webkit-backdrop-filter: blur(26px);
                box-shadow: 0 24px 60px rgba(0, 0, 0, 0.52);
                overflow: hidden;
            }
            .pos-start-header {
                padding: 14px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.08);
            }
            .pos-start-header input {
                width: 100%;
                box-sizing: border-box;
                padding: 9px 12px;
                border-radius: 10px;
                border: 1px solid rgba(255, 255, 255, 0.14);
                background: rgba(8, 12, 20, 0.72);
                color: #f8fafc;
                font-size: 13px;
                outline: none;
            }
            .pos-start-apps {
                max-height: 300px;
                overflow-y: auto;
                padding: 10px;
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 8px;
            }
            .pos-start-app {
                display: flex;
                align-items: center;
                gap: 10px;
                padding: 9px 10px;
                border-radius: 12px;
                border: 1px solid transparent;
                background: rgba(255, 255, 255, 0.04);
                color: #f1f5f9;
                text-align: left;
                cursor: pointer;
            }
            .pos-start-app:hover {
                border-color: rgba(56, 189, 248, 0.45);
                background: rgba(56, 189, 248, 0.14);
            }
            .pos-start-app-icon {
                width: 28px;
                height: 28px;
                border-radius: 8px;
                display: grid;
                place-items: center;
                background: rgba(255, 255, 255, 0.1);
                font-size: 14px;
            }
            .pos-start-app-meta {
                display: flex;
                flex-direction: column;
                min-width: 0;
            }
            .pos-start-app-title {
                font-size: 12px;
                font-weight: 600;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .pos-start-app-cat {
                font-size: 10px;
                color: rgba(226, 232, 240, 0.62);
            }
            .pos-start-empty {
                grid-column: 1 / -1;
                padding: 20px;
                text-align: center;
                font-size: 12px;
                color: rgba(226, 232, 240, 0.65);
            }
            .pos-start-footer {
                padding: 10px 14px;
                display: flex;
                align-items: center;
                justify-content: space-between;
                border-top: 1px solid rgba(255, 255, 255, 0.08);
                background: rgba(9, 13, 21, 0.55);
            }
            .pos-start-user {
                font-size: 12px;
                color: #cbd5e1;
            }
            .pos-start-power {
                display: flex;
                gap: 6px;
            }
            .pos-start-power button {
                padding: 5px 10px;
                border-radius: 8px;
                border: 1px solid rgba(255, 255, 255, 0.15);
                background: rgba(255, 255, 255, 0.08);
                color: #f8fafc;
                font-size: 11px;
                cursor: pointer;
            }
            .pos-start-power button.danger {
                border-color: rgba(248, 113, 113, 0.45);
                color: #fecaca;
            }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    /** @private */
    _escapeAttr(str) {
        return this._escapeHtml(str).replace(/"/g, '&quot;');
    }
}

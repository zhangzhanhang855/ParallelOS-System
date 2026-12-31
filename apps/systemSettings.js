/**
 * ParallelOS Apps - System Settings & Personalization
 */

const WALLPAPER_PRESETS = [
    {
        id: 'liquid-sky',
        label: 'Liquid Sky',
        css: 'radial-gradient(circle at 18% 20%, rgba(56, 189, 248, 0.28), transparent 45%), radial-gradient(circle at 82% 76%, rgba(14, 165, 233, 0.2), transparent 50%), linear-gradient(155deg, #090d16 0%, #111827 55%, #0b1220 100%)'
    },
    {
        id: 'monochrome',
        label: 'Monochrome Slate',
        css: 'radial-gradient(circle at 50% 12%, rgba(226, 232, 240, 0.16), transparent 50%), linear-gradient(160deg, #050608 0%, #14171d 60%, #090b0f 100%)'
    },
    {
        id: 'aurora-teal',
        label: 'Aurora Teal',
        css: 'radial-gradient(circle at 25% 25%, rgba(45, 212, 191, 0.25), transparent 48%), linear-gradient(145deg, #06131a 0%, #0f2430 60%, #071117 100%)'
    }
];

export class SystemSettingsApp {
    /**
     * @param {import('../kernel/kernel.js').Kernel} kernel
     */
    constructor(kernel) {
        this.kernel = kernel;
        this._root = null;
        this._section = 'appearance';
    }

    openWindow() {
        const winMgr = this.kernel.services.get('windows');
        const view = this.render();
        if (winMgr) {
            return winMgr.createWindow({
                title: 'System Settings',
                icon: '⚙',
                width: 700,
                height: 450,
                content: view,
                onClose: () => { this._root = null; }
            });
        }
        return view;
    }

    render() {
        this._injectStyles();
        const root = document.createElement('div');
        root.className = 'pos-set-root';
        root.innerHTML = `
            <aside class="pos-set-nav">
                <button type="button" class="pos-set-nav-btn active" data-sec="appearance">Appearance</button>
                <button type="button" class="pos-set-nav-btn" data-sec="accounts">Accounts</button>
                <button type="button" class="pos-set-nav-btn" data-sec="storage">Storage</button>
                <button type="button" class="pos-set-nav-btn" data-sec="about">About</button>
            </aside>
            <section class="pos-set-panel" id="pos-set-panel"></section>
        `;
        this._root = root;

        root.querySelectorAll('.pos-set-nav-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this._section = btn.getAttribute('data-sec');
                root.querySelectorAll('.pos-set-nav-btn').forEach(b => b.classList.toggle('active', b === btn));
                this._renderSection();
            });
        });

        this._renderSection();
        return root;
    }

    /** @private */
    async _renderSection() {
        const panel = this._root?.querySelector('#pos-set-panel');
        if (!panel) return;

        const accounts = this.kernel.services.get('accounts');
        const desktop = this.kernel.services.get('desktop');
        const vfs = this.kernel.services.get('vfs');

        if (this._section === 'appearance') {
            const prefs = accounts ? accounts.getPreferences() : { theme: 'dark', locale: 'en-US' };
            panel.innerHTML = `
                <h3>Appearance &amp; Personalization</h3>
                <div class="pos-set-row">
                    <label>Theme</label>
                    <select id="pos-set-theme">
                        <option value="dark" ${prefs.theme === 'dark' ? 'selected' : ''}>Dark Glass</option>
                        <option value="monochrome" ${prefs.theme === 'monochrome' ? 'selected' : ''}>Monochrome</option>
                        <option value="light" ${prefs.theme === 'light' ? 'selected' : ''}>Light Glass</option>
                    </select>
                </div>
                <div class="pos-set-row">
                    <label>Locale</label>
                    <select id="pos-set-locale">
                        <option value="en-US" ${prefs.locale === 'en-US' ? 'selected' : ''}>English (US)</option>
                        <option value="zh-CN" ${prefs.locale === 'zh-CN' ? 'selected' : ''}>简体中文</option>
                    </select>
                </div>
                <div class="pos-set-wallpapers">
                    ${WALLPAPER_PRESETS.map(w => `
                        <button type="button" class="pos-set-wp" data-wp="${this._escape(w.css)}">${this._escape(w.label)}</button>
                    `).join('')}
                </div>
                <div class="pos-set-msg" id="pos-set-msg"></div>
            `;

            const savePrefs = async () => {
                const theme = panel.querySelector('#pos-set-theme').value;
                const locale = panel.querySelector('#pos-set-locale').value;
                if (accounts) await accounts.updatePreferences({ theme, locale });
                const msg = panel.querySelector('#pos-set-msg');
                if (msg) msg.textContent = 'Preferences saved.';
            };

            panel.querySelector('#pos-set-theme').addEventListener('change', savePrefs);
            panel.querySelector('#pos-set-locale').addEventListener('change', savePrefs);
            panel.querySelectorAll('.pos-set-wp').forEach(btn => {
                btn.addEventListener('click', () => {
                    if (desktop) desktop.setWallpaper(btn.getAttribute('data-wp'));
                    const msg = panel.querySelector('#pos-set-msg');
                    if (msg) msg.textContent = 'Wallpaper applied.';
                });
            });
            return;
        }

        if (this._section === 'accounts') {
            const users = accounts ? accounts.listUsers() : [];
            panel.innerHTML = `
                <h3>User Accounts</h3>
                <ul class="pos-set-users">
                    ${users.map(u => `<li><strong>${this._escape(u.displayName)}</strong> (@${this._escape(u.username)}) · ${this._escape(u.role)}</li>`).join('')}
                </ul>
                <div class="pos-set-form">
                    <input id="pos-new-user" type="text" placeholder="username" />
                    <input id="pos-new-pass" type="password" placeholder="password (min 4)" />
                    <select id="pos-new-role">
                        <option value="standard">standard</option>
                        <option value="admin">admin</option>
                        <option value="guest">guest</option>
                    </select>
                    <button type="button" class="pos-set-btn" id="pos-add-user">Add User</button>
                </div>
                <div class="pos-set-msg" id="pos-set-msg"></div>
            `;

            panel.querySelector('#pos-add-user').addEventListener('click', async () => {
                const msg = panel.querySelector('#pos-set-msg');
                try {
                    const username = panel.querySelector('#pos-new-user').value.trim();
                    const password = panel.querySelector('#pos-new-pass').value;
                    const role = panel.querySelector('#pos-new-role').value;
                    await accounts.createUser({ username, displayName: username, password, role });
                    this._renderSection();
                } catch (err) {
                    if (msg) msg.textContent = err.message || 'Failed to add user';
                }
            });
            return;
        }

        if (this._section === 'storage') {
            const usage = vfs ? await vfs.getDiskUsage() : { usage: 0, quota: 0, opfsSupported: false };
            panel.innerHTML = `
                <h3>Storage &amp; VFS</h3>
                <p>OPFS Backend: <strong>${usage.opfsSupported ? 'Enabled' : 'Fallback (IndexedDB)'}</strong></p>
                <p>Used: <strong>${(usage.usage / (1024 * 1024)).toFixed(2)} MB</strong> / ${(usage.quota / (1024 * 1024 * 1024)).toFixed(2)} GB</p>
            `;
            return;
        }

        const info = this.kernel.getInfo();
        const clock = this.kernel.services.get('clock');
        panel.innerHTML = `
            <h3>About ParallelOS</h3>
            <p>Kernel: <strong>${this._escape(info.name)} v${this._escape(info.version)}</strong></p>
            <p>State: <strong>${this._escape(info.state)}</strong></p>
            <p>Uptime: <strong>${clock ? clock.getFormattedUptime() : '0s'}</strong></p>
            <button type="button" class="pos-set-btn" id="pos-lock-now">Lock Session</button>
        `;
        panel.querySelector('#pos-lock-now')?.addEventListener('click', () => {
            this.kernel.services.get('session')?.lock();
        });
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-settings-style';
        if (document.getElementById(id)) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-set-root { display: grid; grid-template-columns: 165px 1fr; gap: 14px; height: 100%; }
            .pos-set-nav { display: flex; flex-direction: column; gap: 4px; }
            .pos-set-nav-btn { padding: 8px 12px; border-radius: 9px; border: none; background: transparent; color: #cbd5e1; text-align: left; font-size: 12.5px; cursor: pointer; }
            .pos-set-nav-btn.active { background: rgba(56,189,248,0.22); color: #fff; font-weight: 600; }
            .pos-set-panel { overflow: auto; font-size: 13px; }
            .pos-set-panel h3 { margin: 0 0 14px; font-size: 16px; }
            .pos-set-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
            .pos-set-row select, .pos-set-form input, .pos-set-form select { padding: 6px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.16); background: rgba(9,13,21,0.78); color: #f8fafc; font-size: 12px; }
            .pos-set-wallpapers { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
            .pos-set-wp, .pos-set-btn { padding: 7px 12px; border-radius: 9px; border: 1px solid rgba(255,255,255,0.18); background: rgba(255,255,255,0.08); color: #f8fafc; font-size: 12px; cursor: pointer; }
            .pos-set-users { padding-left: 18px; margin: 0 0 14px; display: flex; flex-direction: column; gap: 6px; }
            .pos-set-form { display: flex; gap: 6px; flex-wrap: wrap; }
            .pos-set-msg { margin-top: 10px; font-size: 12px; color: #7dd3fc; }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escape(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
}

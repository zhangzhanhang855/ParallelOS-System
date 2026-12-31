/**
 * ParallelOS Desktop - Login & Lock Screen Overlay
 */

export class AuthScreen {
    /**
     * @param {import('../system/sessionService.js').SessionManager} sessionManager
     * @param {Object} [options]
     * @param {HTMLElement} [options.container]
     * @param {'login'|'lock'} [options.mode]
     * @param {Function} [options.onAuthenticated]
     */
    constructor(sessionManager, options = {}) {
        this.session = sessionManager;
        this.container = options.container || document.body;
        this.mode = options.mode || 'login';
        this.onAuthenticated = typeof options.onAuthenticated === 'function' ? options.onAuthenticated : null;

        this._root = null;
        this._clockTimer = null;
        this._selectedUsername = '';
        this._unsubs = [];
    }

    mount() {
        if (this._root) {
            this._render();
            return this._root;
        }

        this._injectStyles();

        const users = this.session.accountManager.listUsers();
        const active = this.session.accountManager.getActiveUser();
        this._selectedUsername = (active && active.username) || (users[0] && users[0].username) || '';

        const root = document.createElement('div');
        root.className = 'pos-auth-backdrop';
        this._root = root;
        this.container.appendChild(root);

        this._bindEvents();
        this._render();
        this._startClock();

        return root;
    }

    setMode(mode) {
        this.mode = mode === 'lock' ? 'lock' : 'login';
        this._render();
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

    /** @private */
    _bindEvents() {
        const bus = this.session.eventBus;
        if (!bus) return;

        this._unsubs.push(
            bus.on('session:locked', () => {
                this.mode = 'lock';
                this.mount();
            }),
            bus.on('session:signed_out', () => {
                this.mode = 'login';
                this.mount();
            }),
            bus.on('session:unlocked', (payload) => {
                this.unmount();
                if (this.onAuthenticated) {
                    this.onAuthenticated(payload?.user || null);
                }
            })
        );
    }

    /** @private */
    _startClock() {
        if (this._clockTimer) clearInterval(this._clockTimer);
        const update = () => {
            if (!this._root) return;
            const now = new Date();
            const timeEl = this._root.querySelector('#pos-auth-time');
            const dateEl = this._root.querySelector('#pos-auth-date');
            if (timeEl) {
                timeEl.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            }
            if (dateEl) {
                dateEl.textContent = now.toLocaleDateString([], {
                    weekday: 'long',
                    month: 'short',
                    day: 'numeric'
                });
            }
        };
        update();
        this._clockTimer = setInterval(update, 1000);
    }

    /** @private */
    _render() {
        if (!this._root) return;

        const accountManager = this.session.accountManager;
        const users = accountManager.listUsers();
        const activeUser = accountManager.getActiveUser();
        const isLock = this.mode === 'lock' && Boolean(activeUser);
        const targetUser = isLock
            ? activeUser
            : users.find(u => u.username === this._selectedUsername) || users[0] || null;

        const userChipsHtml = !isLock
            ? users
                  .map(u => {
                      const activeClass = targetUser && u.username === targetUser.username ? 'active' : '';
                      const initial = (u.displayName || u.username || '?').slice(0, 1).toUpperCase();
                      return `
                        <button type="button" class="pos-auth-chip ${activeClass}" data-username="${this._escape(u.username)}">
                            <span class="pos-auth-avatar">${this._escape(initial)}</span>
                            <span>${this._escape(u.displayName || u.username)}</span>
                        </button>
                    `;
                  })
                  .join('')
            : '';

        const avatarInitial = targetUser
            ? (targetUser.displayName || targetUser.username).slice(0, 1).toUpperCase()
            : 'P';

        this._root.innerHTML = `
            <div class="pos-auth-shell">
                <div class="pos-auth-clock">
                    <div id="pos-auth-time" class="pos-auth-time">--:--</div>
                    <div id="pos-auth-date" class="pos-auth-date">ParallelOS</div>
                </div>

                <form class="pos-auth-card" id="pos-auth-form" autocomplete="off">
                    <div class="pos-auth-badge">${isLock ? 'Session Locked' : 'ParallelOS Sign In'}</div>
                    <div class="pos-auth-avatar-lg">${this._escape(avatarInitial)}</div>
                    <div class="pos-auth-user">${this._escape(targetUser ? targetUser.displayName : 'No Accounts')}</div>
                    <div class="pos-auth-role">${this._escape(targetUser ? `@${targetUser.username} · ${targetUser.role}` : 'Run setup wizard first')}</div>

                    ${!isLock && users.length > 1 ? `<div class="pos-auth-users">${userChipsHtml}</div>` : ''}

                    <div class="pos-auth-field">
                        <input
                            id="pos-auth-password"
                            type="password"
                            placeholder="${isLock ? 'Enter password to unlock' : 'Enter account password'}"
                            required
                        />
                    </div>

                    <div class="pos-auth-error" id="pos-auth-error"></div>

                    <button type="submit" class="pos-auth-submit">
                        ${isLock ? 'Unlock' : 'Sign In'}
                    </button>

                    ${
                        isLock
                            ? `<div class="pos-auth-footer">
                                <button type="button" class="pos-auth-link" id="pos-auth-switch">Switch User</button>
                               </div>`
                            : ''
                    }
                </form>
            </div>
        `;

        this._root.querySelectorAll('.pos-auth-chip').forEach(btn => {
            btn.addEventListener('click', () => {
                this._selectedUsername = btn.getAttribute('data-username') || '';
                this._render();
                const input = this._root.querySelector('#pos-auth-password');
                if (input) input.focus();
            });
        });

        const switchBtn = this._root.querySelector('#pos-auth-switch');
        if (switchBtn) {
            switchBtn.addEventListener('click', async () => {
                await this.session.signOut();
                this.mode = 'login';
                this._render();
            });
        }

        const form = this._root.querySelector('#pos-auth-form');
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const errEl = this._root.querySelector('#pos-auth-error');
            const input = this._root.querySelector('#pos-auth-password');
            const password = input ? input.value : '';

            if (!targetUser) {
                if (errEl) errEl.textContent = 'No user account available.';
                return;
            }

            try {
                if (errEl) errEl.textContent = '';
                if (isLock) {
                    await this.session.unlock(password);
                } else {
                    await this.session.login(targetUser.username, password);
                }
            } catch (err) {
                if (errEl) errEl.textContent = err.message || 'Authentication failed.';
                if (input) {
                    input.value = '';
                    input.focus();
                }
            }
        });

        const passInput = this._root.querySelector('#pos-auth-password');
        if (passInput) passInput.focus();
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-auth-screen-style';
        if (document.getElementById(id)) return;

        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-auth-backdrop {
                position: fixed;
                inset: 0;
                z-index: 99980;
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 24px;
                background: radial-gradient(circle at 50% 18%, rgba(125, 211, 252, 0.16), transparent 45%),
                            rgba(8, 11, 18, 0.82);
                backdrop-filter: blur(26px);
                -webkit-backdrop-filter: blur(26px);
                color: #f4f7fb;
                font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            }
            .pos-auth-shell {
                width: min(420px, 100%);
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 24px;
            }
            .pos-auth-clock {
                text-align: center;
            }
            .pos-auth-time {
                font-size: 52px;
                font-weight: 300;
                letter-spacing: -0.02em;
                line-height: 1.05;
            }
            .pos-auth-date {
                margin-top: 6px;
                font-size: 14px;
                color: rgba(244, 247, 251, 0.72);
            }
            .pos-auth-card {
                width: 100%;
                padding: 28px 24px;
                border-radius: 22px;
                border: 1px solid rgba(255, 255, 255, 0.14);
                background: rgba(20, 25, 36, 0.76);
                box-shadow: 0 24px 60px rgba(0, 0, 0, 0.48);
                display: flex;
                flex-direction: column;
                align-items: center;
            }
            .pos-auth-badge {
                font-size: 11px;
                text-transform: uppercase;
                letter-spacing: 0.1em;
                color: #7dd3fc;
                margin-bottom: 14px;
            }
            .pos-auth-avatar-lg {
                width: 68px;
                height: 68px;
                border-radius: 50%;
                display: grid;
                place-items: center;
                font-size: 26px;
                font-weight: 600;
                background: linear-gradient(135deg, #0284c7, #38bdf8);
                color: #ffffff;
                margin-bottom: 12px;
            }
            .pos-auth-user {
                font-size: 19px;
                font-weight: 600;
            }
            .pos-auth-role {
                margin-top: 2px;
                font-size: 12px;
                color: rgba(244, 247, 251, 0.65);
                margin-bottom: 16px;
            }
            .pos-auth-users {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                justify-content: center;
                margin-bottom: 16px;
            }
            .pos-auth-chip {
                display: inline-flex;
                align-items: center;
                gap: 8px;
                padding: 6px 12px;
                border-radius: 999px;
                border: 1px solid rgba(255, 255, 255, 0.14);
                background: rgba(255, 255, 255, 0.06);
                color: #f4f7fb;
                font-size: 12px;
                cursor: pointer;
            }
            .pos-auth-chip.active {
                border-color: #38bdf8;
                background: rgba(56, 189, 248, 0.18);
            }
            .pos-auth-avatar {
                width: 20px;
                height: 20px;
                border-radius: 50%;
                display: grid;
                place-items: center;
                background: rgba(255, 255, 255, 0.18);
                font-size: 10px;
                font-weight: 600;
            }
            .pos-auth-field {
                width: 100%;
                margin-bottom: 10px;
            }
            .pos-auth-field input {
                width: 100%;
                box-sizing: border-box;
                padding: 11px 14px;
                border-radius: 12px;
                border: 1px solid rgba(255, 255, 255, 0.16);
                background: rgba(9, 13, 21, 0.72);
                color: #f4f7fb;
                font-size: 14px;
                outline: none;
            }
            .pos-auth-field input:focus {
                border-color: #38bdf8;
            }
            .pos-auth-error {
                min-height: 18px;
                width: 100%;
                font-size: 12px;
                color: #fda4af;
                margin-bottom: 10px;
                text-align: center;
            }
            .pos-auth-submit {
                width: 100%;
                padding: 11px 16px;
                border-radius: 12px;
                border: 1px solid #38bdf8;
                background: #0284c7;
                color: #ffffff;
                font-size: 14px;
                font-weight: 600;
                cursor: pointer;
            }
            .pos-auth-footer {
                margin-top: 14px;
            }
            .pos-auth-link {
                background: none;
                border: none;
                color: #7dd3fc;
                font-size: 13px;
                cursor: pointer;
                text-decoration: underline;
            }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escape(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }
}

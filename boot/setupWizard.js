/**
 * ParallelOS Boot - First-Run Setup Wizard (OOBE)
 */

export class SetupWizard {
    /**
     * @param {import('../security/accountManager.js').AccountManager} accountManager
     * @param {Object} [options]
     * @param {HTMLElement} [options.container]
     * @param {Function} [options.onComplete]
     */
    constructor(accountManager, options = {}) {
        this.accountManager = accountManager;
        this.container = options.container || document.body;
        this.onComplete = typeof options.onComplete === 'function' ? options.onComplete : null;
        this._root = null;
        this._step = 0;
        this._draft = {
            locale: 'en-US',
            theme: 'dark',
            hostname: 'parallelos-node',
            displayName: '',
            username: '',
            password: '',
            confirmPassword: ''
        };
    }

    mount() {
        if (this._root) return this._root;

        const style = document.createElement('style');
        style.id = 'parallelos-setup-wizard-style';
        style.textContent = `
            .pos-oobe-backdrop {
                position: fixed;
                inset: 0;
                z-index: 99990;
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 24px;
                background: radial-gradient(circle at 20% 20%, rgba(56, 189, 248, 0.16), transparent 45%),
                            rgba(9, 12, 18, 0.86);
                backdrop-filter: blur(22px);
                -webkit-backdrop-filter: blur(22px);
                font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
                color: #f3f6fb;
            }
            .pos-oobe-card {
                width: min(520px, 100%);
                border-radius: 20px;
                border: 1px solid rgba(255, 255, 255, 0.14);
                background: rgba(20, 25, 36, 0.84);
                box-shadow: 0 24px 64px rgba(0, 0, 0, 0.48);
                padding: 28px;
            }
            .pos-oobe-eyebrow {
                font-size: 12px;
                letter-spacing: 0.08em;
                text-transform: uppercase;
                color: #7dd3fc;
                margin-bottom: 6px;
            }
            .pos-oobe-title {
                margin: 0 0 8px;
                font-size: 24px;
                font-weight: 600;
            }
            .pos-oobe-desc {
                margin: 0 0 20px;
                font-size: 14px;
                color: rgba(243, 246, 251, 0.75);
                line-height: 1.5;
            }
            .pos-oobe-field {
                display: flex;
                flex-direction: column;
                gap: 6px;
                margin-bottom: 14px;
            }
            .pos-oobe-field label {
                font-size: 13px;
                color: rgba(243, 246, 251, 0.85);
            }
            .pos-oobe-field input,
            .pos-oobe-field select {
                padding: 10px 12px;
                border-radius: 10px;
                border: 1px solid rgba(255, 255, 255, 0.16);
                background: rgba(10, 14, 22, 0.72);
                color: #f3f6fb;
                font-size: 14px;
                outline: none;
            }
            .pos-oobe-field input:focus,
            .pos-oobe-field select:focus {
                border-color: #38bdf8;
            }
            .pos-oobe-status {
                min-height: 20px;
                font-size: 13px;
                color: #fda4af;
                margin-bottom: 12px;
            }
            .pos-oobe-actions {
                display: flex;
                justify-content: flex-end;
                gap: 10px;
                margin-top: 8px;
            }
            .pos-oobe-btn {
                padding: 10px 18px;
                border-radius: 10px;
                border: 1px solid rgba(255, 255, 255, 0.16);
                background: rgba(255, 255, 255, 0.08);
                color: #f3f6fb;
                font-size: 14px;
                cursor: pointer;
            }
            .pos-oobe-btn.primary {
                background: #0284c7;
                border-color: #38bdf8;
                font-weight: 600;
            }
        `;
        if (!document.getElementById(style.id)) {
            document.head.appendChild(style);
        }

        const root = document.createElement('div');
        root.className = 'pos-oobe-backdrop';
        this._root = root;
        this._render();
        this.container.appendChild(root);
        return root;
    }

    unmount() {
        if (this._root && this._root.parentNode) {
            this._root.parentNode.removeChild(this._root);
        }
        this._root = null;
    }

    /** @private */
    _render() {
        if (!this._root) return;

        if (this._step === 0) {
            this._root.innerHTML = `
                <div class="pos-oobe-card" role="dialog" aria-modal="true" aria-label="ParallelOS Setup">
                    <div class="pos-oobe-eyebrow">Step 1 of 2 · System Region &amp; Identity</div>
                    <h2 class="pos-oobe-title">Welcome to ParallelOS</h2>
                    <p class="pos-oobe-desc">Configure your node hostname, locale, and initial appearance before creating your administrator account.</p>
                    <div class="pos-oobe-field">
                        <label for="oobe-hostname">Hostname</label>
                        <input id="oobe-hostname" type="text" value="${this._escape(this._draft.hostname)}" />
                    </div>
                    <div class="pos-oobe-field">
                        <label for="oobe-locale">Language / Locale</label>
                        <select id="oobe-locale">
                            <option value="en-US" ${this._draft.locale === 'en-US' ? 'selected' : ''}>English (US)</option>
                            <option value="zh-CN" ${this._draft.locale === 'zh-CN' ? 'selected' : ''}>简体中文</option>
                            <option value="zh-TW" ${this._draft.locale === 'zh-TW' ? 'selected' : ''}>繁體中文</option>
                        </select>
                    </div>
                    <div class="pos-oobe-field">
                        <label for="oobe-theme">Theme</label>
                        <select id="oobe-theme">
                            <option value="dark" ${this._draft.theme === 'dark' ? 'selected' : ''}>Dark Glass</option>
                            <option value="monochrome" ${this._draft.theme === 'monochrome' ? 'selected' : ''}>Monochrome</option>
                            <option value="light" ${this._draft.theme === 'light' ? 'selected' : ''}>Light Glass</option>
                        </select>
                    </div>
                    <div class="pos-oobe-status" id="oobe-status"></div>
                    <div class="pos-oobe-actions">
                        <button type="button" class="pos-oobe-btn primary" id="oobe-next">Continue</button>
                    </div>
                </div>
            `;
            this._root.querySelector('#oobe-next').addEventListener('click', () => {
                this._draft.hostname = this._root.querySelector('#oobe-hostname').value.trim() || 'parallelos-node';
                this._draft.locale = this._root.querySelector('#oobe-locale').value;
                this._draft.theme = this._root.querySelector('#oobe-theme').value;
                this._step = 1;
                this._render();
            });
            return;
        }

        this._root.innerHTML = `
            <div class="pos-oobe-card" role="dialog" aria-modal="true" aria-label="Create Administrator Account">
                <div class="pos-oobe-eyebrow">Step 2 of 2 · Administrator Account</div>
                <h2 class="pos-oobe-title">Create Owner Profile</h2>
                <p class="pos-oobe-desc">This account receives full system, package, and user-management privileges.</p>
                <div class="pos-oobe-field">
                    <label for="oobe-display">Display Name</label>
                    <input id="oobe-display" type="text" value="${this._escape(this._draft.displayName)}" placeholder="JackZ" />
                </div>
                <div class="pos-oobe-field">
                    <label for="oobe-username">Username</label>
                    <input id="oobe-username" type="text" value="${this._escape(this._draft.username)}" placeholder="admin" />
                </div>
                <div class="pos-oobe-field">
                    <label for="oobe-password">Password (min 4 chars)</label>
                    <input id="oobe-password" type="password" value="${this._escape(this._draft.password)}" />
                </div>
                <div class="pos-oobe-field">
                    <label for="oobe-confirm">Confirm Password</label>
                    <input id="oobe-confirm" type="password" value="${this._escape(this._draft.confirmPassword)}" />
                </div>
                <div class="pos-oobe-status" id="oobe-status"></div>
                <div class="pos-oobe-actions">
                    <button type="button" class="pos-oobe-btn" id="oobe-back">Back</button>
                    <button type="button" class="pos-oobe-btn primary" id="oobe-finish">Finish Setup</button>
                </div>
            </div>
        `;

        this._root.querySelector('#oobe-back').addEventListener('click', () => {
            this._step = 0;
            this._render();
        });

        this._root.querySelector('#oobe-finish').addEventListener('click', async () => {
            const statusEl = this._root.querySelector('#oobe-status');
            const displayName = this._root.querySelector('#oobe-display').value.trim();
            const username = this._root.querySelector('#oobe-username').value.trim();
            const password = this._root.querySelector('#oobe-password').value;
            const confirm = this._root.querySelector('#oobe-confirm').value;

            if (password !== confirm) {
                statusEl.textContent = 'Passwords do not match.';
                return;
            }

            try {
                statusEl.textContent = 'Provisioning user directories and saving credentials...';
                const user = await this.accountManager.completeSetup({
                    displayName: displayName || username,
                    username,
                    password,
                    locale: this._draft.locale,
                    theme: this._draft.theme,
                    hostname: this._draft.hostname
                });
                this.unmount();
                if (this.onComplete) {
                    this.onComplete(user);
                }
            } catch (err) {
                statusEl.textContent = err.message || 'Setup failed.';
            }
        });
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

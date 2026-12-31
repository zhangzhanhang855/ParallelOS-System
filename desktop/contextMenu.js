/**
 * ParallelOS Desktop - Context Menu Component
 */

export class ContextMenu {
    constructor(container = document.body) {
        this.container = container;
        this._el = null;
        this._onDocClick = (e) => {
            if (this._el && !this._el.contains(e.target)) {
                this.hide();
            }
        };
        this._onKeyDown = (e) => {
            if (e.key === 'Escape') this.hide();
        };
    }

    /**
     * Show context menu at viewport coordinates.
     * @param {number} x
     * @param {number} y
     * @param {Array<{ label?: string, shortcut?: string, danger?: boolean, disabled?: boolean, divider?: boolean, action?: Function }>} items
     */
    show(x, y, items = []) {
        this.hide();
        this._injectStyles();

        const menu = document.createElement('div');
        menu.className = 'pos-ctx-menu';
        menu.setAttribute('role', 'menu');

        for (const item of items) {
            if (item.divider) {
                const hr = document.createElement('div');
                hr.className = 'pos-ctx-divider';
                menu.appendChild(hr);
                continue;
            }

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `pos-ctx-item ${item.danger ? 'danger' : ''}`;
            btn.disabled = Boolean(item.disabled);
            btn.innerHTML = `
                <span>${this._escape(item.label || '')}</span>
                ${item.shortcut ? `<span class="pos-ctx-shortcut">${this._escape(item.shortcut)}</span>` : ''}
            `;
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const action = item.action;
                this.hide();
                if (typeof action === 'function') {
                    await action();
                }
            });
            menu.appendChild(btn);
        }

        this._el = menu;
        this.container.appendChild(menu);

        const rect = menu.getBoundingClientRect();
        const clampedX = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
        const clampedY = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
        menu.style.left = `${clampedX}px`;
        menu.style.top = `${clampedY}px`;

        setTimeout(() => {
            document.addEventListener('pointerdown', this._onDocClick);
            document.addEventListener('keydown', this._onKeyDown);
        }, 0);
    }

    hide() {
        document.removeEventListener('pointerdown', this._onDocClick);
        document.removeEventListener('keydown', this._onKeyDown);
        if (this._el && this._el.parentNode) {
            this._el.parentNode.removeChild(this._el);
        }
        this._el = null;
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-context-menu-style';
        if (document.getElementById(id)) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-ctx-menu {
                position: fixed;
                z-index: 99960;
                min-width: 196px;
                padding: 6px;
                border-radius: 12px;
                border: 1px solid rgba(255, 255, 255, 0.16);
                background: rgba(15, 20, 31, 0.92);
                backdrop-filter: blur(22px);
                -webkit-backdrop-filter: blur(22px);
                box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
                display: flex;
                flex-direction: column;
                gap: 2px;
                font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            }
            .pos-ctx-item {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 7px 10px;
                border-radius: 8px;
                border: none;
                background: transparent;
                color: #f1f5f9;
                font-size: 12.5px;
                text-align: left;
                cursor: pointer;
            }
            .pos-ctx-item:hover:not(:disabled) {
                background: rgba(56, 189, 248, 0.22);
            }
            .pos-ctx-item:disabled {
                opacity: 0.42;
                cursor: not-allowed;
            }
            .pos-ctx-item.danger {
                color: #fecaca;
            }
            .pos-ctx-shortcut {
                font-size: 11px;
                color: rgba(226, 232, 240, 0.55);
                margin-left: 16px;
            }
            .pos-ctx-divider {
                height: 1px;
                margin: 4px 6px;
                background: rgba(255, 255, 255, 0.1);
            }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escape(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }
}

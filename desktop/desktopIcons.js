/**
 * ParallelOS Desktop - Desktop Icons & Context Menu Integration
 */

import { ContextMenu } from './contextMenu.js';

export class DesktopIcons {
    /**
     * @param {Object} options
     * @param {import('../kernel/kernel.js').Kernel} options.kernel
     * @param {import('./desktopShell.js').DesktopShell} options.desktop
     */
    constructor(options) {
        this.kernel = options.kernel;
        this.desktop = options.desktop;
        this.menu = new ContextMenu(document.body);

        /** @type {Map<string, { id: string, title: string, icon: string, path?: string, onOpen: Function }>} */
        this._icons = new Map();
        this._selectedId = null;
        this._bound = false;
    }

    init() {
        this._injectStyles();
        this._bindSurfaceMenus();
        this.render();
    }

    addIcon(iconSpec) {
        if (!iconSpec || !iconSpec.id || typeof iconSpec.onOpen !== 'function') {
            throw new Error('DesktopIcons.addIcon: requires id, title, and onOpen()');
        }
        this._icons.set(iconSpec.id, {
            id: iconSpec.id,
            title: iconSpec.title,
            icon: iconSpec.icon || '📄',
            path: iconSpec.path || '',
            onOpen: iconSpec.onOpen
        });
        this.render();
    }

    removeIcon(id) {
        this._icons.delete(id);
        if (this._selectedId === id) this._selectedId = null;
        this.render();
    }

    renameIcon(id, newTitle) {
        const item = this._icons.get(id);
        if (!item) return;
        const trimmed = String(newTitle || '').trim();
        if (trimmed) item.title = trimmed;
        this.render();
    }

    render() {
        const { iconsLayer } = this.desktop.getWorkspaceElements();
        if (!iconsLayer) return;

        iconsLayer.style.pointerEvents = 'auto';
        iconsLayer.innerHTML = '';

        for (const item of this._icons.values()) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `pos-desk-icon ${this._selectedId === item.id ? 'selected' : ''}`;
            btn.dataset.iconId = item.id;
            btn.innerHTML = `
                <span class="pos-desk-icon-glyph">${this._escape(item.icon)}</span>
                <span class="pos-desk-icon-label">${this._escape(item.title)}</span>
            `;

            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                // Ignore additional clicks in a double-click, but allow keyboard activation (detail === 0).
                if (e.detail > 1 || e.target.closest('.pos-desk-rename-input')) return;
                this._selectIcon(item.id);
                try {
                    await item.onOpen(this.kernel);
                } catch (error) {
                    console.error('[ParallelOS Desktop] Failed to open icon:', item.id, error);
                }
            });

            btn.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this._selectIcon(item.id);
                this.menu.show(e.clientX, e.clientY, [
                    { label: 'Open', action: () => item.onOpen(this.kernel) },
                    {
                        label: 'Rename',
                        action: () => this._startInlineRename(item.id)
                    },
                    { divider: true },
                    {
                        label: 'Remove from Desktop',
                        danger: true,
                        action: () => this.removeIcon(item.id)
                    }
                ]);
            });

            iconsLayer.appendChild(btn);
        }
    }

    /** @private */
    _selectIcon(id) {
        this._selectedId = id;
        const { iconsLayer } = this.desktop.getWorkspaceElements();
        if (!iconsLayer) return;
        for (const tile of iconsLayer.querySelectorAll('.pos-desk-icon')) {
            tile.classList.toggle('selected', tile.dataset.iconId === id);
        }
    }

    /** @private */
    _startInlineRename(id) {
        const { iconsLayer } = this.desktop.getWorkspaceElements();
        const item = this._icons.get(id);
        if (!iconsLayer || !item) return;

        const tile = iconsLayer.querySelector(`[data-icon-id="${id}"]`);
        const label = tile ? tile.querySelector('.pos-desk-icon-label') : null;
        if (!label) return;

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'pos-desk-rename-input';
        input.value = item.title;
        label.replaceWith(input);
        input.focus();
        input.select();

        const commit = () => {
            this.renameIcon(id, input.value);
        };
        input.addEventListener('blur', commit);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') this.render();
        });
    }

    /** @private */
    _bindSurfaceMenus() {
        if (this._bound) return;
        const { iconsLayer } = this.desktop.getWorkspaceElements();
        if (!iconsLayer) return;

        iconsLayer.addEventListener('click', () => {
            this._selectIcon(null);
        });

        iconsLayer.addEventListener('contextmenu', (e) => {
            if (e.target.closest('.pos-desk-icon')) return;
            e.preventDefault();
            this.menu.show(e.clientX, e.clientY, [
                { label: 'Refresh Desktop', action: () => this.render() },
                { label: 'Open Start Menu', action: () => this.desktop.toggleStartMenu(true) },
                { divider: true },
                {
                    label: 'Lock Session',
                    shortcut: 'Session',
                    action: () => {
                        const session = this.kernel.services.get('session');
                        if (session) session.lock();
                    }
                }
            ]);
        });

        this._bound = true;
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-desktop-icons-style';
        if (document.getElementById(id)) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-desk-icon {
                width: 84px;
                height: 92px;
                padding: 8px 4px;
                border-radius: 12px;
                border: 1px solid transparent;
                background: transparent;
                color: #f8fafc;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: flex-start;
                gap: 6px;
                cursor: pointer;
                text-shadow: 0 2px 8px rgba(0, 0, 0, 0.75);
            }
            .pos-desk-icon:hover {
                background: rgba(255, 255, 255, 0.1);
            }
            .pos-desk-icon.selected {
                border-color: rgba(56, 189, 248, 0.65);
                background: rgba(56, 189, 248, 0.22);
            }
            .pos-desk-icon-glyph {
                width: 42px;
                height: 42px;
                border-radius: 12px;
                display: grid;
                place-items: center;
                font-size: 22px;
                background: rgba(15, 23, 42, 0.65);
                border: 1px solid rgba(255, 255, 255, 0.16);
            }
            .pos-desk-icon-label {
                font-size: 11.5px;
                line-height: 1.25;
                text-align: center;
                word-break: break-word;
                max-height: 2.5em;
                overflow: hidden;
            }
            .pos-desk-rename-input {
                width: 76px;
                font-size: 11px;
                padding: 2px 4px;
                border-radius: 5px;
                border: 1px solid #38bdf8;
                background: rgba(9, 13, 21, 0.92);
                color: #ffffff;
                text-align: center;
                outline: none;
            }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escape(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }
}

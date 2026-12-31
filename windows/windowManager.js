/**
 * ParallelOS Windows - Multi-Window Manager
 * Drag, resize, z-index stacking, minimize/maximize/snap, and taskbar sync.
 */

export class WindowManager {
    /**
     * @param {Object} options
     * @param {import('../kernel/kernel.js').Kernel} options.kernel
     * @param {import('../desktop/desktopShell.js').DesktopShell} [options.desktop]
     */
    constructor(options) {
        this.kernel = options.kernel;
        this.desktop = options.desktop || null;

        /** @type {Map<string, Object>} */
        this._windows = new Map();
        this._zCounter = 100;
        this._seq = 0;
        this._unsubs = [];
        this._activeDrag = null;
        this._activeResize = null;
    }

    init() {
        this._injectStyles();
        this._bindGlobalPointer();
        this._bindBusEvents();
    }

    destroy() {
        while (this._unsubs.length) {
            const off = this._unsubs.pop();
            if (typeof off === 'function') off();
        }
        for (const id of Array.from(this._windows.keys())) {
            this.close(id);
        }
    }

    /**
     * Create and mount a new OS window.
     * @param {Object} spec
     * @param {string} [spec.id]
     * @param {string} spec.title
     * @param {string} [spec.icon='□']
     * @param {number} [spec.width=640]
     * @param {number} [spec.height=420]
     * @param {number} [spec.x]
     * @param {number} [spec.y]
     * @param {boolean} [spec.resizable=true]
     * @param {HTMLElement|string} [spec.content='']
     * @param {Function} [spec.onClose]
     */
    createWindow(spec = {}) {
        const layer = this._getWindowLayer();
        if (!layer) {
            throw new Error('WindowManager: desktop window layer is not mounted');
        }

        const id = spec.id || `win_${++this._seq}_${Date.now().toString(36)}`;
        if (this._windows.has(id)) {
            this.restore(id);
            this.focus(id);
            return this._windows.get(id);
        }

        const width = Math.max(260, spec.width || 640);
        const height = Math.max(180, spec.height || 420);
        const offset = (this._windows.size % 7) * 26;
        const x = typeof spec.x === 'number' ? spec.x : 72 + offset;
        const y = typeof spec.y === 'number' ? spec.y : 48 + offset;

        const el = document.createElement('section');
        el.className = 'pos-window';
        el.dataset.winId = id;
        el.style.width = `${width}px`;
        el.style.height = `${height}px`;
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
        el.style.zIndex = String(++this._zCounter);

        el.innerHTML = `
            <header class="pos-win-titlebar">
                <div class="pos-win-title-group">
                    <span class="pos-win-icon">${this._escape(spec.icon || '□')}</span>
                    <span class="pos-win-title">${this._escape(spec.title || 'Window')}</span>
                </div>
                <div class="pos-win-controls">
                    <button type="button" class="pos-win-btn" data-action="snap-left" title="Snap Left">◧</button>
                    <button type="button" class="pos-win-btn" data-action="snap-right" title="Snap Right">◨</button>
                    <button type="button" class="pos-win-btn" data-action="minimize" title="Minimize">─</button>
                    <button type="button" class="pos-win-btn" data-action="maximize" title="Maximize">□</button>
                    <button type="button" class="pos-win-btn close" data-action="close" title="Close">✕</button>
                </div>
            </header>
            <div class="pos-win-body"></div>
            ${spec.resizable === false ? '' : '<div class="pos-win-resize" data-resize="se" title="Resize"></div>'}
        `;

        const bodyEl = el.querySelector('.pos-win-body');
        if (spec.content instanceof HTMLElement) {
            bodyEl.appendChild(spec.content);
        } else if (typeof spec.content === 'string') {
            bodyEl.innerHTML = spec.content;
        }

        const record = {
            id,
            title: spec.title || 'Window',
            icon: spec.icon || '□',
            el,
            bodyEl,
            bounds: { x, y, width, height },
            prevBounds: null,
            state: 'normal',
            minimized: false,
            maximized: false,
            focused: true,
            resizable: spec.resizable !== false,
            onClose: typeof spec.onClose === 'function' ? spec.onClose : null
        };

        this._windows.set(id, record);
        layer.appendChild(el);
        this._bindWindowEvents(record);
        this.focus(id);

        this.kernel.eventBus.emit('window:opened', {
            id: record.id,
            title: record.title,
            icon: record.icon,
            minimized: false
        });

        return record;
    }

    focus(id) {
        const win = this._windows.get(id);
        if (!win) return;

        for (const item of this._windows.values()) {
            item.focused = item.id === id;
            item.el.classList.toggle('focused', item.focused);
        }

        win.minimized = false;
        win.el.hidden = false;
        win.el.style.zIndex = String(++this._zCounter);
        this.kernel.eventBus.emit('window:focused', { id });
    }

    minimize(id) {
        const win = this._windows.get(id);
        if (!win) return;
        win.minimized = true;
        win.focused = false;
        win.el.hidden = true;
        win.el.classList.remove('focused');
        this.kernel.eventBus.emit('window:minimized', { id, minimized: true });
    }

    restore(id) {
        const win = this._windows.get(id);
        if (!win) return;
        if (win.maximized && win.prevBounds) {
            this._applyBounds(win, win.prevBounds);
            win.prevBounds = null;
            win.maximized = false;
            win.state = 'normal';
            win.el.classList.remove('maximized');
        }
        win.minimized = false;
        win.el.hidden = false;
        this.focus(id);
    }

    toggleMaximize(id) {
        const win = this._windows.get(id);
        if (!win) return;
        const layer = this._getWindowLayer();
        if (!layer) return;

        if (!win.maximized) {
            win.prevBounds = { ...win.bounds };
            this._applyBounds(win, {
                x: 8,
                y: 8,
                width: Math.max(300, layer.clientWidth - 16),
                height: Math.max(200, layer.clientHeight - 16)
            });
            win.maximized = true;
            win.state = 'maximized';
            win.el.classList.add('maximized');
        } else {
            const target = win.prevBounds || { x: 72, y: 48, width: 640, height: 420 };
            this._applyBounds(win, target);
            win.prevBounds = null;
            win.maximized = false;
            win.state = 'normal';
            win.el.classList.remove('maximized');
        }
        this.focus(id);
        this.kernel.eventBus.emit('window:maximized', { id, maximized: win.maximized });
    }

    snap(id, side) {
        const win = this._windows.get(id);
        const layer = this._getWindowLayer();
        if (!win || !layer) return;

        win.prevBounds = win.prevBounds || { ...win.bounds };
        const halfW = Math.max(280, Math.floor((layer.clientWidth - 24) / 2));
        const h = Math.max(200, layer.clientHeight - 16);
        const x = side === 'right' ? halfW + 16 : 8;

        this._applyBounds(win, { x, y: 8, width: halfW, height: h });
        win.maximized = false;
        win.state = side === 'right' ? 'snapped-right' : 'snapped-left';
        win.el.classList.remove('maximized');
        this.focus(id);
        this.kernel.eventBus.emit('window:snapped', { id, side });
    }

    close(id) {
        const win = this._windows.get(id);
        if (!win) return false;
        if (win.onClose) {
            try { win.onClose(win); } catch (_err) { /* ignore */ }
        }
        if (win.el && win.el.parentNode) {
            win.el.parentNode.removeChild(win.el);
        }
        this._windows.delete(id);
        this.kernel.eventBus.emit('window:closed', { id });
        return true;
    }

    listWindows() {
        return Array.from(this._windows.values()).map(w => ({
            id: w.id,
            title: w.title,
            icon: w.icon,
            state: w.state,
            minimized: w.minimized,
            maximized: w.maximized,
            focused: w.focused,
            bounds: { ...w.bounds }
        }));
    }

    /** @private */
    _getWindowLayer() {
        if (this.desktop && typeof this.desktop.getWorkspaceElements === 'function') {
            return this.desktop.getWorkspaceElements().windowLayer;
        }
        return document.getElementById('pos-window-layer');
    }

    /** @private */
    _applyBounds(win, bounds) {
        win.bounds = {
            x: Math.round(bounds.x),
            y: Math.round(bounds.y),
            width: Math.max(260, Math.round(bounds.width)),
            height: Math.max(180, Math.round(bounds.height))
        };
        win.el.style.left = `${win.bounds.x}px`;
        win.el.style.top = `${win.bounds.y}px`;
        win.el.style.width = `${win.bounds.width}px`;
        win.el.style.height = `${win.bounds.height}px`;
    }

    /** @private */
    _bindWindowEvents(win) {
        win.el.addEventListener('pointerdown', () => this.focus(win.id));

        const titlebar = win.el.querySelector('.pos-win-titlebar');
        titlebar.addEventListener('pointerdown', (e) => {
            if (e.target.closest('[data-action]')) return;
            if (win.maximized) return;
            this.focus(win.id);
            this._activeDrag = {
                win,
                startX: e.clientX,
                startY: e.clientY,
                origX: win.bounds.x,
                origY: win.bounds.y
            };
        });

        titlebar.addEventListener('dblclick', (e) => {
            if (e.target.closest('[data-action]')) return;
            this.toggleMaximize(win.id);
        });

        win.el.querySelectorAll('[data-action]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const action = btn.getAttribute('data-action');
                if (action === 'minimize') this.minimize(win.id);
                else if (action === 'maximize') this.toggleMaximize(win.id);
                else if (action === 'snap-left') this.snap(win.id, 'left');
                else if (action === 'snap-right') this.snap(win.id, 'right');
                else if (action === 'close') this.close(win.id);
            });
        });

        const resizeHandle = win.el.querySelector('[data-resize="se"]');
        if (resizeHandle) {
            resizeHandle.addEventListener('pointerdown', (e) => {
                e.stopPropagation();
                this.focus(win.id);
                this._activeResize = {
                    win,
                    startX: e.clientX,
                    startY: e.clientY,
                    origW: win.bounds.width,
                    origH: win.bounds.height
                };
            });
        }
    }

    /** @private */
    _bindGlobalPointer() {
        const onMove = (e) => {
            if (this._activeDrag) {
                const { win, startX, startY, origX, origY } = this._activeDrag;
                const layer = this._getWindowLayer();
                const maxX = layer ? Math.max(0, layer.clientWidth - 120) : window.innerWidth - 120;
                const maxY = layer ? Math.max(0, layer.clientHeight - 48) : window.innerHeight - 48;
                const nextX = Math.min(maxX, Math.max(-win.bounds.width + 120, origX + (e.clientX - startX)));
                const nextY = Math.min(maxY, Math.max(0, origY + (e.clientY - startY)));
                this._applyBounds(win, {
                    x: nextX,
                    y: nextY,
                    width: win.bounds.width,
                    height: win.bounds.height
                });
            }
            if (this._activeResize) {
                const { win, startX, startY, origW, origH } = this._activeResize;
                this._applyBounds(win, {
                    x: win.bounds.x,
                    y: win.bounds.y,
                    width: origW + (e.clientX - startX),
                    height: origH + (e.clientY - startY)
                });
            }
        };

        const onUp = () => {
            this._activeDrag = null;
            this._activeResize = null;
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        this._unsubs.push(() => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
        });
    }

    /** @private */
    _bindBusEvents() {
        const bus = this.kernel.eventBus;
        this._unsubs.push(
            bus.on('window:focus_request', ({ id }) => this.focus(id)),
            bus.on('window:restore_request', ({ id }) => this.restore(id)),
            bus.on('window:close_request', ({ id }) => this.close(id))
        );
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-window-manager-style';
        if (document.getElementById(id)) return;

        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-window {
                position: absolute;
                display: flex;
                flex-direction: column;
                border-radius: 16px;
                overflow: hidden;
                border: 1px solid rgba(255, 255, 255, 0.16);
                background: rgba(16, 22, 34, 0.88);
                backdrop-filter: blur(22px);
                -webkit-backdrop-filter: blur(22px);
                box-shadow: 0 18px 46px rgba(0, 0, 0, 0.45);
                color: #f1f5f9;
            }
            .pos-window.focused {
                border-color: rgba(56, 189, 248, 0.52);
                box-shadow: 0 24px 60px rgba(0, 0, 0, 0.6);
            }
            .pos-win-titlebar {
                height: 38px;
                padding: 0 10px 0 14px;
                display: flex;
                align-items: center;
                justify-content: space-between;
                background: rgba(255, 255, 255, 0.05);
                border-bottom: 1px solid rgba(255, 255, 255, 0.08);
                cursor: grab;
                user-select: none;
                touch-action: none;
            }
            .pos-win-title-group {
                display: flex;
                align-items: center;
                gap: 8px;
                min-width: 0;
            }
            .pos-win-title {
                font-size: 12.5px;
                font-weight: 600;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .pos-win-controls {
                display: flex;
                align-items: center;
                gap: 4px;
            }
            .pos-win-btn {
                width: 24px;
                height: 24px;
                border-radius: 7px;
                border: 1px solid transparent;
                background: transparent;
                color: #cbd5e1;
                font-size: 11px;
                cursor: pointer;
            }
            .pos-win-btn:hover {
                background: rgba(255, 255, 255, 0.12);
                color: #ffffff;
            }
            .pos-win-btn.close:hover {
                background: rgba(239, 68, 68, 0.78);
                color: #ffffff;
            }
            .pos-win-body {
                flex: 1;
                overflow: auto;
                padding: 14px;
            }
            .pos-win-resize {
                position: absolute;
                right: 0;
                bottom: 0;
                width: 16px;
                height: 16px;
                cursor: nwse-resize;
                touch-action: none;
                background: linear-gradient(135deg, transparent 50%, rgba(148, 163, 184, 0.55) 50%);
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

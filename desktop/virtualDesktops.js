/**
 * ParallelOS Desktop - Virtual Desktops Manager
 */

export class VirtualDesktopManager {
    /**
     * @param {Object} options
     * @param {import('../kernel/kernel.js').Kernel} options.kernel
     * @param {number} [options.count=2]
     */
    constructor(options) {
        this.kernel = options.kernel;
        this.spaces = [];
        this.activeIndex = 0;
        this._windowSpace = new Map();
        this._unsubs = [];

        const initialCount = Math.max(1, options.count || 2);
        for (let i = 0; i < initialCount; i++) {
            this.spaces.push({ id: `vd_${i + 1}`, name: `Desktop ${i + 1}` });
        }
    }

    init() {
        const bus = this.kernel.eventBus;
        this._unsubs.push(
            bus.on('window:opened', (win) => {
                if (!win || !win.id) return;
                if (!this._windowSpace.has(win.id)) {
                    this._windowSpace.set(win.id, this.activeIndex);
                }
                this._applyVisibility();
            }),
            bus.on('window:closed', ({ id }) => {
                this._windowSpace.delete(id);
            })
        );
    }

    destroy() {
        while (this._unsubs.length) {
            const off = this._unsubs.pop();
            if (typeof off === 'function') off();
        }
    }

    createSpace(name) {
        const idx = this.spaces.length;
        const space = { id: `vd_${idx + 1}`, name: name || `Desktop ${idx + 1}` };
        this.spaces.push(space);
        this.kernel.eventBus.emit('vd:created', space);
        return space;
    }

    switchTo(index) {
        if (index < 0 || index >= this.spaces.length) return false;
        this.activeIndex = index;
        this._applyVisibility();
        this.kernel.eventBus.emit('vd:switched', {
            index: this.activeIndex,
            space: this.spaces[this.activeIndex]
        });
        return true;
    }

    moveWindowToSpace(windowId, spaceIndex) {
        if (spaceIndex < 0 || spaceIndex >= this.spaces.length) return false;
        this._windowSpace.set(windowId, spaceIndex);
        this._applyVisibility();
        return true;
    }

    listSpaces() {
        return this.spaces.map((s, index) => ({
            ...s,
            index,
            active: index === this.activeIndex
        }));
    }

    /** @private */
    _applyVisibility() {
        const winMgr = this.kernel.services.get('windows');
        if (!winMgr) return;
        for (const w of winMgr.listWindows()) {
            const assigned = this._windowSpace.get(w.id) ?? 0;
            const rec = winMgr._windows?.get(w.id);
            if (rec && rec.el && !w.minimized) {
                rec.el.style.display = assigned === this.activeIndex ? 'flex' : 'none';
            }
        }
    }
}

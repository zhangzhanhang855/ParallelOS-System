/**
 * ParallelOS System - Global Shortcut Manager
 */

export class ShortcutManager {
    /**
     * @param {import('../kernel/kernel.js').Kernel} kernel
     */
    constructor(kernel) {
        this.kernel = kernel;
        /** @type {Map<string, { combo: string, description: string, handler: Function }>} */
        this._bindings = new Map();
        this._listener = (e) => this._onKeyDown(e);
        this._bound = false;
    }

    init() {
        if (this._bound || typeof window === 'undefined') return;
        window.addEventListener('keydown', this._listener);
        this._bound = true;
    }

    destroy() {
        if (this._bound && typeof window !== 'undefined') {
            window.removeEventListener('keydown', this._listener);
            this._bound = false;
        }
    }

    register(combo, handler, description = '') {
        const key = this._normalizeCombo(combo);
        this._bindings.set(key, { combo: key, description, handler });
        return () => this._bindings.delete(key);
    }

    list() {
        return Array.from(this._bindings.values()).map(b => ({ combo: b.combo, description: b.description }));
    }

    /** @private */
    _normalizeCombo(combo) {
        const parts = String(combo).toLowerCase().split('+').map(p => p.trim()).filter(Boolean);
        const mods = new Set();
        let key = '';
        for (const p of parts) {
            if (p === 'ctrl' || p === 'control') mods.add('ctrl');
            else if (p === 'alt' || p === 'option') mods.add('alt');
            else if (p === 'shift') mods.add('shift');
            else if (p === 'meta' || p === 'cmd') mods.add('meta');
            else key = p === ' ' ? 'space' : p;
        }
        return [...Array.from(mods).sort(), key].filter(Boolean).join('+');
    }

    /** @private */
    _onKeyDown(e) {
        const tag = (e.target && e.target.tagName) || '';
        const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable;

        const mods = [];
        if (e.ctrlKey) mods.push('ctrl');
        if (e.altKey) mods.push('alt');
        if (e.shiftKey) mods.push('shift');
        if (e.metaKey) mods.push('meta');
        const key = e.key === ' ' ? 'space' : String(e.key || '').toLowerCase();
        const combo = [...mods.sort(), key].join('+');

        const binding = this._bindings.get(combo);
        if (!binding) return;
        if (isTyping && !e.altKey && !e.ctrlKey && !e.metaKey) return;

        e.preventDefault();
        binding.handler(e, this.kernel);
    }
}

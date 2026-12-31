/**
 * ParallelOS System - Network Service
 * Provides connectivity monitoring, timeout-guarded fetch helpers, and WebSocket registry.
 */

export class NetworkManager {
    /**
     * @param {import('../kernel/eventBus.js').EventBus|null} [eventBus]
     */
    constructor(eventBus = null) {
        this.eventBus = eventBus;
        this.online = typeof navigator !== 'undefined' ? Boolean(navigator.onLine) : true;
        /** @type {Map<string, WebSocket>} */
        this._sockets = new Map();
        this._onOnline = () => this._setOnline(true);
        this._onOffline = () => this._setOnline(false);
    }

    init() {
        if (typeof window === 'undefined') return;
        window.addEventListener('online', this._onOnline);
        window.addEventListener('offline', this._onOffline);
    }

    destroy() {
        if (typeof window !== 'undefined') {
            window.removeEventListener('online', this._onOnline);
            window.removeEventListener('offline', this._onOffline);
        }
        for (const [id, ws] of this._sockets.entries()) {
            try { ws.close(); } catch (_err) { /* ignore */ }
            this._sockets.delete(id);
        }
    }

    async fetchText(url, options = {}) {
        const timeoutMs = options.timeoutMs || 12000;
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
        try {
            const res = await fetch(url, {
                method: options.method || 'GET',
                headers: options.headers || {},
                body: options.body,
                signal: controller ? controller.signal : undefined
            });
            if (!res.ok) {
                throw new Error(`HTTP ${res.status}: ${res.statusText}`);
            }
            return await res.text();
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    async fetchJson(url, options = {}) {
        const text = await this.fetchText(url, options);
        return JSON.parse(text);
    }

    openSocket(id, url, protocols) {
        if (typeof WebSocket === 'undefined') {
            throw new Error('WebSocket is not supported in this environment');
        }
        const ws = protocols ? new WebSocket(url, protocols) : new WebSocket(url);
        this._sockets.set(id, ws);
        ws.addEventListener('open', () => this._emit('network:ws_open', { id, url }));
        ws.addEventListener('close', (ev) => {
            this._sockets.delete(id);
            this._emit('network:ws_close', { id, code: ev.code, reason: ev.reason });
        });
        ws.addEventListener('error', () => this._emit('network:ws_error', { id, url }));
        return ws;
    }

    closeSocket(id, code = 1000, reason = 'closed') {
        const ws = this._sockets.get(id);
        if (!ws) return false;
        ws.close(code, reason);
        this._sockets.delete(id);
        return true;
    }

    listSockets() {
        return Array.from(this._sockets.entries()).map(([id, ws]) => ({
            id,
            url: ws.url,
            readyState: ws.readyState
        }));
    }

    /** @private */
    _setOnline(state) {
        this.online = state;
        this._emit('network:status', { online: this.online });
    }

    /** @private */
    _emit(event, payload) {
        if (this.eventBus) this.eventBus.emit(event, payload);
    }
}

/**
 * Register NetworkManager as a Kernel service.
 * @param {import('../kernel/kernel.js').Kernel} kernel
 */
export function registerNetworkService(kernel) {
    let manager = null;

    kernel.services.register({
        name: 'network',
        description: 'ParallelOS Fetch, Connectivity & WebSocket Service',
        dependencies: ['logger'],
        autoStart: true,
        start: async (ctx) => {
            manager = new NetworkManager(kernel.eventBus);
            manager.init();
            if (typeof window !== 'undefined') {
                window.ParallelOS = window.ParallelOS || {};
                window.ParallelOS.network = manager;
            }
            ctx.services.get('logger')?.info('Network', 'Service ready', { online: manager.online });
            return manager;
        },
        stop: async () => {
            if (manager) {
                manager.destroy();
                manager = null;
            }
        }
    });

    return { getInstance: () => manager };
}

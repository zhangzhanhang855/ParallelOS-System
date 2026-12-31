/**
 * ParallelOS System - PWA & Offline Install Manager
 */

export class PWAManager {
    /**
     * @param {import('../kernel/eventBus.js').EventBus|null} [eventBus]
     */
    constructor(eventBus = null) {
        this.eventBus = eventBus;
        this.registration = null;
        this._deferredPrompt = null;
        this.installed = false;
        this._onBeforeInstall = (e) => {
            e.preventDefault();
            this._deferredPrompt = e;
            this._emit('pwa:installable', { canInstall: true });
        };
        this._onInstalled = () => {
            this.installed = true;
            this._deferredPrompt = null;
            this._emit('pwa:installed', { installed: true });
        };
    }

    init() {
        if (typeof window === 'undefined') return;
        window.addEventListener('beforeinstallprompt', this._onBeforeInstall);
        window.addEventListener('appinstalled', this._onInstalled);
    }

    destroy() {
        if (typeof window === 'undefined') return;
        window.removeEventListener('beforeinstallprompt', this._onBeforeInstall);
        window.removeEventListener('appinstalled', this._onInstalled);
    }

    async registerServiceWorker(scriptUrl = './sw.js') {
        if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
            return null;
        }
        try {
            this.registration = await navigator.serviceWorker.register(scriptUrl);
            this._emit('pwa:sw_registered', { scope: this.registration.scope });
            return this.registration;
        } catch (err) {
            this._emit('pwa:sw_error', { error: err.message || String(err) });
            return null;
        }
    }

    canInstall() {
        return Boolean(this._deferredPrompt);
    }

    async promptInstall() {
        if (!this._deferredPrompt) return { outcome: 'unavailable' };
        const promptEvent = this._deferredPrompt;
        this._deferredPrompt = null;
        promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        this._emit('pwa:install_choice', choice);
        return choice;
    }

    /** @private */
    _emit(event, payload) {
        if (this.eventBus) this.eventBus.emit(event, payload);
    }
}

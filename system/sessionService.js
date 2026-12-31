/**
 * ParallelOS System - Session Service
 * Coordinates lock state, user switching, and session lifecycle events.
 */

export const SessionState = Object.freeze({
    UNINITIALIZED: 'uninitialized',
    LOCKED: 'locked',
    AUTHENTICATED: 'authenticated'
});

export class SessionManager {
    /**
     * @param {Object} options
     * @param {import('../security/accountManager.js').AccountManager} options.accountManager
     * @param {import('../kernel/eventBus.js').EventBus|null} [options.eventBus]
     */
    constructor(options) {
        this.accountManager = options.accountManager;
        this.eventBus = options.eventBus || null;
        this.state = SessionState.UNINITIALIZED;
        this.lockedAt = null;
    }

    /**
     * Initialize session state from AccountManager.
     */
    async init() {
        if (!this.accountManager.isSetupComplete()) {
            this.state = SessionState.UNINITIALIZED;
            return this.getSnapshot();
        }

        const active = this.accountManager.getActiveUser();
        if (active) {
            // Default to locked on fresh boot so credentials are verified
            this.state = SessionState.LOCKED;
            this.lockedAt = Date.now();
        } else {
            this.state = SessionState.LOCKED;
            this.lockedAt = Date.now();
        }

        this._emit('session:ready', this.getSnapshot());
        return this.getSnapshot();
    }

    /**
     * Authenticate and unlock into a user session.
     * @param {string} username
     * @param {string} password
     */
    async login(username, password) {
        const user = await this.accountManager.authenticate(username, password);
        this.state = SessionState.AUTHENTICATED;
        this.lockedAt = null;
        this._emit('session:unlocked', { user, mode: 'login' });
        return user;
    }

    /**
     * Lock the current session while keeping activeUserId in AccountManager.
     */
    lock() {
        if (!this.accountManager.isSetupComplete()) {
            return;
        }
        this.state = SessionState.LOCKED;
        this.lockedAt = Date.now();
        this._emit('session:locked', {
            user: this.accountManager.getActiveUser(),
            lockedAt: this.lockedAt
        });
    }

    /**
     * Unlock the currently active user.
     * @param {string} password
     */
    async unlock(password) {
        const active = this.accountManager.getActiveUser();
        if (!active) {
            throw new Error('No active user to unlock');
        }
        const user = await this.accountManager.authenticate(active.username, password);
        this.state = SessionState.AUTHENTICATED;
        this.lockedAt = null;
        this._emit('session:unlocked', { user, mode: 'unlock' });
        return user;
    }

    /**
     * Sign out and return to account selection login screen.
     */
    async signOut() {
        const prevUser = this.accountManager.getActiveUser();
        await this.accountManager.logout();
        this.state = SessionState.LOCKED;
        this.lockedAt = Date.now();
        this._emit('session:signed_out', { previousUser: prevUser });
    }

    /**
     * Switch to another account via credentials.
     * @param {string} username
     * @param {string} password
     */
    async switchUser(username, password) {
        const prevUser = this.accountManager.getActiveUser();
        const user = await this.accountManager.authenticate(username, password);
        this.state = SessionState.AUTHENTICATED;
        this.lockedAt = null;
        this._emit('session:switched', { previousUser: prevUser, user });
        return user;
    }

    getSnapshot() {
        return {
            state: this.state,
            lockedAt: this.lockedAt,
            setupComplete: this.accountManager.isSetupComplete(),
            activeUser: this.accountManager.getActiveUser(),
            users: this.accountManager.listUsers()
        };
    }

    /** @private */
    _emit(event, payload) {
        if (this.eventBus) {
            this.eventBus.emit(event, payload);
        }
    }
}

/**
 * Register the session service on a ParallelOS Kernel instance.
 * @param {import('../kernel/kernel.js').Kernel} kernel
 * @returns {SessionManager}
 */
export function registerSessionService(kernel) {
    if (!kernel || !kernel.services) {
        throw new Error('registerSessionService: valid Kernel instance is required');
    }

    let manager = null;

    kernel.services.register({
        name: 'session',
        description: 'ParallelOS Lock Screen & User Session Service',
        dependencies: ['logger', 'accounts'],
        autoStart: true,
        start: async (ctx) => {
            const accounts = ctx.services.get('accounts');
            manager = new SessionManager({
                accountManager: accounts,
                eventBus: kernel.eventBus
            });
            await manager.init();

            if (typeof window !== 'undefined') {
                window.ParallelOS = window.ParallelOS || {};
                window.ParallelOS.session = manager;
            }

            const logger = ctx.services.get('logger');
            if (logger) {
                logger.info('Session', 'Service ready', { state: manager.state });
            }
            return manager;
        }
    });

    return {
        getInstance: () => manager
    };
}

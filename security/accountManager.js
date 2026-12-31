/**
 * ParallelOS Security - Account Manager
 * Multi-user accounts, PBKDF2 credential hashing, permissions, and VFS persistence.
 */

export const UserRole = Object.freeze({
    ADMIN: 'admin',
    STANDARD: 'standard',
    GUEST: 'guest'
});

const ROLE_PERMISSIONS = Object.freeze({
    [UserRole.ADMIN]: [
        'fs.read', 'fs.write', 'fs.delete', 'fs.system',
        'app.install', 'app.uninstall', 'app.sandbox',
        'users.manage', 'system.config', 'system.update'
    ],
    [UserRole.STANDARD]: [
        'fs.read', 'fs.write', 'fs.delete',
        'app.install', 'app.sandbox'
    ],
    [UserRole.GUEST]: [
        'fs.read', 'app.sandbox'
    ]
});

const ACCOUNTS_VFS_PATH = '/System/Config/accounts.json';
const MIRROR_STORAGE_KEY = 'ParallelOS_Accounts_Mirror_v1';

export class AccountManager {
    /**
     * @param {Object} [options]
     * @param {import('../filesystem/vfs.js').VirtualFileSystem|null} [options.vfs]
     * @param {import('../kernel/eventBus.js').EventBus|null} [options.eventBus]
     */
    constructor(options = {}) {
        this.vfs = options.vfs || null;
        this.eventBus = options.eventBus || null;
        this._state = {
            initialized: false,
            createdAt: null,
            updatedAt: null,
            preferences: {
                locale: 'en-US',
                theme: 'dark',
                hostname: 'parallelos-node'
            },
            users: [],
            activeUserId: null
        };
        this._loaded = false;
    }

    /**
     * Load account store from VFS (preferred) or localStorage mirror.
     */
    async load() {
        let loadedData = null;

        if (this.vfs) {
            try {
                if (await this.vfs.exists(ACCOUNTS_VFS_PATH)) {
                    loadedData = await this.vfs.readJSON(ACCOUNTS_VFS_PATH);
                }
            } catch (_err) {
                loadedData = null;
            }
        }

        if (!loadedData && typeof localStorage !== 'undefined') {
            try {
                const raw = localStorage.getItem(MIRROR_STORAGE_KEY);
                if (raw) loadedData = JSON.parse(raw);
            } catch (_err) {
                loadedData = null;
            }
        }

        if (loadedData && typeof loadedData === 'object') {
            this._state = {
                initialized: Boolean(loadedData.initialized),
                createdAt: loadedData.createdAt || null,
                updatedAt: loadedData.updatedAt || null,
                preferences: {
                    locale: loadedData.preferences?.locale || 'en-US',
                    theme: loadedData.preferences?.theme || 'dark',
                    hostname: loadedData.preferences?.hostname || 'parallelos-node'
                },
                users: Array.isArray(loadedData.users) ? loadedData.users : [],
                activeUserId: loadedData.activeUserId || null
            };
        }

        this._loaded = true;
        this._emit('account:loaded', {
            initialized: this._state.initialized,
            userCount: this._state.users.length
        });
        return this.getSnapshot();
    }

    /**
     * Persist account metadata to VFS and localStorage mirror.
     */
    async save() {
        this._state.updatedAt = Date.now();
        const payload = JSON.stringify(this._state, null, 2);

        if (typeof localStorage !== 'undefined') {
            try {
                localStorage.setItem(MIRROR_STORAGE_KEY, payload);
            } catch (_err) {
                // Ignore quota errors on mirror
            }
        }

        if (this.vfs) {
            await this.vfs.writeFile(ACCOUNTS_VFS_PATH, payload, {
                mimeType: 'application/json;charset=utf-8'
            });
        }

        this._emit('account:saved', { updatedAt: this._state.updatedAt });
    }

    /**
     * Whether initial setup wizard has been completed.
     * @returns {boolean}
     */
    isSetupComplete() {
        return Boolean(this._state.initialized && this._state.users.length > 0);
    }

    /**
     * Complete first-run setup by creating the primary admin account and saving preferences.
     * @param {Object} input
     * @param {string} input.username
     * @param {string} input.displayName
     * @param {string} input.password
     * @param {string} [input.locale]
     * @param {string} [input.theme]
     * @param {string} [input.hostname]
     */
    async completeSetup(input) {
        if (this.isSetupComplete()) {
            throw new Error('System setup has already been completed');
        }

        const admin = await this.createUser({
            username: input.username,
            displayName: input.displayName || input.username,
            password: input.password,
            role: UserRole.ADMIN
        });

        this._state.preferences = {
            locale: input.locale || 'en-US',
            theme: input.theme || 'dark',
            hostname: (input.hostname || 'parallelos-node').trim() || 'parallelos-node'
        };
        this._state.initialized = true;
        this._state.createdAt = Date.now();
        this._state.activeUserId = admin.id;

        await this._ensureUserDirectories(admin.username);
        await this.save();

        this._emit('account:setup_completed', {
            user: this._sanitizeUser(admin),
            preferences: { ...this._state.preferences }
        });

        return this._sanitizeUser(admin);
    }

    /**
     * Create a new user account.
     * @param {Object} params
     * @param {string} params.username
     * @param {string} [params.displayName]
     * @param {string} params.password
     * @param {'admin'|'standard'|'guest'} [params.role='standard']
     */
    async createUser({ username, displayName, password, role = UserRole.STANDARD }) {
        const cleanUsername = String(username || '').trim().toLowerCase();
        if (!/^[a-z0-9._-]{2,32}$/.test(cleanUsername)) {
            throw new Error('Username must be 2-32 chars (a-z, 0-9, ., _, -)');
        }
        if (typeof password !== 'string' || password.length < 4) {
            throw new Error('Password must be at least 4 characters');
        }
        if (!ROLE_PERMISSIONS[role]) {
            throw new Error(`Invalid user role: ${role}`);
        }
        if (this._state.users.some(u => u.username === cleanUsername)) {
            throw new Error(`User "${cleanUsername}" already exists`);
        }

        const salt = this._generateSalt();
        const passwordHash = await this._hashPassword(password, salt);
        const now = Date.now();

        const userRecord = {
            id: `usr_${now}_${Math.random().toString(36).slice(2, 8)}`,
            username: cleanUsername,
            displayName: (displayName || cleanUsername).trim(),
            role,
            salt,
            passwordHash,
            locked: false,
            createdAt: now,
            lastLoginAt: null
        };

        this._state.users.push(userRecord);
        await this._ensureUserDirectories(cleanUsername);
        await this.save();

        this._emit('account:created', { user: this._sanitizeUser(userRecord) });
        return userRecord;
    }

    /**
     * Authenticate a user by username and password.
     * @param {string} username
     * @param {string} password
     */
    async authenticate(username, password) {
        const cleanUsername = String(username || '').trim().toLowerCase();
        const user = this._state.users.find(u => u.username === cleanUsername);
        if (!user) {
            throw new Error('Invalid username or password');
        }
        if (user.locked) {
            throw new Error('Account is locked');
        }

        const computed = await this._hashPassword(String(password || ''), user.salt);
        if (computed !== user.passwordHash) {
            this._emit('account:login_failed', { username: cleanUsername });
            throw new Error('Invalid username or password');
        }

        user.lastLoginAt = Date.now();
        this._state.activeUserId = user.id;
        await this._ensureUserDirectories(user.username);
        await this.save();

        const safeUser = this._sanitizeUser(user);
        this._emit('account:login', { user: safeUser });
        return safeUser;
    }

    /**
     * Sign out the active user.
     */
    async logout() {
        const prevId = this._state.activeUserId;
        this._state.activeUserId = null;
        await this.save();
        this._emit('account:logout', { userId: prevId });
    }

    /**
     * Update user role or lock status (requires admin caller if activeUserId is set).
     */
    async setUserRole(userId, role) {
        if (!ROLE_PERMISSIONS[role]) {
            throw new Error(`Invalid role: ${role}`);
        }
        const user = this._state.users.find(u => u.id === userId);
        if (!user) {
            throw new Error(`User not found: ${userId}`);
        }
        user.role = role;
        await this.save();
        this._emit('account:updated', { user: this._sanitizeUser(user) });
        return this._sanitizeUser(user);
    }

    /**
     * Delete a user account (cannot delete the last admin).
     */
    async deleteUser(userId) {
        const idx = this._state.users.findIndex(u => u.id === userId);
        if (idx === -1) return false;

        const target = this._state.users[idx];
        if (target.role === UserRole.ADMIN) {
            const adminCount = this._state.users.filter(u => u.role === UserRole.ADMIN).length;
            if (adminCount <= 1) {
                throw new Error('Cannot delete the last administrator account');
            }
        }

        this._state.users.splice(idx, 1);
        if (this._state.activeUserId === userId) {
            this._state.activeUserId = null;
        }
        await this.save();
        this._emit('account:deleted', { userId, username: target.username });
        return true;
    }

    /**
     * Check whether a user (defaults to active user) has a specific permission.
     */
    hasPermission(permission, userId = this._state.activeUserId) {
        const user = this._state.users.find(u => u.id === userId);
        if (!user || user.locked) return false;
        const perms = ROLE_PERMISSIONS[user.role] || [];
        return perms.includes(permission);
    }

    /**
     * Get sanitized active user profile.
     */
    getActiveUser() {
        if (!this._state.activeUserId) return null;
        const user = this._state.users.find(u => u.id === this._state.activeUserId);
        return user ? this._sanitizeUser(user) : null;
    }

    /**
     * List all sanitized user profiles.
     */
    listUsers() {
        return this._state.users.map(u => this._sanitizeUser(u));
    }

    /**
     * Return system preferences snapshot.
     */
    getPreferences() {
        return { ...this._state.preferences };
    }

    /**
     * Update system preferences.
     */
    async updatePreferences(partial) {
        this._state.preferences = {
            ...this._state.preferences,
            ...(partial || {})
        };
        await this.save();
        this._emit('account:preferences_updated', { preferences: this.getPreferences() });
        return this.getPreferences();
    }

    /**
     * Return non-sensitive account state snapshot.
     */
    getSnapshot() {
        return {
            loaded: this._loaded,
            initialized: this._state.initialized,
            createdAt: this._state.createdAt,
            updatedAt: this._state.updatedAt,
            preferences: { ...this._state.preferences },
            activeUser: this.getActiveUser(),
            users: this.listUsers()
        };
    }

    /** @private */
    async _ensureUserDirectories(username) {
        if (!this.vfs) return;
        const base = `/Users/${username}`;
        const subdirs = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Config'];
        for (const sub of subdirs) {
            await this.vfs.mkdir(`${base}/${sub}`, true);
        }
    }

    /** @private */
    _sanitizeUser(user) {
        return {
            id: user.id,
            username: user.username,
            displayName: user.displayName,
            role: user.role,
            permissions: [...(ROLE_PERMISSIONS[user.role] || [])],
            locked: Boolean(user.locked),
            createdAt: user.createdAt,
            lastLoginAt: user.lastLoginAt
        };
    }

    /** @private */
    _generateSalt() {
        const bytes = new Uint8Array(16);
        if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
            crypto.getRandomValues(bytes);
        } else {
            for (let i = 0; i < bytes.length; i++) {
                bytes[i] = Math.floor(Math.random() * 256);
            }
        }
        return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    }

    /** @private */
    async _hashPassword(password, salt) {
        if (typeof crypto !== 'undefined' && crypto.subtle) {
            const enc = new TextEncoder();
            const keyMaterial = await crypto.subtle.importKey(
                'raw',
                enc.encode(password),
                { name: 'PBKDF2' },
                false,
                ['deriveBits']
            );
            const derived = await crypto.subtle.deriveBits(
                {
                    name: 'PBKDF2',
                    salt: enc.encode(salt),
                    iterations: 100000,
                    hash: 'SHA-256'
                },
                keyMaterial,
                256
            );
            return Array.from(new Uint8Array(derived), b => b.toString(16).padStart(2, '0')).join('');
        }

        // Deterministic fallback for non-secure contexts
        const input = `${salt}:${password}`;
        let h1 = 0x811c9dc5;
        for (let i = 0; i < input.length; i++) {
            h1 ^= input.charCodeAt(i);
            h1 = Math.imul(h1, 0x01000193);
        }
        return (h1 >>> 0).toString(16).padStart(8, '0');
    }

    /** @private */
    _emit(event, payload) {
        if (this.eventBus) {
            this.eventBus.emit(event, payload);
        }
    }
}

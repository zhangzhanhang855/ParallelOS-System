/**
 * ParallelOS System - Update Manager
 * Checks release manifests, compares SemVer versions, and records update history.
 */

const UPDATE_HISTORY_PATH = '/System/Config/updates.json';

function parseSemver(v) {
    const clean = String(v || '0.0.0').split('-')[0];
    const [maj, min, pat] = clean.split('.').map(n => Number(n) || 0);
    return [maj, min, pat];
}

function compareSemver(a, b) {
    const pa = parseSemver(a);
    const pb = parseSemver(b);
    for (let i = 0; i < 3; i++) {
        if (pa[i] > pb[i]) return 1;
        if (pa[i] < pb[i]) return -1;
    }
    return 0;
}

export class UpdateManager {
    /**
     * @param {import('../kernel/kernel.js').Kernel} kernel
     */
    constructor(kernel) {
        this.kernel = kernel;
        this._history = [];
        this._lastCheck = null;
    }

    async init() {
        const vfs = this.kernel.services.get('vfs');
        if (!vfs) return;
        try {
            if (await vfs.exists(UPDATE_HISTORY_PATH)) {
                const parsed = await vfs.readJSON(UPDATE_HISTORY_PATH);
                if (Array.isArray(parsed)) this._history = parsed;
            }
        } catch (_err) {
            this._history = [];
        }
    }

    /**
     * Check for updates from an inline descriptor or HTTP JSON URL.
     * @param {string|Object} source
     */
    async checkForUpdates(source) {
        let manifest = source;
        if (typeof source === 'string') {
            const net = this.kernel.services.get('network');
            manifest = net ? await net.fetchJson(source) : await (await fetch(source)).json();
        }

        const currentVersion = this.kernel.version;
        const latestVersion = String(manifest?.version || currentVersion);
        const available = compareSemver(latestVersion, currentVersion) > 0;

        this._lastCheck = {
            checkedAt: Date.now(),
            currentVersion,
            latestVersion,
            available,
            notes: String(manifest?.notes || ''),
            channel: String(manifest?.channel || 'stable')
        };

        this.kernel.eventBus.emit('update:checked', this._lastCheck);
        return { ...this._lastCheck };
    }

    /**
     * Record a system update entry and optionally apply config patches to VFS.
     * @param {Object} release
     * @param {string} release.version
     * @param {string} [release.channel='stable']
     * @param {Record<string, any>} [release.configPatches]
     */
    async applyUpdate(release) {
        if (!release || !release.version) {
            throw new Error('UpdateManager.applyUpdate: release.version is required');
        }

        const accounts = this.kernel.services.get('accounts');
        if (accounts && accounts.getActiveUser() && !accounts.hasPermission('system.update')) {
            throw new Error('EACCES: active user does not have system.update permission');
        }

        const vfs = this.kernel.services.get('vfs');
        if (vfs && release.configPatches && typeof release.configPatches === 'object') {
            for (const [cfgPath, value] of Object.entries(release.configPatches)) {
                const norm = vfs.normalizePath(cfgPath);
                if (!norm.startsWith('/System/Config/')) continue;
                const payload = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
                await vfs.writeFile(norm, payload, { mimeType: 'application/json;charset=utf-8' });
            }
        }

        const record = {
            id: `upd_${Date.now()}`,
            fromVersion: this.kernel.version,
            toVersion: String(release.version),
            channel: String(release.channel || 'stable'),
            notes: String(release.notes || ''),
            appliedAt: Date.now()
        };

        this.kernel.version = record.toVersion;
        this._history.unshift(record);
        this._history = this._history.slice(0, 50);

        if (vfs) {
            await vfs.writeFile(UPDATE_HISTORY_PATH, JSON.stringify(this._history, null, 2), {
                mimeType: 'application/json;charset=utf-8'
            });
        }

        this.kernel.eventBus.emit('update:applied', record);
        return record;
    }

    getHistory() {
        return [...this._history];
    }

    getLastCheck() {
        return this._lastCheck ? { ...this._lastCheck } : null;
    }
}

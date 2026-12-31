/**
 * ParallelOS Packages - Package Manager
 * Installs, uninstalls, upgrades, and packs .npkg bundles into VFS and DesktopShell.
 */

import { packNpkgBundle, unpackNpkgBundle } from './npkgSpec.js';

const REGISTRY_PATH = '/System/Config/packages.json';
const APPS_ROOT = '/Applications';

export class PackageManager {
    /**
     * @param {Object} options
     * @param {import('../kernel/kernel.js').Kernel} options.kernel
     * @param {import('../security/sandboxRuntime.js').SandboxRuntime} options.sandbox
     */
    constructor(options) {
        this.kernel = options.kernel;
        this.sandbox = options.sandbox;
        /** @type {Map<string, Object>} */
        this._installed = new Map();
    }

    async init() {
        const vfs = this.kernel.services.get('vfs');
        if (!vfs) return [];

        await vfs.mkdir(APPS_ROOT, true);
        try {
            if (await vfs.exists(REGISTRY_PATH)) {
                const records = await vfs.readJSON(REGISTRY_PATH);
                if (Array.isArray(records)) {
                    this._installed.clear();
                    for (const rec of records) {
                        if (rec && rec.manifest && rec.manifest.id) {
                            this._installed.set(rec.manifest.id, rec);
                            this._registerWithDesktop(rec);
                        }
                    }
                }
            }
        } catch (_err) {
            this._installed.clear();
        }

        this.kernel.eventBus.emit('packages:loaded', { count: this._installed.size });
        return this.listInstalled();
    }

    /**
     * Install or upgrade an .npkg bundle string/object into VFS.
     * @param {string|Object} rawBundle
     * @param {Object} [options]
     * @param {boolean} [options.verifyChecksums=true]
     */
    async install(rawBundle, options = {}) {
        const vfs = this.kernel.services.get('vfs');
        if (!vfs) throw new Error('VFS service is not mounted');

        const accounts = this.kernel.services.get('accounts');
        if (accounts && accounts.getActiveUser() && !accounts.hasPermission('app.install')) {
            throw new Error('EACCES: active user does not have app.install permission');
        }

        const unpacked = await unpackNpkgBundle(rawBundle, options);
        const { manifest, files } = unpacked;
        const installDir = `${APPS_ROOT}/${manifest.id}`;

        await vfs.mkdir(installDir, true);

        const filePaths = [];
        for (const [relPath, content] of Object.entries(files)) {
            const cleanRel = String(relPath).replace(/^\/+/, '');
            const targetPath = `${installDir}/${cleanRel}`;
            await vfs.writeFile(targetPath, content, { mimeType: this._guessMime(cleanRel) });
            filePaths.push(cleanRel);
        }

        const record = {
            manifest,
            installDir,
            files: filePaths,
            installedAt: Date.now(),
            updatedAt: Date.now()
        };

        this._installed.set(manifest.id, record);
        await this._saveRegistry();
        this._registerWithDesktop(record);

        this.kernel.eventBus.emit('package:installed', {
            id: manifest.id,
            name: manifest.name,
            version: manifest.version
        });

        return record;
    }

    /**
     * Uninstall an installed package and remove its VFS directory.
     * @param {string} appId
     */
    async uninstall(appId) {
        const record = this._installed.get(appId);
        if (!record) return false;

        const accounts = this.kernel.services.get('accounts');
        if (accounts && accounts.getActiveUser() && !accounts.hasPermission('app.uninstall')) {
            throw new Error('EACCES: active user does not have app.uninstall permission');
        }

        const vfs = this.kernel.services.get('vfs');
        if (vfs && record.installDir) {
            await vfs.remove(record.installDir, true);
        }

        this._installed.delete(appId);
        await this._saveRegistry();

        this.kernel.eventBus.emit('package:uninstalled', { id: appId });
        return true;
    }

    /**
     * Pack an installed app from VFS back into an .npkg JSON bundle string.
     * @param {string} appId
     */
    async packInstalled(appId) {
        const record = this._installed.get(appId);
        if (!record) {
            throw new Error(`Package not installed: ${appId}`);
        }
        const vfs = this.kernel.services.get('vfs');
        if (!vfs) throw new Error('VFS service is not mounted');

        const files = {};
        for (const relPath of record.files || []) {
            files[relPath] = await vfs.readText(`${record.installDir}/${relPath}`);
        }
        return packNpkgBundle(record.manifest, files);
    }

    listInstalled() {
        return Array.from(this._installed.values()).map(r => ({
            ...r,
            manifest: { ...r.manifest }
        }));
    }

    getInstalled(appId) {
        return this._installed.get(appId) || null;
    }

    /** @private */
    _registerWithDesktop(record) {
        const desktop = this.kernel.services.get('desktop');
        if (!desktop || typeof desktop.registerApp !== 'function') return;

        const { manifest, installDir } = record;
        desktop.registerApp({
            id: manifest.id,
            title: manifest.name,
            icon: manifest.icon || '📦',
            category: manifest.category || 'Other',
            launch: async () => {
                const vfs = this.kernel.services.get('vfs');
                const winMgr = this.kernel.services.get('windows');
                if (!vfs || !winMgr) return;

                const entryPath = `${installDir}/${manifest.entry}`;
                const html = await vfs.readText(entryPath);
                const host = document.createElement('div');
                host.style.cssText = 'width:100%;height:100%;';

                const instance = this.sandbox.launch(manifest, html, host);
                winMgr.createWindow({
                    title: manifest.name,
                    icon: manifest.icon || '📦',
                    width: manifest.window?.width || 640,
                    height: manifest.window?.height || 440,
                    resizable: manifest.window?.resizable !== false,
                    content: host,
                    onClose: () => {
                        this.sandbox.terminate(instance.instanceId, 'window-closed');
                    }
                });
            }
        });
    }

    /** @private */
    async _saveRegistry() {
        const vfs = this.kernel.services.get('vfs');
        if (!vfs) return;
        const list = Array.from(this._installed.values());
        await vfs.writeFile(REGISTRY_PATH, JSON.stringify(list, null, 2), {
            mimeType: 'application/json;charset=utf-8'
        });
    }

    /** @private */
    _guessMime(filePath) {
        const lower = filePath.toLowerCase();
        if (lower.endsWith('.html')) return 'text/html;charset=utf-8';
        if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'text/javascript;charset=utf-8';
        if (lower.endsWith('.css')) return 'text/css;charset=utf-8';
        if (lower.endsWith('.json')) return 'application/json;charset=utf-8';
        return 'text/plain;charset=utf-8';
    }
}

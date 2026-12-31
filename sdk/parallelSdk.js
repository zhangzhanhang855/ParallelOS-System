/**
 * ParallelOS SDK - App Development Kit
 * Client wrappers for sandboxed .npkg apps, bundle builders, and host bridge helpers.
 */

import { packNpkgBundle, validateManifest } from '../packages/npkgSpec.js';

/**
 * Create a safe SDK client for inside a sandboxed ParallelOS app iframe.
 */
export function createSdkClient() {
    const host = typeof window !== 'undefined' ? window.ParallelOSApp : null;

    return Object.freeze({
        id: host?.id || 'standalone-app',
        version: host?.version || '0.0.0',
        permissions: Object.freeze([...(host?.permissions || [])]),
        isSandboxed: Boolean(host),

        fs: {
            async readText(path) {
                if (!host?.fs?.readText) throw new Error('SDK: fs.readText unavailable outside sandbox');
                return host.fs.readText(path);
            },
            async writeText(path, content) {
                if (!host?.fs?.writeText) throw new Error('SDK: fs.writeText unavailable outside sandbox');
                return host.fs.writeText(path, content);
            }
        },

        storage: {
            async get(key) {
                if (!host?.storage?.get) return null;
                return host.storage.get(key);
            },
            async set(key, value) {
                if (!host?.storage?.set) return false;
                return host.storage.set(key, value);
            }
        },

        async notify(title, body = '') {
            if (host?.notify) {
                return host.notify(title, body);
            }
            return false;
        },

        async systemInfo() {
            if (host?.systemInfo) {
                return host.systemInfo();
            }
            return { name: 'Standalone', version: '0.0.0', state: 'standalone' };
        }
    });
}

/**
 * Validate manifest and pack an .npkg JSON bundle string.
 * @param {Object} manifest
 * @param {Record<string, string>} files
 */
export async function buildNpkgApp(manifest, files) {
    const check = validateManifest(manifest);
    if (!check.valid) {
        throw new Error(`SDK manifest validation failed: ${check.errors.join('; ')}`);
    }
    return packNpkgBundle(check.normalized, files);
}

/**
 * Host-side SDK bridge for registering extensions against a running Kernel.
 */
export class HostSdkBridge {
    /**
     * @param {import('../kernel/kernel.js').Kernel} kernel
     */
    constructor(kernel) {
        this.kernel = kernel;
    }

    registerService(definition) {
        this.kernel.services.register(definition);
    }

    registerDesktopApp(appSpec) {
        const desktop = this.kernel.services.get('desktop');
        if (!desktop) throw new Error('HostSdkBridge: desktop service not mounted');
        desktop.registerApp(appSpec);
    }

    registerFileHandler(appId, handlerFn) {
        const assoc = this.kernel.services.get('associations');
        if (assoc && typeof assoc.registerHandler === 'function') {
            assoc.registerHandler(appId, handlerFn);
        }
    }

    emitNotification(title, body, source = 'SDK') {
        this.kernel.eventBus.emit('notification:push', { title, body, source });
    }
}

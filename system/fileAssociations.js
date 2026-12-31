/**
 * ParallelOS System - File Associations Manager
 * Maps file extensions to default and user-configured applications.
 */

const ASSOC_CONFIG_PATH = '/System/Config/associations.json';

export const DEFAULT_ASSOCIATIONS = Object.freeze({
    '.txt': 'notepad',
    '.md': 'notepad',
    '.log': 'notepad',
    '.json': 'code-editor',
    '.js': 'code-editor',
    '.mjs': 'code-editor',
    '.css': 'code-editor',
    '.html': 'code-editor',
    '.png': 'image-viewer',
    '.jpg': 'image-viewer',
    '.jpeg': 'image-viewer',
    '.webp': 'image-viewer',
    '.gif': 'image-viewer',
    '.mp3': 'media-player',
    '.wav': 'media-player',
    '.ogg': 'media-player',
    '.mp4': 'media-player',
    '.webm': 'media-player',
    '.zip': 'archive-tool',
    '.npkg': 'package-installer'
});

export class FileAssociationManager {
    /**
     * @param {Object} [options]
     * @param {import('../filesystem/vfs.js').VirtualFileSystem|null} [options.vfs]
     * @param {import('../kernel/eventBus.js').EventBus|null} [options.eventBus]
     */
    constructor(options = {}) {
        this.vfs = options.vfs || null;
        this.eventBus = options.eventBus || null;
        this._overrides = {};
        this._handlers = new Map();
    }

    async load() {
        if (!this.vfs) return;
        try {
            if (await this.vfs.exists(ASSOC_CONFIG_PATH)) {
                const data = await this.vfs.readJSON(ASSOC_CONFIG_PATH);
                if (data && typeof data === 'object') {
                    this._overrides = { ...data };
                }
            }
        } catch (_err) {
            this._overrides = {};
        }
    }

    registerHandler(appId, handlerFn) {
        if (typeof handlerFn === 'function') {
            this._handlers.set(appId, handlerFn);
        }
    }

    getExtension(filePath) {
        const clean = String(filePath || '').toLowerCase();
        const idx = clean.lastIndexOf('.');
        return idx >= 0 ? clean.slice(idx) : '';
    }

    resolveAppId(filePath) {
        const ext = this.getExtension(filePath);
        return this._overrides[ext] || DEFAULT_ASSOCIATIONS[ext] || 'notepad';
    }

    async setAssociation(ext, appId) {
        const normalizedExt = ext.startsWith('.') ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
        this._overrides[normalizedExt] = appId;
        if (this.vfs) {
            await this.vfs.writeFile(ASSOC_CONFIG_PATH, JSON.stringify(this._overrides, null, 2), {
                mimeType: 'application/json;charset=utf-8'
            });
        }
        if (this.eventBus) {
            this.eventBus.emit('associations:updated', { ext: normalizedExt, appId });
        }
    }

    listAll() {
        return { ...DEFAULT_ASSOCIATIONS, ...this._overrides };
    }

    async openFile(filePath, kernel) {
        const appId = this.resolveAppId(filePath);
        const handler = this._handlers.get(appId);
        if (handler) {
            await handler(filePath, kernel);
            return true;
        }
        const desktop = kernel?.services?.get('desktop');
        const app = desktop?.listApps().find(a => a.id === appId);
        if (app) {
            await app.launch(kernel, filePath);
            return true;
        }
        if (this.eventBus) {
            this.eventBus.emit('file:open', { path: filePath, appId });
        }
        return false;
    }
}

/**
 * ParallelOS FileSystem - Virtual File System (VFS)
 * IndexedDB metadata + OPFS (with IndexedDB Blob fallback) file payloads.
 */

import { OPFSAdapter } from './opfsAdapter.js';

const DEFAULT_DB_NAME = 'ParallelOS_VFS_DB';
const DB_VERSION = 1;
const STORE_NODES = 'nodes';
const STORE_BLOBS = 'blobs';

export const NodeType = Object.freeze({
    FILE: 'file',
    DIR: 'dir'
});

export class VirtualFileSystem {
    /**
     * @param {Object} [options]
     * @param {string} [options.dbName]
     * @param {import('../kernel/eventBus.js').EventBus} [options.eventBus]
     */
    constructor(options = {}) {
        this.dbName = options.dbName || DEFAULT_DB_NAME;
        this.eventBus = options.eventBus || null;
        this.opfs = new OPFSAdapter(options.opfsDirName || 'parallelos_vfs_blocks');
        this._db = null;
        this._ready = false;
    }

    /**
     * Normalize any path into canonical POSIX form starting with '/'.
     * @param {string} rawPath
     * @returns {string}
     */
    normalizePath(rawPath) {
        if (typeof rawPath !== 'string' || !rawPath.trim()) {
            return '/';
        }
        const parts = rawPath.replace(/\\/g, '/').split('/');
        const stack = [];
        for (const part of parts) {
            if (!part || part === '.') continue;
            if (part === '..') {
                stack.pop();
            } else {
                stack.push(part);
            }
        }
        return '/' + stack.join('/');
    }

    /**
     * Split canonical path into parent directory and basename.
     * @param {string} path
     * @returns {{ parent: string, name: string }}
     */
    splitPath(path) {
        const norm = this.normalizePath(path);
        if (norm === '/') {
            return { parent: '/', name: '' };
        }
        const idx = norm.lastIndexOf('/');
        return {
            parent: idx === 0 ? '/' : norm.slice(0, idx),
            name: norm.slice(idx + 1)
        };
    }

    /**
     * Open IndexedDB and initialize OPFS adapter.
     * @returns {Promise<void>}
     */
    async mount() {
        if (this._ready) return;

        this._db = await this._openDatabase();
        await this.opfs.init();

        const root = await this._getNode('/');
        if (!root) {
            const now = Date.now();
            await this._putNode({
                path: '/',
                parent: null,
                name: '',
                type: NodeType.DIR,
                size: 0,
                mimeType: 'inode/directory',
                storage: 'none',
                blockId: null,
                createdAt: now,
                updatedAt: now,
                metadata: {}
            });
        }

        this._ready = true;
        this._emit('fs:mounted', {
            dbName: this.dbName,
            opfsSupported: this.opfs.supported
        });
    }

    /**
     * Unmount and close IndexedDB connection.
     */
    async unmount() {
        if (this._db) {
            this._db.close();
            this._db = null;
        }
        this._ready = false;
        this._emit('fs:unmounted', { dbName: this.dbName });
    }

    /**
     * Create a directory (recursively by default).
     * @param {string} dirPath
     * @param {boolean} [recursive=true]
     */
    async mkdir(dirPath, recursive = true) {
        this._ensureMounted();
        const norm = this.normalizePath(dirPath);
        if (norm === '/') return this._getNode('/');

        const existing = await this._getNode(norm);
        if (existing) {
            if (existing.type !== NodeType.DIR) {
                throw new Error(`ENOTDIR: "${norm}" already exists and is not a directory`);
            }
            return existing;
        }

        const { parent, name } = this.splitPath(norm);
        const parentNode = await this._getNode(parent);
        if (!parentNode) {
            if (!recursive) {
                throw new Error(`ENOENT: parent directory "${parent}" does not exist`);
            }
            await this.mkdir(parent, true);
        } else if (parentNode.type !== NodeType.DIR) {
            throw new Error(`ENOTDIR: "${parent}" is not a directory`);
        }

        const now = Date.now();
        const dirNode = {
            path: norm,
            parent,
            name,
            type: NodeType.DIR,
            size: 0,
            mimeType: 'inode/directory',
            storage: 'none',
            blockId: null,
            createdAt: now,
            updatedAt: now,
            metadata: {}
        };
        await this._putNode(dirNode);
        this._emit('fs:mkdir', { path: norm });
        return dirNode;
    }

    /**
     * Check if a node exists.
     * @param {string} targetPath
     * @returns {Promise<boolean>}
     */
    async exists(targetPath) {
        this._ensureMounted();
        const node = await this._getNode(this.normalizePath(targetPath));
        return Boolean(node);
    }

    /**
     * Return metadata for a file or directory.
     * @param {string} targetPath
     */
    async stat(targetPath) {
        this._ensureMounted();
        const norm = this.normalizePath(targetPath);
        const node = await this._getNode(norm);
        if (!node) {
            throw new Error(`ENOENT: "${norm}" not found`);
        }
        return { ...node };
    }

    /**
     * List entries inside a directory.
     * @param {string} [dirPath='/']
     */
    async readdir(dirPath = '/') {
        this._ensureMounted();
        const norm = this.normalizePath(dirPath);
        const node = await this._getNode(norm);
        if (!node) {
            throw new Error(`ENOENT: "${norm}" not found`);
        }
        if (node.type !== NodeType.DIR) {
            throw new Error(`ENOTDIR: "${norm}" is not a directory`);
        }

        const entries = await this._getChildren(norm);
        entries.sort((a, b) => {
            if (a.type !== b.type) return a.type === NodeType.DIR ? -1 : 1;
            return a.name.localeCompare(b.name);
        });
        return entries;
    }

    /**
     * Write content to a file (creates parent directories if needed).
     * @param {string} filePath
     * @param {string|Blob|ArrayBuffer|ArrayBufferView} content
     * @param {Object} [options]
     * @param {string} [options.mimeType]
     */
    async writeFile(filePath, content, options = {}) {
        this._ensureMounted();
        const norm = this.normalizePath(filePath);
        if (norm === '/') {
            throw new Error('EISDIR: cannot write to root directory');
        }

        const { parent, name } = this.splitPath(norm);
        await this.mkdir(parent, true);

        const existing = await this._getNode(norm);
        if (existing && existing.type === NodeType.DIR) {
            throw new Error(`EISDIR: "${norm}" is a directory`);
        }

        const blob = this._toBlob(content, options.mimeType);
        const blockId = existing && existing.blockId
            ? existing.blockId
            : `blk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

        let storage = 'idb';
        if (this.opfs.supported) {
            try {
                await this.opfs.writeBlock(blockId, blob);
                storage = 'opfs';
            } catch (_err) {
                await this._putBlobFallback(blockId, blob);
                storage = 'idb';
            }
        } else {
            await this._putBlobFallback(blockId, blob);
            storage = 'idb';
        }

        const now = Date.now();
        const node = {
            path: norm,
            parent,
            name,
            type: NodeType.FILE,
            size: blob.size,
            mimeType: blob.type || options.mimeType || 'application/octet-stream',
            storage,
            blockId,
            createdAt: existing ? existing.createdAt : now,
            updatedAt: now,
            metadata: existing ? { ...existing.metadata, ...(options.metadata || {}) } : (options.metadata || {})
        };

        await this._putNode(node);
        this._emit('fs:write', { path: norm, size: node.size, storage });
        return { ...node };
    }

    /**
     * Append string/Blob data to an existing or new file.
     * @param {string} filePath
     * @param {string|Blob|ArrayBuffer|ArrayBufferView} content
     */
    async appendFile(filePath, content) {
        this._ensureMounted();
        const norm = this.normalizePath(filePath);
        const existing = await this._getNode(norm);
        if (!existing) {
            return this.writeFile(norm, content);
        }
        if (existing.type === NodeType.DIR) {
            throw new Error(`EISDIR: "${norm}" is a directory`);
        }
        const prevBlob = await this.readBlob(norm);
        const nextBlob = this._toBlob(content, existing.mimeType);
        const combined = new Blob([prevBlob, nextBlob], { type: existing.mimeType });
        return this.writeFile(norm, combined, { mimeType: existing.mimeType });
    }

    /**
     * Read file as Blob.
     * @param {string} filePath
     * @returns {Promise<Blob>}
     */
    async readBlob(filePath) {
        this._ensureMounted();
        const norm = this.normalizePath(filePath);
        const node = await this._getNode(norm);
        if (!node) {
            throw new Error(`ENOENT: "${norm}" not found`);
        }
        if (node.type === NodeType.DIR) {
            throw new Error(`EISDIR: "${norm}" is a directory`);
        }

        if (node.storage === 'opfs' && this.opfs.supported) {
            const opfsBlob = await this.opfs.readBlock(node.blockId);
            if (opfsBlob) return opfsBlob;
        }

        const fallbackBlob = await this._getBlobFallback(node.blockId);
        if (!fallbackBlob) {
            return new Blob([], { type: node.mimeType || 'application/octet-stream' });
        }
        return fallbackBlob;
    }

    /**
     * Read file as UTF-8 text.
     * @param {string} filePath
     * @returns {Promise<string>}
     */
    async readText(filePath) {
        const blob = await this.readBlob(filePath);
        return blob.text();
    }

    /**
     * Read and parse JSON file.
     * @param {string} filePath
     * @returns {Promise<any>}
     */
    async readJSON(filePath) {
        const text = await this.readText(filePath);
        return JSON.parse(text);
    }

    /**
     * Copy a file or directory tree.
     * @param {string} srcPath
     * @param {string} destPath
     */
    async copy(srcPath, destPath) {
        this._ensureMounted();
        const srcNorm = this.normalizePath(srcPath);
        const destNorm = this.normalizePath(destPath);
        const srcNode = await this._getNode(srcNorm);
        if (!srcNode) {
            throw new Error(`ENOENT: "${srcNorm}" not found`);
        }

        if (srcNode.type === NodeType.FILE) {
            const blob = await this.readBlob(srcNorm);
            await this.writeFile(destNorm, blob, { mimeType: srcNode.mimeType, metadata: srcNode.metadata });
            return;
        }

        await this.mkdir(destNorm, true);
        const children = await this.readdir(srcNorm);
        for (const child of children) {
            await this.copy(child.path, `${destNorm === '/' ? '' : destNorm}/${child.name}`);
        }
        this._emit('fs:copy', { from: srcNorm, to: destNorm });
    }

    /**
     * Move or rename a file or directory tree.
     * @param {string} srcPath
     * @param {string} destPath
     */
    async move(srcPath, destPath) {
        this._ensureMounted();
        const srcNorm = this.normalizePath(srcPath);
        const destNorm = this.normalizePath(destPath);
        if (srcNorm === '/') {
            throw new Error('EPERM: cannot move root directory');
        }
        if (srcNorm === destNorm) return;

        await this.copy(srcNorm, destNorm);
        await this.remove(srcNorm, true);
        this._emit('fs:move', { from: srcNorm, to: destNorm });
    }

    /**
     * Remove a file or directory.
     * @param {string} targetPath
     * @param {boolean} [recursive=false]
     */
    async remove(targetPath, recursive = false) {
        this._ensureMounted();
        const norm = this.normalizePath(targetPath);
        if (norm === '/') {
            throw new Error('EPERM: cannot remove root directory');
        }

        const node = await this._getNode(norm);
        if (!node) return false;

        if (node.type === NodeType.DIR) {
            const children = await this._getChildren(norm);
            if (children.length > 0 && !recursive) {
                throw new Error(`ENOTEMPTY: directory "${norm}" is not empty`);
            }
            for (const child of children) {
                await this.remove(child.path, true);
            }
        } else if (node.blockId) {
            await this.opfs.deleteBlock(node.blockId);
            await this._deleteBlobFallback(node.blockId);
        }

        await this._deleteNode(norm);
        this._emit('fs:remove', { path: norm });
        return true;
    }

    /**
     * Search files/directories by substring or regex.
     * @param {string} query
     * @param {string} [startPath='/']
     */
    async search(query, startPath = '/') {
        this._ensureMounted();
        const q = String(query || '').toLowerCase();
        const results = [];
        const walk = async (dir) => {
            const entries = await this.readdir(dir);
            for (const entry of entries) {
                if (!q || entry.name.toLowerCase().includes(q) || entry.path.toLowerCase().includes(q)) {
                    results.push(entry);
                }
                if (entry.type === NodeType.DIR) {
                    await walk(entry.path);
                }
            }
        };
        await walk(this.normalizePath(startPath));
        return results;
    }

    /**
     * Estimate browser storage usage and quota.
     */
    async getDiskUsage() {
        if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
            const est = await navigator.storage.estimate();
            return {
                usage: est.usage || 0,
                quota: est.quota || 0,
                opfsSupported: this.opfs.supported
            };
        }
        return { usage: 0, quota: 0, opfsSupported: this.opfs.supported };
    }

    /** @private */
    _ensureMounted() {
        if (!this._ready || !this._db) {
            throw new Error('VirtualFileSystem is not mounted yet');
        }
    }

    /** @private */
    _emit(event, payload) {
        if (this.eventBus) {
            this.eventBus.emit(event, payload);
        }
    }

    /** @private */
    _toBlob(content, mimeType) {
        if (content instanceof Blob) {
            return mimeType && content.type !== mimeType
                ? new Blob([content], { type: mimeType })
                : content;
        }
        if (typeof content === 'string') {
            return new Blob([content], { type: mimeType || 'text/plain;charset=utf-8' });
        }
        if (ArrayBuffer.isView(content)) {
            return new Blob([content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength)], {
                type: mimeType || 'application/octet-stream'
            });
        }
        if (content instanceof ArrayBuffer) {
            return new Blob([content], { type: mimeType || 'application/octet-stream' });
        }
        return new Blob([JSON.stringify(content, null, 2)], {
            type: mimeType || 'application/json;charset=utf-8'
        });
    }

    /** @private */
    _openDatabase() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(this.dbName, DB_VERSION);
            req.onupgradeneeded = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains(STORE_NODES)) {
                    const nodeStore = db.createObjectStore(STORE_NODES, { keyPath: 'path' });
                    nodeStore.createIndex('parent', 'parent', { unique: false });
                }
                if (!db.objectStoreNames.contains(STORE_BLOBS)) {
                    db.createObjectStore(STORE_BLOBS, { keyPath: 'blockId' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('Failed to open VFS IndexedDB'));
        });
    }

    /** @private */
    _getNode(path) {
        return new Promise((resolve, reject) => {
            const tx = this._db.transaction(STORE_NODES, 'readonly');
            const req = tx.objectStore(STORE_NODES).get(path);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
    }

    /** @private */
    _putNode(node) {
        return new Promise((resolve, reject) => {
            const tx = this._db.transaction(STORE_NODES, 'readwrite');
            const req = tx.objectStore(STORE_NODES).put(node);
            req.onsuccess = () => resolve(node);
            req.onerror = () => reject(req.error);
        });
    }

    /** @private */
    _deleteNode(path) {
        return new Promise((resolve, reject) => {
            const tx = this._db.transaction(STORE_NODES, 'readwrite');
            const req = tx.objectStore(STORE_NODES).delete(path);
            req.onsuccess = () => resolve(true);
            req.onerror = () => reject(req.error);
        });
    }

    /** @private */
    _getChildren(parentPath) {
        return new Promise((resolve, reject) => {
            const tx = this._db.transaction(STORE_NODES, 'readonly');
            const index = tx.objectStore(STORE_NODES).index('parent');
            const req = index.getAll(parentPath);
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    }

    /** @private */
    _putBlobFallback(blockId, blob) {
        return new Promise((resolve, reject) => {
            const tx = this._db.transaction(STORE_BLOBS, 'readwrite');
            const req = tx.objectStore(STORE_BLOBS).put({ blockId, blob });
            req.onsuccess = () => resolve(true);
            req.onerror = () => reject(req.error);
        });
    }

    /** @private */
    _getBlobFallback(blockId) {
        return new Promise((resolve, reject) => {
            const tx = this._db.transaction(STORE_BLOBS, 'readonly');
            const req = tx.objectStore(STORE_BLOBS).get(blockId);
            req.onsuccess = () => resolve(req.result ? req.result.blob : null);
            req.onerror = () => reject(req.error);
        });
    }

    /** @private */
    _deleteBlobFallback(blockId) {
        return new Promise((resolve, reject) => {
            const tx = this._db.transaction(STORE_BLOBS, 'readwrite');
            const req = tx.objectStore(STORE_BLOBS).delete(blockId);
            req.onsuccess = () => resolve(true);
            req.onerror = () => reject(req.error);
        });
    }
}

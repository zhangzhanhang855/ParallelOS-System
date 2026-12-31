/**
 * ParallelOS FileSystem - Recycle Bin Manager
 * Soft-deletes VFS nodes into /Trash with original path metadata for restoration.
 */

const TRASH_INDEX_PATH = '/System/Config/trash.json';
const TRASH_DIR = '/Trash';

export class RecycleBinManager {
    /**
     * @param {Object} options
     * @param {import('./vfs.js').VirtualFileSystem} options.vfs
     * @param {import('../kernel/eventBus.js').EventBus|null} [options.eventBus]
     */
    constructor(options) {
        this.vfs = options.vfs;
        this.eventBus = options.eventBus || null;
        this._items = [];
    }

    async init() {
        await this.vfs.mkdir(TRASH_DIR, true);
        try {
            if (await this.vfs.exists(TRASH_INDEX_PATH)) {
                const parsed = await this.vfs.readJSON(TRASH_INDEX_PATH);
                if (Array.isArray(parsed)) this._items = parsed;
            }
        } catch (_err) {
            this._items = [];
        }
        return this.listItems();
    }

    async moveToTrash(targetPath) {
        const norm = this.vfs.normalizePath(targetPath);
        if (norm === '/' || norm === TRASH_DIR || norm.startsWith(`${TRASH_DIR}/`)) {
            throw new Error(`Cannot move "${norm}" to Trash`);
        }

        const stat = await this.vfs.stat(norm);
        const id = `tr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const trashedPath = `${TRASH_DIR}/${id}_${stat.name}`;

        await this.vfs.move(norm, trashedPath);

        const record = {
            id,
            name: stat.name,
            type: stat.type,
            originalPath: norm,
            trashedPath,
            size: stat.size || 0,
            deletedAt: Date.now()
        };
        this._items.push(record);
        await this._saveIndex();

        if (this.eventBus) {
            this.eventBus.emit('trash:updated', { action: 'move', item: record });
        }
        return record;
    }

    async restore(trashId) {
        const idx = this._items.findIndex(item => item.id === trashId);
        if (idx === -1) {
            throw new Error(`Trash item not found: ${trashId}`);
        }
        const record = this._items[idx];
        let dest = record.originalPath;
        if (await this.vfs.exists(dest)) {
            const parts = dest.split('/');
            const file = parts.pop();
            dest = `${parts.join('/') || ''}/restored_${Date.now()}_${file}`;
        }

        await this.vfs.move(record.trashedPath, dest);
        this._items.splice(idx, 1);
        await this._saveIndex();

        if (this.eventBus) {
            this.eventBus.emit('trash:updated', { action: 'restore', item: record, restoredTo: dest });
        }
        return dest;
    }

    async deletePermanently(trashId) {
        const idx = this._items.findIndex(item => item.id === trashId);
        if (idx === -1) return false;
        const record = this._items[idx];
        await this.vfs.remove(record.trashedPath, true);
        this._items.splice(idx, 1);
        await this._saveIndex();

        if (this.eventBus) {
            this.eventBus.emit('trash:updated', { action: 'delete', item: record });
        }
        return true;
    }

    async emptyTrash() {
        for (const item of [...this._items]) {
            await this.vfs.remove(item.trashedPath, true);
        }
        this._items = [];
        await this._saveIndex();
        if (this.eventBus) {
            this.eventBus.emit('trash:updated', { action: 'empty' });
        }
    }

    listItems() {
        return [...this._items];
    }

    /** @private */
    async _saveIndex() {
        await this.vfs.writeFile(TRASH_INDEX_PATH, JSON.stringify(this._items, null, 2), {
            mimeType: 'application/json;charset=utf-8'
        });
    }
}

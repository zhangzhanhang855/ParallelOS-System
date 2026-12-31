/**
 * ParallelOS FileSystem - OPFS Adapter
 * Optional binary storage backend using Origin Private File System (OPFS).
 */

export class OPFSAdapter {
    constructor(rootDirName = 'parallelos_blocks') {
        this.rootDirName = rootDirName;
        this.supported = false;
        this._rootHandle = null;
        this._blocksDir = null;
    }

    /**
     * Detect and initialize OPFS directory handle.
     * @returns {Promise<boolean>}
     */
    async init() {
        if (
            typeof navigator === 'undefined' ||
            !navigator.storage ||
            typeof navigator.storage.getDirectory !== 'function'
        ) {
            this.supported = false;
            return false;
        }

        try {
            const root = await navigator.storage.getDirectory();
            const blocksDir = await root.getDirectoryHandle(this.rootDirName, { create: true });
            this._rootHandle = root;
            this._blocksDir = blocksDir;
            this.supported = true;
            return true;
        } catch (_err) {
            this.supported = false;
            this._rootHandle = null;
            this._blocksDir = null;
            return false;
        }
    }

    /**
     * Write a Blob or ArrayBuffer/Uint8Array under a block key.
     * @param {string} blockId
     * @param {Blob|ArrayBuffer|ArrayBufferView|string} data
     * @returns {Promise<number>} Byte length written
     */
    async writeBlock(blockId, data) {
        if (!this.supported || !this._blocksDir) {
            throw new Error('OPFS is not available');
        }

        const fileHandle = await this._blocksDir.getFileHandle(blockId, { create: true });
        const writable = await fileHandle.createWritable();

        let blob;
        if (data instanceof Blob) {
            blob = data;
        } else if (typeof data === 'string') {
            blob = new Blob([data], { type: 'text/plain;charset=utf-8' });
        } else if (ArrayBuffer.isView(data)) {
            blob = new Blob([data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)]);
        } else if (data instanceof ArrayBuffer) {
            blob = new Blob([data]);
        } else {
            blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
        }

        await writable.write(blob);
        await writable.close();
        return blob.size;
    }

    /**
     * Read a block as a Blob.
     * @param {string} blockId
     * @returns {Promise<Blob|null>}
     */
    async readBlock(blockId) {
        if (!this.supported || !this._blocksDir) {
            return null;
        }
        try {
            const fileHandle = await this._blocksDir.getFileHandle(blockId, { create: false });
            return await fileHandle.getFile();
        } catch (_err) {
            return null;
        }
    }

    /**
     * Delete a block file.
     * @param {string} blockId
     * @returns {Promise<boolean>}
     */
    async deleteBlock(blockId) {
        if (!this.supported || !this._blocksDir) {
            return false;
        }
        try {
            await this._blocksDir.removeEntry(blockId);
            return true;
        } catch (_err) {
            return false;
        }
    }
}

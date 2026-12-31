/**
 * ParallelOS System - Backup & Restore Manager
 * Exports and restores VFS snapshots and system configuration bundles.
 */

export const BACKUP_FORMAT = 'parallelos.backup';
export const BACKUP_VERSION = '1.0';

export class BackupManager {
    /**
     * @param {import('../kernel/kernel.js').Kernel} kernel
     */
    constructor(kernel) {
        this.kernel = kernel;
    }

    /**
     * Export a JSON backup object covering /System/Config and /Users.
     * @param {Object} [options]
     * @param {string[]} [options.roots=['/System/Config', '/Users']]
     * @param {number} [options.maxFileBytes=262144]
     */
    async exportSnapshot(options = {}) {
        const vfs = this.kernel.services.get('vfs');
        if (!vfs) throw new Error('BackupManager: VFS service is not mounted');

        const roots = Array.isArray(options.roots) ? options.roots : ['/System/Config', '/Users'];
        const maxFileBytes = options.maxFileBytes || 262144;
        const files = [];
        const skipped = [];

        const walk = async (dirPath) => {
            if (!(await vfs.exists(dirPath))) return;
            const entries = await vfs.readdir(dirPath);
            for (const entry of entries) {
                if (entry.type === 'dir') {
                    await walk(entry.path);
                } else if (entry.type === 'file') {
                    if ((entry.size || 0) > maxFileBytes) {
                        skipped.push({ path: entry.path, reason: 'exceeds maxFileBytes' });
                        continue;
                    }
                    const text = await vfs.readText(entry.path);
                    files.push({
                        path: entry.path,
                        mimeType: entry.mimeType || 'text/plain;charset=utf-8',
                        content: text
                    });
                }
            }
        };

        for (const root of roots) {
            await walk(root);
        }

        const snapshot = {
            format: BACKUP_FORMAT,
            version: BACKUP_VERSION,
            createdAt: new Date().toISOString(),
            kernel: {
                name: this.kernel.name,
                version: this.kernel.version,
                build: this.kernel.build
            },
            roots,
            fileCount: files.length,
            skipped,
            files
        };

        this.kernel.eventBus.emit('backup:exported', { fileCount: files.length, skipped: skipped.length });
        return snapshot;
    }

    /**
     * Trigger a browser download of the backup JSON snapshot.
     * @param {string} [filename]
     */
    async downloadBackup(filename) {
        const snap = await this.exportSnapshot();
        const json = JSON.stringify(snap, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename || `parallelos-backup-${Date.now()}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return snap;
    }

    /**
     * Restore files from a backup JSON string or object into VFS.
     * @param {string|Object} rawSnapshot
     */
    async restoreSnapshot(rawSnapshot) {
        const vfs = this.kernel.services.get('vfs');
        if (!vfs) throw new Error('BackupManager: VFS service is not mounted');

        const snap = typeof rawSnapshot === 'string' ? JSON.parse(rawSnapshot) : rawSnapshot;
        if (!snap || snap.format !== BACKUP_FORMAT || !Array.isArray(snap.files)) {
            throw new Error('Invalid ParallelOS backup snapshot');
        }

        let restored = 0;
        for (const file of snap.files) {
            if (!file || typeof file.path !== 'string') continue;
            const norm = vfs.normalizePath(file.path);
            if (norm === '/' || norm.startsWith('/Trash')) continue;
            await vfs.writeFile(norm, String(file.content ?? ''), {
                mimeType: file.mimeType || 'text/plain;charset=utf-8'
            });
            restored += 1;
        }

        const accounts = this.kernel.services.get('accounts');
        if (accounts && typeof accounts.load === 'function') {
            await accounts.load();
        }

        this.kernel.eventBus.emit('backup:restored', { restored });
        return { restored };
    }
}

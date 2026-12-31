/**
 * ParallelOS FileSystem - Kernel Service Registration
 */

import { VirtualFileSystem } from './vfs.js';

export const DEFAULT_SYSTEM_DIRS = [
    '/System',
    '/System/Config',
    '/System/Logs',
    '/Users',
    '/Users/Guest/Desktop',
    '/Users/Guest/Documents',
    '/Users/Guest/Downloads',
    '/Applications',
    '/Trash',
    '/Tmp'
];

/**
 * Register the VFS service into a ParallelOS Kernel instance.
 * @param {import('../kernel/kernel.js').Kernel} kernel
 * @param {Object} [options]
 */
export function registerFileSystemService(kernel, options = {}) {
    if (!kernel || !kernel.services) {
        throw new Error('registerFileSystemService: valid Kernel instance is required');
    }

    const vfs = new VirtualFileSystem({
        dbName: options.dbName || 'ParallelOS_VFS_DB',
        opfsDirName: options.opfsDirName || 'parallelos_vfs_blocks',
        eventBus: kernel.eventBus
    });

    kernel.services.register({
        name: 'vfs',
        description: 'ParallelOS Virtual File System (IndexedDB + OPFS)',
        dependencies: ['logger'],
        autoStart: true,
        start: async (ctx) => {
            const logger = ctx.services.get('logger');
            await vfs.mount();

            for (const dir of DEFAULT_SYSTEM_DIRS) {
                await vfs.mkdir(dir, true);
            }

            const readmePath = '/Users/Guest/Documents/README.txt';
            if (!(await vfs.exists(readmePath))) {
                await vfs.writeFile(
                    readmePath,
                    'Welcome to ParallelOS Virtual File System.\nBacked by IndexedDB and OPFS.\n',
                    { mimeType: 'text/plain;charset=utf-8' }
                );
            }

            if (typeof window !== 'undefined') {
                window.ParallelOS = window.ParallelOS || {};
                window.ParallelOS.fs = vfs;
            }

            if (logger) {
                logger.info('VFS', 'Mounted', { opfsSupported: vfs.opfs.supported });
            }
            return vfs;
        },
        stop: async (ctx) => {
            const logger = ctx.services.get('logger');
            await vfs.unmount();
            if (logger) {
                logger.info('VFS', 'Unmounted');
            }
        }
    });

    return vfs;
}

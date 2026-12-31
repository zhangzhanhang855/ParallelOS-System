/**
 * ParallelOS System - Account Service Registration
 */

import { AccountManager } from '../security/accountManager.js';

/**
 * Register the accounts service on a ParallelOS Kernel instance.
 * @param {import('../kernel/kernel.js').Kernel} kernel
 * @returns {AccountManager}
 */
export function registerAccountService(kernel) {
    if (!kernel || !kernel.services) {
        throw new Error('registerAccountService: valid Kernel instance is required');
    }

    const manager = new AccountManager({
        vfs: kernel.services.get('vfs') || null,
        eventBus: kernel.eventBus
    });

    kernel.services.register({
        name: 'accounts',
        description: 'ParallelOS Multi-User Account & Session Service',
        dependencies: ['logger', 'vfs'],
        autoStart: true,
        start: async (ctx) => {
            manager.vfs = ctx.services.get('vfs');
            await manager.load();

            if (typeof window !== 'undefined') {
                window.ParallelOS = window.ParallelOS || {};
                window.ParallelOS.accounts = manager;
            }

            const logger = ctx.services.get('logger');
            if (logger) {
                logger.info('Accounts', 'Service ready', {
                    initialized: manager.isSetupComplete(),
                    users: manager.listUsers().length
                });
            }
            return manager;
        }
    });

    return manager;
}

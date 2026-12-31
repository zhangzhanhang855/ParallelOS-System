/**
 * ParallelOS System - Window Service Registration
 */

import { WindowManager } from '../windows/windowManager.js';

/**
 * Register the window manager service on a ParallelOS Kernel instance.
 * @param {import('../kernel/kernel.js').Kernel} kernel
 * @returns {WindowManager}
 */
export function registerWindowService(kernel) {
    if (!kernel || !kernel.services) {
        throw new Error('registerWindowService: valid Kernel instance is required');
    }

    let manager = null;

    kernel.services.register({
        name: 'windows',
        description: 'ParallelOS Multi-Window Compositor Service',
        dependencies: ['logger', 'desktop'],
        autoStart: true,
        start: async (ctx) => {
            const desktop = ctx.services.get('desktop');
            manager = new WindowManager({ kernel, desktop });
            manager.init();

            if (typeof window !== 'undefined') {
                window.ParallelOS = window.ParallelOS || {};
                window.ParallelOS.windows = manager;
            }

            const logger = ctx.services.get('logger');
            if (logger) {
                logger.info('Windows', 'Service ready');
            }
            return manager;
        },
        stop: async () => {
            if (manager) {
                manager.destroy();
                manager = null;
            }
        }
    });

    return {
        getInstance: () => manager
    };
}

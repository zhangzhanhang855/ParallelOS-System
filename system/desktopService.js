/**
 * ParallelOS System - Desktop Service Registration
 */

import { DesktopShell } from '../desktop/desktopShell.js';

/**
 * Register the desktop service on a ParallelOS Kernel instance.
 * @param {import('../kernel/kernel.js').Kernel} kernel
 * @param {Object} [options]
 * @param {HTMLElement} [options.container]
 * @param {boolean} [options.autoMount=false]
 */
export function registerDesktopService(kernel, options = {}) {
    if (!kernel || !kernel.services) {
        throw new Error('registerDesktopService: valid Kernel instance is required');
    }

    const shell = new DesktopShell({
        kernel,
        container: options.container || document.body
    });

    kernel.services.register({
        name: 'desktop',
        description: 'ParallelOS Desktop, Taskbar & Start Menu Service',
        dependencies: ['logger', 'vfs', 'accounts', 'session'],
        autoStart: true,
        start: async (ctx) => {
            if (options.autoMount) {
                shell.mount();
            }

            if (typeof window !== 'undefined') {
                window.ParallelOS = window.ParallelOS || {};
                window.ParallelOS.desktop = shell;
            }

            const logger = ctx.services.get('logger');
            if (logger) {
                logger.info('Desktop', 'Service ready', { autoMount: Boolean(options.autoMount) });
            }
            return shell;
        },
        stop: async () => {
            shell.unmount();
        }
    });

    return shell;
}

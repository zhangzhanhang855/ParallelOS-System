/**
 * ParallelOS Kernel
 * 系统核心调度器：整合事件总线、服务管理、日志系统与生命周期控制
 */

import { EventBus } from './eventBus.js';
import { ServiceManager } from './serviceManager.js';

export const KernelState = Object.freeze({
    OFF: 'off',
    BOOTING: 'booting',
    READY: 'ready',
    SHUTTING_DOWN: 'shutting_down',
    PANIC: 'panic'
});

export class Kernel {
    constructor(config = {}) {
        this.name = config.name || 'ParallelOS';
        this.version = config.version || '0.2.0';
        this.build = config.build || '2026.12';
        this.config = config;

        this.state = KernelState.OFF;
        this.bootTime = null;
        this.logs = [];
        this.maxLogs = 500;

        this.eventBus = new EventBus({ debug: Boolean(config.debug) });
        this.services = new ServiceManager(this.eventBus);

        this._registerBuiltinServices();
        this._bindGlobalErrorHandlers();
    }

    /**
     * 写入系统内核日志
     * @param {'INFO'|'WARN'|'ERROR'|'DEBUG'} level
     * @param {string} source 模块名
     * @param {string} message 日志内容
     * @param {any} [data]
     */
    log(level, source, message, data = null) {
        const entry = {
            timestamp: new Date().toISOString(),
            level,
            source,
            message,
            data
        };
        this.logs.push(entry);
        if (this.logs.length > this.maxLogs) {
            this.logs.shift();
        }
        this.eventBus.emit('kernel:log', entry);

        const prefix = `[${this.name}][${level}][${source}]`;
        if (level === 'ERROR') {
            console.error(prefix, message, data ?? '');
        } else if (level === 'WARN') {
            console.warn(prefix, message, data ?? '');
        } else {
            console.log(prefix, message, data ?? '');
        }
    }

    /**
     * 注册内核内置基础服务
     * @private
     */
    _registerBuiltinServices() {
        // 1. 系统日志服务
        this.services.register({
            name: 'logger',
            description: 'ParallelOS 系统日志记录与导出服务',
            autoStart: true,
            start: () => {
                return {
                    info: (src, msg, data) => this.log('INFO', src, msg, data),
                    warn: (src, msg, data) => this.log('WARN', src, msg, data),
                    error: (src, msg, data) => this.log('ERROR', src, msg, data),
                    getLogs: () => [...this.logs],
                    clear: () => { this.logs = []; }
                };
            }
        });

        // 2. 系统时钟与运行时间服务
        this.services.register({
            name: 'clock',
            description: '系统时间与 Uptime 统计服务',
            dependencies: ['logger'],
            autoStart: true,
            start: () => {
                return {
                    now: () => Date.now(),
                    getUptimeMs: () => (this.bootTime ? Date.now() - this.bootTime : 0),
                    getFormattedUptime: () => {
                        if (!this.bootTime) return '0s';
                        const totalSec = Math.floor((Date.now() - this.bootTime) / 1000);
                        const h = Math.floor(totalSec / 3600);
                        const m = Math.floor((totalSec % 3600) / 60);
                        const s = totalSec % 60;
                        return `${h}h ${m}m ${s}s`;
                    }
                };
            }
        });
    }

    /**
     * 绑定全局异常捕获（用于后续蓝屏 Panic 页面联动）
     * @private
     */
    _bindGlobalErrorHandlers() {
        if (typeof window === 'undefined') return;

        window.addEventListener('error', (event) => {
            this.log('ERROR', 'GlobalError', event.message || '未捕获的运行时错误', {
                filename: event.filename,
                lineno: event.lineno,
                colno: event.colno
            });
        });

        window.addEventListener('unhandledrejection', (event) => {
            this.log('ERROR', 'PromiseRejection', String(event.reason || '未处理的 Promise 拒绝'));
        });
    }

    /**
     * 启动内核
     * @returns {Promise<void>}
     */
    async boot() {
        if (this.state === KernelState.READY || this.state === KernelState.BOOTING) {
            return;
        }

        this.state = KernelState.BOOTING;
        this.bootTime = Date.now();
        this.eventBus.emit('kernel:booting', { version: this.version, time: this.bootTime });
        this.log('INFO', 'Kernel', `正在启动 ${this.name} v${this.version} (${this.build})...`);

        try {
            await this.services.startAll(this);
            this.state = KernelState.READY;
            this.log('INFO', 'Kernel', '内核服务全部就绪');
            this.eventBus.emit('kernel:ready', { uptime: Date.now() - this.bootTime });
        } catch (err) {
            this.panic('KERNEL_SERVICE_BOOT_FAILED', err.message || String(err));
            throw err;
        }
    }

    /**
     * 优雅关机
     * @returns {Promise<void>}
     */
    async shutdown() {
        if (this.state === KernelState.OFF || this.state === KernelState.SHUTTING_DOWN) {
            return;
        }

        this.state = KernelState.SHUTTING_DOWN;
        this.log('INFO', 'Kernel', '正在停止所有系统服务并关机...');
        this.eventBus.emit('kernel:shutdown');

        await this.services.stopAll(this);
        this.state = KernelState.OFF;
        this.bootTime = null;
        this.eventBus.emit('kernel:off');
    }

    /**
     * 重启系统
     */
    async reboot() {
        await this.shutdown();
        await this.boot();
    }

    /**
     * 触发内核崩溃（蓝屏）状态
     * @param {string} code 错误代码
     * @param {string} reason 错误原因
     */
    panic(code, reason) {
        this.state = KernelState.PANIC;
        this.log('ERROR', 'KernelPanic', `[${code}] ${reason}`);
        this.eventBus.emit('kernel:panic', {
            code,
            reason,
            timestamp: Date.now()
        });
    }

    /**
     * 获取系统快照信息
     */
    getInfo() {
        return {
            name: this.name,
            version: this.version,
            build: this.build,
            state: this.state,
            bootTime: this.bootTime,
            uptimeMs: this.bootTime ? Date.now() - this.bootTime : 0,
            services: this.services.getStatus()
        };
    }
}

/**
 * 创建并挂载全局内核实例的快捷入口
 * @param {Object} [config]
 * @returns {Kernel}
 */
export function initParallelKernel(config = {}) {
    if (window.ParallelOS && window.ParallelOS.kernel instanceof Kernel) {
        return window.ParallelOS.kernel;
    }

    const kernel = new Kernel(config);
    window.ParallelOS = window.ParallelOS || {};
    window.ParallelOS.kernel = kernel;
    window.ParallelOS.events = kernel.eventBus;
    window.ParallelOS.services = kernel.services;

    return kernel;
}

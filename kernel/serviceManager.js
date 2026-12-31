/**
 * ParallelOS Kernel - Service Manager
 * 管理系统后台服务的注册、依赖解析、启停与健康状态监控
 */

export const ServiceStatus = Object.freeze({
    STOPPED: 'stopped',
    STARTING: 'starting',
    RUNNING: 'running',
    STOPPING: 'stopping',
    ERROR: 'error'
});

export class ServiceManager {
    /**
     * @param {import('./eventBus.js').EventBus} eventBus
     */
    constructor(eventBus) {
        this.eventBus = eventBus;
        /** @type {Map<string, Object>} */
        this._services = new Map();
    }

    /**
     * 注册系统服务
     * @param {Object} definition
     * @param {string} definition.name 服务唯一名称
     * @param {string} [definition.description=''] 服务描述
     * @param {string[]} [definition.dependencies=[]] 依赖的其他服务名称
     * @param {boolean} [definition.autoStart=true] 是否随内核自动启动
     * @param {Function} definition.start 启动函数 (context) => Promise|void
     * @param {Function} [definition.stop] 停止函数 (context) => Promise|void
     * @param {any} [definition.instance=null] 暴露给其他模块的服务实例或 API
     */
    register(definition) {
        if (!definition || typeof definition.name !== 'string' || !definition.name.trim()) {
            throw new TypeError('ServiceManager.register: 服务 name 必须为非空字符串');
        }
        if (this._services.has(definition.name)) {
            throw new Error(`ServiceManager.register: 服务 "${definition.name}" 已注册`);
        }
        if (typeof definition.start !== 'function') {
            throw new TypeError(`ServiceManager.register: 服务 "${definition.name}" 缺少 start() 函数`);
        }

        const record = {
            name: definition.name,
            description: definition.description || '',
            dependencies: Array.isArray(definition.dependencies) ? [...definition.dependencies] : [],
            autoStart: definition.autoStart !== false,
            startFn: definition.start,
            stopFn: typeof definition.stop === 'function' ? definition.stop : null,
            instance: definition.instance || null,
            status: ServiceStatus.STOPPED,
            startedAt: null,
            lastError: null
        };

        this._services.set(record.name, record);
        this.eventBus.emit('service:registered', { name: record.name, description: record.description });
    }

    /**
     * 启动指定服务（会自动递归启动其依赖服务）
     * @param {string} name 服务名称
     * @param {Object} [context={}] 传递给服务的内核上下文
     * @returns {Promise<boolean>}
     */
    async start(name, context = {}) {
        const record = this._services.get(name);
        if (!record) {
            throw new Error(`ServiceManager.start: 未找到服务 "${name}"`);
        }

        if (record.status === ServiceStatus.RUNNING) {
            return true;
        }
        if (record.status === ServiceStatus.STARTING) {
            return false;
        }

        // 先启动依赖项
        for (const depName of record.dependencies) {
            if (!this._services.has(depName)) {
                record.status = ServiceStatus.ERROR;
                record.lastError = new Error(`缺少依赖服务: ${depName}`);
                this.eventBus.emit('service:error', { name, error: record.lastError.message });
                throw record.lastError;
            }
            await this.start(depName, context);
        }

        record.status = ServiceStatus.STARTING;
        this.eventBus.emit('service:starting', { name });

        try {
            const result = await record.startFn(context);
            if (result !== undefined && result !== null) {
                record.instance = result;
            }
            record.status = ServiceStatus.RUNNING;
            record.startedAt = Date.now();
            record.lastError = null;
            this.eventBus.emit('service:started', { name, startedAt: record.startedAt });
            return true;
        } catch (err) {
            record.status = ServiceStatus.ERROR;
            record.lastError = err;
            this.eventBus.emit('service:error', { name, error: err.message || String(err) });
            throw err;
        }
    }

    /**
     * 停止指定服务
     * @param {string} name 服务名称
     * @param {Object} [context={}]
     * @returns {Promise<boolean>}
     */
    async stop(name, context = {}) {
        const record = this._services.get(name);
        if (!record) {
            throw new Error(`ServiceManager.stop: 未找到服务 "${name}"`);
        }
        if (record.status !== ServiceStatus.RUNNING) {
            return true;
        }

        record.status = ServiceStatus.STOPPING;
        this.eventBus.emit('service:stopping', { name });

        try {
            if (record.stopFn) {
                await record.stopFn(context);
            }
            record.status = ServiceStatus.STOPPED;
            record.startedAt = null;
            this.eventBus.emit('service:stopped', { name });
            return true;
        } catch (err) {
            record.status = ServiceStatus.ERROR;
            record.lastError = err;
            this.eventBus.emit('service:error', { name, error: err.message || String(err) });
            throw err;
        }
    }

    /**
     * 重启服务
     * @param {string} name
     * @param {Object} [context={}]
     */
    async restart(name, context = {}) {
        await this.stop(name, context);
        return this.start(name, context);
    }

    /**
     * 启动所有标记为 autoStart 的服务
     * @param {Object} [context={}]
     */
    async startAll(context = {}) {
        for (const [name, record] of this._services.entries()) {
            if (record.autoStart && record.status === ServiceStatus.STOPPED) {
                await this.start(name, context);
            }
        }
    }

    /**
     * 停止所有运行中的服务（逆序停止，保护依赖关系）
     * @param {Object} [context={}]
     */
    async stopAll(context = {}) {
        const names = Array.from(this._services.keys()).reverse();
        for (const name of names) {
            const record = this._services.get(name);
            if (record.status === ServiceStatus.RUNNING) {
                await this.stop(name, context);
            }
        }
    }

    /**
     * 获取服务暴露的 API 实例
     * @param {string} name
     * @returns {any|null}
     */
    get(name) {
        const record = this._services.get(name);
        return record ? record.instance : null;
    }

    /**
     * 获取单个或多个服务的状态摘要
     * @param {string} [name]
     */
    getStatus(name) {
        if (name) {
            const record = this._services.get(name);
            if (!record) return null;
            return {
                name: record.name,
                description: record.description,
                status: record.status,
                dependencies: record.dependencies,
                startedAt: record.startedAt,
                lastError: record.lastError ? record.lastError.message : null
            };
        }

        return Array.from(this._services.values()).map(record => ({
            name: record.name,
            description: record.description,
            status: record.status,
            dependencies: record.dependencies,
            startedAt: record.startedAt,
            lastError: record.lastError ? record.lastError.message : null
        }));
    }
}

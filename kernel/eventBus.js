/**
 * ParallelOS Kernel - Event Bus
 * 负责系统内部模块、服务及应用间的发布/订阅通信
 */

export class EventBus {
    constructor(options = {}) {
        /** @type {Map<string, Array<{ handler: Function, priority: number, once: boolean, id: string }>>} */
        this._listeners = new Map();
        /** @type {Array<{ event: string, payload: any, timestamp: number }>} */
        this._history = [];
        this._maxHistory = options.maxHistory || 200;
        this._idCounter = 0;
        this._debug = Boolean(options.debug);
    }

    /**
     * 订阅事件
     * @param {string} event 事件名称（支持 '*' 通配符接收所有事件）
     * @param {Function} handler 回调函数
     * @param {Object} [options]
     * @param {number} [options.priority=0] 优先级，数值越大越先执行
     * @param {boolean} [options.once=false] 是否只触发一次
     * @returns {Function} 取消订阅的函数
     */
    on(event, handler, options = {}) {
        if (typeof event !== 'string' || !event.trim()) {
            throw new TypeError('EventBus.on: event 必须为非空字符串');
        }
        if (typeof handler !== 'function') {
            throw new TypeError('EventBus.on: handler 必须为函数');
        }

        const listener = {
            handler,
            priority: typeof options.priority === 'number' ? options.priority : 0,
            once: Boolean(options.once),
            id: `evt_${++this._idCounter}`
        };

        if (!this._listeners.has(event)) {
            this._listeners.set(event, []);
        }

        const list = this._listeners.get(event);
        list.push(listener);
        // 按优先级降序排列
        list.sort((a, b) => b.priority - a.priority);

        return () => this.off(event, listener.id);
    }

    /**
     * 订阅单次事件
     * @param {string} event 事件名称
     * @param {Function} handler 回调函数
     * @param {number} [priority=0] 优先级
     * @returns {Function} 取消订阅的函数
     */
    once(event, handler, priority = 0) {
        return this.on(event, handler, { priority, once: true });
    }

    /**
     * 取消订阅
     * @param {string} event 事件名称
     * @param {Function|string} handlerOrId 回调函数引用或监听器 ID
     * @returns {boolean} 是否成功移除
     */
    off(event, handlerOrId) {
        if (!this._listeners.has(event)) return false;

        const list = this._listeners.get(event);
        const initialLen = list.length;

        const filtered = list.filter(item => {
            if (typeof handlerOrId === 'string') {
                return item.id !== handlerOrId;
            }
            return item.handler !== handlerOrId;
        });

        if (filtered.length === 0) {
            this._listeners.delete(event);
        } else {
            this._listeners.set(event, filtered);
        }

        return filtered.length !== initialLen;
    }

    /**
     * 同步触发事件
     * @param {string} event 事件名称
     * @param {any} [payload] 事件数据
     */
    emit(event, payload = null) {
        const record = {
            event,
            payload,
            timestamp: Date.now()
        };

        this._history.push(record);
        if (this._history.length > this._maxHistory) {
            this._history.shift();
        }

        if (this._debug) {
            console.log(`[EventBus] ${event}`, payload);
        }

        // 执行精确匹配的监听器
        this._dispatch(event, payload, event);

        // 执行通配符 '*' 监听器
        if (event !== '*') {
            this._dispatch('*', payload, event);
        }
    }

    /**
     * 异步触发事件（等待所有 Promise 监听器完成）
     * @param {string} event 事件名称
     * @param {any} [payload] 事件数据
     * @returns {Promise<void>}
     */
    async emitAsync(event, payload = null) {
        const record = {
            event,
            payload,
            timestamp: Date.now()
        };

        this._history.push(record);
        if (this._history.length > this._maxHistory) {
            this._history.shift();
        }

        const targets = [];
        if (this._listeners.has(event)) {
            targets.push(...this._listeners.get(event));
        }
        if (event !== '*' && this._listeners.has('*')) {
            targets.push(...this._listeners.get('*'));
        }

        for (const item of targets) {
            if (item.once) {
                this.off(event, item.id);
                this.off('*', item.id);
            }
            try {
                await item.handler(payload, event);
            } catch (err) {
                console.error(`[EventBus] 异步监听器执行异常 (${event}):`, err);
            }
        }
    }

    /**
     * 内部派发方法
     * @private
     */
    _dispatch(bucket, payload, originalEvent) {
        if (!this._listeners.has(bucket)) return;

        // 拷贝数组防止遍历时移除元素导致索引错乱
        const list = [...this._listeners.get(bucket)];
        for (const item of list) {
            if (item.once) {
                this.off(bucket, item.id);
            }
            try {
                item.handler(payload, originalEvent);
            } catch (err) {
                console.error(`[EventBus] 监听器执行异常 (${originalEvent}):`, err);
            }
        }
    }

    /**
     * 获取事件历史记录
     * @param {string} [filterEvent] 可选的事件名过滤
     * @returns {Array<{ event: string, payload: any, timestamp: number }>}
     */
    getHistory(filterEvent) {
        if (!filterEvent) return [...this._history];
        return this._history.filter(item => item.event === filterEvent);
    }

    /**
     * 清空指定事件或全部监听器
     * @param {string} [event]
     */
    clear(event) {
        if (event) {
            this._listeners.delete(event);
        } else {
            this._listeners.clear();
        }
    }
}

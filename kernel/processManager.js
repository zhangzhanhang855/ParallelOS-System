/**
 * ParallelOS Kernel - Process Manager
 * Tracks OS processes, cooperative lifecycle states, optional Web Workers, and telemetry.
 */

export const ProcessState = Object.freeze({
    RUNNING: 'running',
    SUSPENDED: 'suspended',
    TERMINATED: 'terminated'
});

export class ProcessManager {
    /**
     * @param {Object} options
     * @param {import('./kernel.js').Kernel} options.kernel
     */
    constructor(options) {
        this.kernel = options.kernel;
        this._nextPid = 100;
        /** @type {Map<number, Object>} */
        this._procs = new Map();
    }

    /**
     * Spawn a managed process.
     * @param {Object} spec
     * @param {string} spec.name
     * @param {string} [spec.appId='system']
     * @param {string} [spec.owner='system']
     * @param {string} [spec.workerUrl] Optional module/script URL for Web Worker execution
     * @param {Function} [spec.onTerminate] Cleanup callback
     * @param {Function} [spec.onSuspend]
     * @param {Function} [spec.onResume]
     */
    spawn(spec = {}) {
        const pid = this._nextPid++;
        let worker = null;

        if (spec.workerUrl && typeof Worker !== 'undefined') {
            try {
                worker = new Worker(spec.workerUrl, { type: 'module' });
            } catch (_err) {
                worker = null;
            }
        }

        const record = {
            pid,
            name: spec.name || `proc-${pid}`,
            appId: spec.appId || 'system',
            owner: spec.owner || 'system',
            state: ProcessState.RUNNING,
            startedAt: Date.now(),
            endedAt: null,
            cpuEstimate: Number((Math.random() * 4.5 + 0.4).toFixed(1)),
            memoryKb: Math.round(spec.memoryKb || 512 + Math.random() * 2048),
            worker,
            onTerminate: typeof spec.onTerminate === 'function' ? spec.onTerminate : null,
            onSuspend: typeof spec.onSuspend === 'function' ? spec.onSuspend : null,
            onResume: typeof spec.onResume === 'function' ? spec.onResume : null
        };

        this._procs.set(pid, record);
        this.kernel.eventBus.emit('process:spawned', this._serialize(record));
        return this._serialize(record);
    }

    suspend(pid) {
        const proc = this._procs.get(Number(pid));
        if (!proc || proc.state !== ProcessState.RUNNING) return false;
        proc.state = ProcessState.SUSPENDED;
        if (proc.onSuspend) {
            try { proc.onSuspend(proc); } catch (_err) { /* ignore */ }
        }
        this.kernel.eventBus.emit('process:suspended', { pid: proc.pid });
        return true;
    }

    resume(pid) {
        const proc = this._procs.get(Number(pid));
        if (!proc || proc.state !== ProcessState.SUSPENDED) return false;
        proc.state = ProcessState.RUNNING;
        if (proc.onResume) {
            try { proc.onResume(proc); } catch (_err) { /* ignore */ }
        }
        this.kernel.eventBus.emit('process:resumed', { pid: proc.pid });
        return true;
    }

    kill(pid, reason = 'terminated') {
        const proc = this._procs.get(Number(pid));
        if (!proc || proc.state === ProcessState.TERMINATED) return false;

        proc.state = ProcessState.TERMINATED;
        proc.endedAt = Date.now();

        if (proc.worker) {
            try { proc.worker.terminate(); } catch (_err) { /* ignore */ }
            proc.worker = null;
        }
        if (proc.onTerminate) {
            try { proc.onTerminate(proc); } catch (_err) { /* ignore */ }
        }

        this.kernel.eventBus.emit('process:terminated', {
            pid: proc.pid,
            name: proc.name,
            reason
        });
        return true;
    }

    list(includeTerminated = false) {
        return Array.from(this._procs.values())
            .filter(p => includeTerminated || p.state !== ProcessState.TERMINATED)
            .map(p => this._serialize(p));
    }

    getStats() {
        const active = this.list(false);
        const totalMemoryKb = active.reduce((sum, p) => sum + (p.memoryKb || 0), 0);
        const totalCpu = active.reduce((sum, p) => sum + (p.cpuEstimate || 0), 0);
        return {
            count: active.length,
            totalMemoryKb,
            totalCpu: Number(totalCpu.toFixed(1))
        };
    }

    /** @private */
    _serialize(p) {
        return {
            pid: p.pid,
            name: p.name,
            appId: p.appId,
            owner: p.owner,
            state: p.state,
            startedAt: p.startedAt,
            endedAt: p.endedAt,
            cpuEstimate: p.cpuEstimate,
            memoryKb: p.memoryKb,
            hasWorker: Boolean(p.worker)
        };
    }
}

/**
 * Register ProcessManager as a Kernel service.
 * @param {import('./kernel.js').Kernel} kernel
 */
export function registerProcessService(kernel) {
    let manager = null;

    kernel.services.register({
        name: 'processes',
        description: 'ParallelOS Process Table & Scheduler Service',
        dependencies: ['logger'],
        autoStart: true,
        start: async (ctx) => {
            manager = new ProcessManager({ kernel });
            if (typeof window !== 'undefined') {
                window.ParallelOS = window.ParallelOS || {};
                window.ParallelOS.processes = manager;
            }
            manager.spawn({ name: 'init/kernel', appId: 'kernel', owner: 'root', memoryKb: 1024 });
            const logger = ctx.services.get('logger');
            if (logger) logger.info('Processes', 'Service ready');
            return manager;
        },
        stop: async () => {
            if (!manager) return;
            for (const p of manager.list(false)) {
                manager.kill(p.pid, 'shutdown');
            }
        }
    });

    return { getInstance: () => manager };
}

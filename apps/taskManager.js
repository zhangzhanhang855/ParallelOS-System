/**
 * ParallelOS Apps - Task Manager
 * Inspect and control running processes, system services, and kernel logs.
 */

export class TaskManagerApp {
    /**
     * @param {import('../kernel/kernel.js').Kernel} kernel
     */
    constructor(kernel) {
        this.kernel = kernel;
        this._root = null;
        this._tab = 'processes';
        this._timer = null;
        this._unsubs = [];
    }

    openWindow() {
        const winMgr = this.kernel.services.get('windows');
        const view = this.render();
        if (winMgr) {
            return winMgr.createWindow({
                title: 'Task Manager',
                icon: '📊',
                width: 720,
                height: 460,
                content: view,
                onClose: () => this.destroy()
            });
        }
        return view;
    }

    render() {
        this._injectStyles();
        const root = document.createElement('div');
        root.className = 'pos-tm-root';
        root.innerHTML = `
            <div class="pos-tm-header">
                <div class="pos-tm-tabs">
                    <button type="button" class="pos-tm-tab active" data-tab="processes">Processes</button>
                    <button type="button" class="pos-tm-tab" data-tab="services">Services</button>
                    <button type="button" class="pos-tm-tab" data-tab="logs">Logs</button>
                </div>
                <div class="pos-tm-summary" id="pos-tm-summary"></div>
            </div>
            <div class="pos-tm-body" id="pos-tm-body"></div>
        `;
        this._root = root;

        root.querySelectorAll('.pos-tm-tab').forEach(btn => {
            btn.addEventListener('click', () => {
                this._tab = btn.getAttribute('data-tab');
                root.querySelectorAll('.pos-tm-tab').forEach(t => t.classList.toggle('active', t === btn));
                this.refresh();
            });
        });

        const bus = this.kernel.eventBus;
        this._unsubs.push(
            bus.on('process:spawned', () => this.refresh()),
            bus.on('process:terminated', () => this.refresh()),
            bus.on('process:suspended', () => this.refresh()),
            bus.on('process:resumed', () => this.refresh()),
            bus.on('service:started', () => this.refresh()),
            bus.on('service:stopped', () => this.refresh())
        );

        this.refresh();
        this._timer = setInterval(() => this.refresh(), 2000);
        return root;
    }

    destroy() {
        if (this._timer) {
            clearInterval(this._timer);
            this._timer = null;
        }
        while (this._unsubs.length) {
            const off = this._unsubs.pop();
            if (typeof off === 'function') off();
        }
        this._root = null;
    }

    refresh() {
        if (!this._root) return;
        const procMgr = this.kernel.services.get('processes');
        const summaryEl = this._root.querySelector('#pos-tm-summary');
        const bodyEl = this._root.querySelector('#pos-tm-body');

        if (procMgr && summaryEl) {
            const s = procMgr.getStats();
            summaryEl.textContent = `Procs: ${s.count} · Est. CPU: ${s.totalCpu}% · Mem: ${(s.totalMemoryKb / 1024).toFixed(1)} MB`;
        }

        if (this._tab === 'processes') {
            const list = procMgr ? procMgr.list(false) : [];
            bodyEl.innerHTML = `
                <table class="pos-tm-table">
                    <thead><tr><th>PID</th><th>Name</th><th>State</th><th>Mem</th><th>Actions</th></tr></thead>
                    <tbody>
                        ${list.map(p => `
                            <tr>
                                <td>${p.pid}</td>
                                <td>${this._escape(p.name)}</td>
                                <td>${p.state}</td>
                                <td>${p.memoryKb} KB</td>
                                <td>
                                    ${p.state === 'running'
                                        ? `<button type="button" class="pos-tm-btn" data-suspend="${p.pid}">Suspend</button>`
                                        : `<button type="button" class="pos-tm-btn" data-resume="${p.pid}">Resume</button>`}
                                    <button type="button" class="pos-tm-btn danger" data-kill="${p.pid}">Kill</button>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            `;
            bodyEl.querySelectorAll('[data-suspend]').forEach(b => b.addEventListener('click', () => {
                procMgr?.suspend(b.getAttribute('data-suspend'));
                this.refresh();
            }));
            bodyEl.querySelectorAll('[data-resume]').forEach(b => b.addEventListener('click', () => {
                procMgr?.resume(b.getAttribute('data-resume'));
                this.refresh();
            }));
            bodyEl.querySelectorAll('[data-kill]').forEach(b => b.addEventListener('click', () => {
                procMgr?.kill(b.getAttribute('data-kill'), 'task-manager');
                this.refresh();
            }));
            return;
        }

        if (this._tab === 'services') {
            const rows = this.kernel.services.getStatus();
            bodyEl.innerHTML = `
                <table class="pos-tm-table">
                    <thead><tr><th>Service</th><th>Status</th><th>Description</th><th>Action</th></tr></thead>
                    <tbody>
                        ${rows.map(r => `
                            <tr>
                                <td>${this._escape(r.name)}</td>
                                <td>${r.status}</td>
                                <td>${this._escape(r.description)}</td>
                                <td><button type="button" class="pos-tm-btn" data-restart="${this._escape(r.name)}">Restart</button></td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            `;
            bodyEl.querySelectorAll('[data-restart]').forEach(b => b.addEventListener('click', async () => {
                await this.kernel.services.restart(b.getAttribute('data-restart'), this.kernel);
                this.refresh();
            }));
            return;
        }

        const logger = this.kernel.services.get('logger');
        const logs = logger ? logger.getLogs().slice(-80).reverse() : [];
        bodyEl.innerHTML = `<pre class="pos-tm-logs">${this._escape(
            logs.map(l => `[${l.timestamp}] [${l.level}] [${l.source}] ${l.message}`).join('\n')
        )}</pre>`;
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-task-manager-style';
        if (document.getElementById(id)) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-tm-root { display: flex; flex-direction: column; height: 100%; gap: 10px; }
            .pos-tm-header { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
            .pos-tm-tabs { display: flex; gap: 6px; }
            .pos-tm-tab { padding: 6px 12px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.06); color: #e2e8f0; font-size: 12px; cursor: pointer; }
            .pos-tm-tab.active { background: rgba(56,189,248,0.22); border-color: #38bdf8; }
            .pos-tm-summary { font-size: 12px; color: #94a3b8; }
            .pos-tm-body { flex: 1; overflow: auto; border-radius: 10px; border: 1px solid rgba(255,255,255,0.08); background: rgba(9,13,21,0.45); }
            .pos-tm-table { width: 100%; border-collapse: collapse; font-size: 12px; }
            .pos-tm-table th, .pos-tm-table td { padding: 8px 10px; border-bottom: 1px solid rgba(255,255,255,0.06); text-align: left; }
            .pos-tm-btn { padding: 3px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.16); background: rgba(255,255,255,0.08); color: #f8fafc; font-size: 11px; cursor: pointer; margin-right: 4px; }
            .pos-tm-btn.danger { color: #fecaca; border-color: rgba(248,113,113,0.45); }
            .pos-tm-logs { margin: 0; padding: 10px; font-size: 11.5px; line-height: 1.45; white-space: pre-wrap; color: #cbd5e1; }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escape(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
}

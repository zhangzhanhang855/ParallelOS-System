/**
 * ParallelOS Security - App Runtime & Permission Sandbox
 * Enforces manifest permissions and mediates iframe app RPC over postMessage.
 */

export const SUPPORTED_PERMISSIONS = Object.freeze([
    'fs.read',
    'fs.write',
    'storage.local',
    'notify',
    'network.fetch',
    'system.info'
]);

export class SandboxRuntime {
    /**
     * @param {Object} options
     * @param {import('../kernel/kernel.js').Kernel} options.kernel
     */
    constructor(options) {
        this.kernel = options.kernel;
        /** @type {Map<string, Object>} */
        this._instances = new Map();
        this._msgHandler = (event) => this._onMessage(event);
        this._bound = false;
    }

    init() {
        if (this._bound || typeof window === 'undefined') return;
        window.addEventListener('message', this._msgHandler);
        this._bound = true;
    }

    destroy() {
        if (this._bound && typeof window !== 'undefined') {
            window.removeEventListener('message', this._msgHandler);
            this._bound = false;
        }
        for (const id of Array.from(this._instances.keys())) {
            this.terminate(id, 'runtime-destroy');
        }
    }

    /**
     * Check whether the active user/app grants a permission.
     * @param {string[]} grantedPermissions
     * @param {string} permission
     */
    checkPermission(grantedPermissions = [], permission) {
        if (!SUPPORTED_PERMISSIONS.includes(permission)) return false;
        if (!Array.isArray(grantedPermissions) || !grantedPermissions.includes(permission)) {
            return false;
        }
        const accounts = this.kernel.services.get('accounts');
        if (accounts && accounts.getActiveUser()) {
            if (permission === 'fs.read' && !accounts.hasPermission('fs.read')) return false;
            if (permission === 'fs.write' && !accounts.hasPermission('fs.write')) return false;
        }
        return true;
    }

    /**
     * Launch a sandboxed app inside a target DOM container.
     * @param {Object} manifest
     * @param {string} manifest.id
     * @param {string} manifest.name
     * @param {string[]} [manifest.permissions=[]]
     * @param {string} htmlDocument
     * @param {HTMLElement} container
     */
    launch(manifest, htmlDocument, container) {
        this.init();
        if (!manifest || !manifest.id) {
            throw new Error('SandboxRuntime.launch: manifest.id is required');
        }
        if (!container) {
            throw new Error('SandboxRuntime.launch: container element is required');
        }

        const instanceId = `sbx_${manifest.id}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const permissions = Array.isArray(manifest.permissions) ? [...manifest.permissions] : [];

        const iframe = document.createElement('iframe');
        iframe.className = 'pos-sandbox-frame';
        iframe.setAttribute('sandbox', 'allow-scripts');
        iframe.style.width = '100%';
        iframe.style.height = '100%';
        iframe.style.border = '0';
        iframe.style.display = 'block';
        iframe.srcdoc = this._wrapAppHtml(instanceId, manifest, permissions, htmlDocument);

        const procMgr = this.kernel.services.get('processes');
        const proc = procMgr
            ? procMgr.spawn({
                  name: `sandbox/${manifest.id}`,
                  appId: manifest.id,
                  owner: this.kernel.services.get('accounts')?.getActiveUser()?.username || 'guest',
                  memoryKb: 2048,
                  onTerminate: () => this._cleanupIframe(instanceId)
              })
            : null;

        const record = {
            instanceId,
            manifest: { ...manifest, permissions },
            iframe,
            pid: proc ? proc.pid : null,
            storage: new Map(),
            startedAt: Date.now()
        };

        this._instances.set(instanceId, record);
        container.innerHTML = '';
        container.appendChild(iframe);

        this.kernel.eventBus.emit('sandbox:launched', {
            instanceId,
            appId: manifest.id,
            pid: record.pid,
            permissions
        });

        return record;
    }

    terminate(instanceId, reason = 'terminated') {
        const record = this._instances.get(instanceId);
        if (!record) return false;

        this._cleanupIframe(instanceId);
        this._instances.delete(instanceId);

        const procMgr = this.kernel.services.get('processes');
        if (procMgr && record.pid != null) {
            procMgr.kill(record.pid, reason);
        }

        this.kernel.eventBus.emit('sandbox:terminated', { instanceId, reason });
        return true;
    }

    listInstances() {
        return Array.from(this._instances.values()).map(r => ({
            instanceId: r.instanceId,
            appId: r.manifest.id,
            name: r.manifest.name,
            pid: r.pid,
            permissions: [...r.manifest.permissions],
            startedAt: r.startedAt
        }));
    }

    /** @private */
    _cleanupIframe(instanceId) {
        const record = this._instances.get(instanceId);
        if (record && record.iframe && record.iframe.parentNode) {
            record.iframe.parentNode.removeChild(record.iframe);
        }
    }

    /** @private */
    _wrapAppHtml(instanceId, manifest, permissions, userHtml) {
        const bridge = `
<script>
(function() {
  const INSTANCE_ID = ${JSON.stringify(instanceId)};
  const GRANTED = ${JSON.stringify(permissions)};
  let seq = 0;
  const pending = new Map();

  window.addEventListener('message', (ev) => {
    const d = ev.data;
    if (!d || d.channel !== 'parallelos:rpc:res' || d.instanceId !== INSTANCE_ID) return;
    const entry = pending.get(d.reqId);
    if (!entry) return;
    pending.delete(d.reqId);
    if (d.error) entry.reject(new Error(d.error));
    else entry.resolve(d.result);
  });

  function call(method, payload) {
    return new Promise((resolve, reject) => {
      const reqId = ++seq;
      pending.set(reqId, { resolve, reject });
      window.parent.postMessage({
        channel: 'parallelos:rpc:req',
        instanceId: INSTANCE_ID,
        reqId,
        method,
        payload
      }, '*');
    });
  }

  window.ParallelOSApp = Object.freeze({
    id: ${JSON.stringify(manifest.id)},
    version: ${JSON.stringify(manifest.version || '1.0.0')},
    permissions: Object.freeze([...GRANTED]),
    fs: {
      readText: (path) => call('fs.readText', { path }),
      writeText: (path, content) => call('fs.writeText', { path, content })
    },
    storage: {
      get: (key) => call('storage.get', { key }),
      set: (key, value) => call('storage.set', { key, value })
    },
    notify: (title, body) => call('notify', { title, body }),
    systemInfo: () => call('system.info', {})
  });
})();
</script>`;
        return `${bridge}\n${userHtml || ''}`;
    }

    /** @private */
    async _onMessage(event) {
        const data = event.data;
        if (!data || data.channel !== 'parallelos:rpc:req') return;

        const record = this._instances.get(data.instanceId);
        if (!record || !record.iframe.contentWindow || event.source !== record.iframe.contentWindow) {
            return;
        }

        const reply = (payload) => {
            try {
                record.iframe.contentWindow.postMessage({
                    channel: 'parallelos:rpc:res',
                    instanceId: record.instanceId,
                    reqId: data.reqId,
                    ...payload
                }, '*');
            } catch (_err) {
                // Ignore if iframe was torn down
            }
        };

        try {
            const result = await this._dispatchRpc(record, data.method, data.payload || {});
            reply({ result });
        } catch (err) {
            reply({ error: err.message || String(err) });
        }
    }

    /** @private */
    async _dispatchRpc(record, method, payload) {
        const perms = record.manifest.permissions;
        const vfs = this.kernel.services.get('vfs');

        if (method === 'fs.readText') {
            if (!this.checkPermission(perms, 'fs.read')) throw new Error('EACCES: fs.read denied');
            if (!vfs) throw new Error('VFS unavailable');
            return vfs.readText(payload.path);
        }
        if (method === 'fs.writeText') {
            if (!this.checkPermission(perms, 'fs.write')) throw new Error('EACCES: fs.write denied');
            if (!vfs) throw new Error('VFS unavailable');
            const node = await vfs.writeFile(payload.path, String(payload.content ?? ''));
            return { path: node.path, size: node.size };
        }
        if (method === 'storage.get') {
            if (!this.checkPermission(perms, 'storage.local')) throw new Error('EACCES: storage.local denied');
            return record.storage.has(payload.key) ? record.storage.get(payload.key) : null;
        }
        if (method === 'storage.set') {
            if (!this.checkPermission(perms, 'storage.local')) throw new Error('EACCES: storage.local denied');
            record.storage.set(payload.key, payload.value);
            return true;
        }
        if (method === 'notify') {
            if (!this.checkPermission(perms, 'notify')) throw new Error('EACCES: notify denied');
            this.kernel.eventBus.emit('notification:push', {
                source: record.manifest.name || record.manifest.id,
                title: String(payload.title || 'App Notification'),
                body: String(payload.body || '')
            });
            return true;
        }
        if (method === 'system.info') {
            if (!this.checkPermission(perms, 'system.info')) throw new Error('EACCES: system.info denied');
            const info = this.kernel.getInfo();
            return { name: info.name, version: info.version, state: info.state };
        }

        throw new Error(`Unsupported RPC method: ${method}`);
    }
}

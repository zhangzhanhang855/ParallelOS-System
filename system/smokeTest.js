/**
 * ParallelOS - Integration Smoke Test Runner
 */

import { packNpkgBundle, unpackNpkgBundle } from '../packages/npkgSpec.js';
import { BackupManager } from './backupManager.js';

export async function runSmokeTests(kernel) {
    const results = [];
    const assert = (name, cond, detail = '') => {
        results.push({ name, passed: Boolean(cond), detail });
        if (!cond) throw new Error(`Smoke test failed [${name}]: ${detail}`);
    };

    assert('kernel-ready', kernel && kernel.state === 'ready', kernel?.state);

    const vfs = kernel.services.get('vfs');
    assert('vfs-mounted', Boolean(vfs));

    const testPath = '/Tmp/parallelos_smoke.txt';
    await vfs.writeFile(testPath, 'smoke-ok');
    const read = await vfs.readText(testPath);
    assert('vfs-write-read', read === 'smoke-ok', read);
    await vfs.remove(testPath);

    const packed = await packNpkgBundle(
        { id: 'com.parallelos.smoke', name: 'Smoke', version: '1.0.0', permissions: ['notify'] },
        { 'index.html': '<div>ok</div>' }
    );
    const unpacked = await unpackNpkgBundle(packed);
    assert('npkg-roundtrip', unpacked.manifest.id === 'com.parallelos.smoke');

    const procs = kernel.services.get('processes');
    if (procs) {
        const p = procs.spawn({ name: 'smoke-worker', appId: 'smoke' });
        assert('proc-spawn', p.pid >= 100);
        assert('proc-kill', procs.kill(p.pid, 'smoke-done'));
    }

    const backup = new BackupManager(kernel);
    const snap = await backup.exportSnapshot({ roots: ['/System/Config'] });
    assert('backup-snapshot', snap.format === 'parallelos.backup' && Array.isArray(snap.files));

    return results;
}

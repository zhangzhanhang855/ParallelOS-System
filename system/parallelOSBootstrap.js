/**
 * ParallelOS - Full System Integration Bootstrapper
 * Wires all subsystems (Steps 02-25) and registers built-in applications.
 */

import { initParallelKernel } from '../kernel/kernel.js';
import { registerProcessService } from '../kernel/processManager.js';
import { registerFileSystemService } from '../filesystem/fsService.js';
import { RecycleBinManager } from '../filesystem/recycleBin.js';
import { FileAssociationManager } from '../system/fileAssociations.js';
import { registerAccountService } from '../system/accountService.js';
import { registerSessionService } from '../system/sessionService.js';
import { registerNetworkService } from '../system/networkService.js';
import { registerDesktopService } from '../system/desktopService.js';
import { registerWindowService } from '../system/windowService.js';
import { SetupWizard } from '../boot/setupWizard.js';
import { AuthScreen } from '../desktop/authScreen.js';
import { DesktopIcons } from '../desktop/desktopIcons.js';
import { NotificationCenter } from '../desktop/notificationCenter.js';
import { ControlCenter } from '../desktop/controlCenter.js';
import { VirtualDesktopManager } from '../desktop/virtualDesktops.js';
import { GlobalSearch } from '../desktop/globalSearch.js';
import { ShortcutManager } from '../system/shortcutManager.js';
import { SandboxRuntime } from '../security/sandboxRuntime.js';
import { PackageManager } from '../packages/packageManager.js';
import { BackupManager } from '../system/backupManager.js';
import { UpdateManager } from '../system/updateManager.js';
import { PWAManager } from '../system/pwaManager.js';

import { FileExplorerApp } from '../apps/fileExplorer.js';
import { TaskManagerApp } from '../apps/taskManager.js';
import { SystemSettingsApp } from '../apps/systemSettings.js';
import { AppStoreApp } from '../apps/appStore.js';
import { TerminalApp } from '../apps/terminal.js';
import { NotepadApp } from '../apps/notepad.js';
import { CalculatorApp } from '../apps/calculator.js';
import { ImageViewerApp } from '../apps/imageViewer.js';
import { MediaPlayerApp } from '../apps/mediaPlayer.js';
import { BrowserApp } from '../apps/browser.js';

export async function bootstrapParallelOS(options = {}) {
    const container = options.container || document.body;
    const kernel = initParallelKernel({
        name: 'ParallelOS',
        version: options.version || '1.0.0',
        build: options.build || '2026.12',
        debug: Boolean(options.debug)
    });

    registerProcessService(kernel);
    registerFileSystemService(kernel);
    registerAccountService(kernel);
    registerSessionService(kernel);
    registerNetworkService(kernel);
    const desktop = registerDesktopService(kernel, { container, autoMount: true });
    registerWindowService(kernel);

    await kernel.boot();

    const vfs = kernel.services.get('vfs');
    const accounts = kernel.services.get('accounts');
    const session = kernel.services.get('session');

    const trash = new RecycleBinManager({ vfs, eventBus: kernel.eventBus });
    await trash.init();

    const associations = new FileAssociationManager({ vfs, eventBus: kernel.eventBus });
    await associations.load();

    const sandbox = new SandboxRuntime({ kernel });
    sandbox.init();

    const packageManager = new PackageManager({ kernel, sandbox });
    await packageManager.init();

    const notifications = new NotificationCenter({ kernel, container });
    notifications.init();

    const controlCenter = new ControlCenter({ kernel, notifications, container });
    controlCenter.init();

    const virtualDesktops = new VirtualDesktopManager({ kernel, count: 2 });
    virtualDesktops.init();

    const globalSearch = new GlobalSearch({ kernel, container });
    const shortcuts = new ShortcutManager(kernel);
    shortcuts.init();
    shortcuts.register('alt+space', () => globalSearch.toggle(), 'Global Search');
    shortcuts.register('alt+l', () => session.lock(), 'Lock Session');

    const backup = new BackupManager(kernel);
    const updater = new UpdateManager(kernel);
    await updater.init();

    const pwa = new PWAManager(kernel.eventBus);
    pwa.init();
    if (options.registerSW !== false) {
        await pwa.registerServiceWorker('./sw.js');
    }

    const appCatalog = [
        { id: 'explorer', title: 'File Explorer', icon: '📁', category: 'System', launch: () => new FileExplorerApp({ kernel, recycleBin: trash, associations }).openWindow() },
        { id: 'notepad', title: 'Notepad', icon: '✎', category: 'Utilities', launch: (_k, p) => new NotepadApp(kernel, p).openWindow(p) },
        { id: 'calculator', title: 'Calculator', icon: '🧮', category: 'Utilities', launch: () => new CalculatorApp(kernel).openWindow() },
        { id: 'terminal', title: 'Terminal', icon: '>_', category: 'Developer', launch: () => new TerminalApp({ kernel, packageManager }).openWindow() },
        { id: 'task-manager', title: 'Task Manager', icon: '📊', category: 'System', launch: () => new TaskManagerApp(kernel).openWindow() },
        { id: 'settings', title: 'System Settings', icon: '⚙', category: 'System', launch: () => new SystemSettingsApp(kernel).openWindow() },
        { id: 'app-store', title: 'App Store', icon: '🛍', category: 'System', launch: () => new AppStoreApp({ kernel, packageManager }).openWindow() },
        { id: 'image-viewer', title: 'Image Viewer', icon: '🖼', category: 'Multimedia', launch: (_k, p) => new ImageViewerApp(kernel, p).openWindow(p) },
        { id: 'media-player', title: 'Media Player', icon: '▶', category: 'Multimedia', launch: () => new MediaPlayerApp(kernel).openWindow() },
        { id: 'browser', title: 'Browser', icon: '🌐', category: 'Network', launch: (_k, u) => new BrowserApp(kernel, u || 'about:blank').openWindow(u) }
    ];

    const icons = new DesktopIcons({ kernel, desktop });
    icons.init();

    for (const entry of appCatalog) {
        desktop.registerApp(entry);
        icons.addIcon({
            id: entry.id,
            title: entry.title,
            icon: entry.icon,
            onOpen: () => entry.launch(kernel)
        });
    }

    const addPackageDesktopIcon = (appId) => {
        const app = desktop.listApps().find(a => a.id === appId);
        if (!app) return;
        icons.addIcon({
            id: app.id,
            title: app.title,
            icon: app.icon,
            onOpen: () => app.launch(kernel)
        });
    };

    for (const rec of packageManager.listInstalled()) {
        addPackageDesktopIcon(rec.manifest.id);
    }

    kernel.eventBus.on('package:installed', ({ id }) => addPackageDesktopIcon(id));
    kernel.eventBus.on('package:uninstalled', ({ id }) => icons.removeIcon(id));

    associations.registerHandler('notepad', (p) => new NotepadApp(kernel, p).openWindow(p));
    associations.registerHandler('image-viewer', (p) => new ImageViewerApp(kernel, p).openWindow(p));
    associations.registerHandler('media-player', () => new MediaPlayerApp(kernel).openWindow());
    associations.registerHandler('package-installer', () => new AppStoreApp({ kernel, packageManager }).openWindow());

    if (options.requireAuth !== false) {
        if (!accounts.isSetupComplete()) {
            const wizard = new SetupWizard(accounts, {
                container,
                onComplete: () => {
                    const auth = new AuthScreen(session, { container, mode: 'login' });
                    auth.mount();
                }
            });
            wizard.mount();
        } else {
            const auth = new AuthScreen(session, { container, mode: 'lock' });
            auth.mount();
        }
    }

    const api = {
        kernel,
        desktop,
        trash,
        associations,
        sandbox,
        packageManager,
        notifications,
        controlCenter,
        virtualDesktops,
        globalSearch,
        shortcuts,
        backup,
        updater,
        pwa
    };

    window.ParallelOS = Object.assign(window.ParallelOS || {}, { os: api });
    return api;
}

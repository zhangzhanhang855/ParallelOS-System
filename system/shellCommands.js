/**
 * ParallelOS System - Shell Command Registry
 */

export class ShellCommandRegistry {
    /**
     * @param {import('../kernel/kernel.js').Kernel} kernel
     */
    constructor(kernel) {
        this.kernel = kernel;
        /** @type {Map<string, { description: string, usage: string, run: Function }>} */
        this._commands = new Map();
        this._registerBuiltins();
    }

    register(name, def) {
        if (!name || typeof def?.run !== 'function') {
            throw new Error('ShellCommandRegistry.register: requires name and run()');
        }
        this._commands.set(String(name).toLowerCase(), {
            description: def.description || '',
            usage: def.usage || name,
            run: def.run
        });
    }

    list() {
        return Array.from(this._commands.entries()).map(([name, def]) => ({
            name,
            description: def.description,
            usage: def.usage
        }));
    }

    /**
     * Execute a command line inside a terminal context.
     * @param {string} line
     * @param {{ cwd: string, setCwd: Function, clear: Function, packageManager?: any }} ctx
     */
    async execute(line, ctx) {
        const trimmed = String(line || '').trim();
        if (!trimmed) return '';

        const tokens = this._tokenize(trimmed);
        const cmdName = tokens[0].toLowerCase();
        const args = tokens.slice(1);

        const cmd = this._commands.get(cmdName);
        if (!cmd) {
            return `posh: command not found: ${cmdName}. Type "help" for available commands.`;
        }

        try {
            const output = await cmd.run(args, { ...ctx, kernel: this.kernel, registry: this });
            return output == null ? '' : String(output);
        } catch (err) {
            return `Error: ${err.message || String(err)}`;
        }
    }

    /** @private */
    _tokenize(line) {
        const matches = line.match(/(?:[^\s"]+|"[^"]*")+/g) || [];
        return matches.map(t => t.replace(/^"(.*)"$/, '$1'));
    }

    /** @private */
    _registerBuiltins() {
        const vfs = () => this.kernel.services.get('vfs');

        this.register('help', {
            description: 'List available commands',
            usage: 'help',
            run: (_args, { registry }) =>
                registry.list().map(c => `${c.name.padEnd(12)} ${c.description}`).join('\n')
        });

        this.register('clear', {
            description: 'Clear terminal output',
            usage: 'clear',
            run: (_args, { clear }) => {
                clear();
                return '';
            }
        });

        this.register('uname', {
            description: 'Print kernel info',
            usage: 'uname [-a]',
            run: (args) => {
                const info = this.kernel.getInfo();
                if (args.includes('-a')) {
                    return `${info.name} ${info.version} build ${info.build} state=${info.state}`;
                }
                return info.name;
            }
        });

        this.register('whoami', {
            description: 'Print current active user',
            usage: 'whoami',
            run: () => {
                const accounts = this.kernel.services.get('accounts');
                const user = accounts?.getActiveUser();
                return user ? `${user.username} (${user.role})` : 'guest';
            }
        });

        this.register('uptime', {
            description: 'Print system uptime',
            usage: 'uptime',
            run: () => this.kernel.services.get('clock')?.getFormattedUptime() || '0s'
        });

        this.register('pwd', {
            description: 'Print working directory',
            usage: 'pwd',
            run: (_args, { cwd }) => cwd
        });

        this.register('cd', {
            description: 'Change working directory',
            usage: 'cd <path>',
            run: async (args, { cwd, setCwd }) => {
                const fs = vfs();
                if (!fs) throw new Error('VFS not mounted');
                const target = args[0] || '/Users/Guest';
                const next = target.startsWith('/') ? fs.normalizePath(target) : fs.normalizePath(`${cwd}/${target}`);
                const st = await fs.stat(next);
                if (st.type !== 'dir') throw new Error(`Not a directory: ${next}`);
                setCwd(next);
                return '';
            }
        });

        this.register('ls', {
            description: 'List directory entries',
            usage: 'ls [path]',
            run: async (args, { cwd }) => {
                const fs = vfs();
                if (!fs) throw new Error('VFS not mounted');
                const target = args[0]
                    ? (args[0].startsWith('/') ? args[0] : `${cwd}/${args[0]}`)
                    : cwd;
                const entries = await fs.readdir(target);
                return entries.map(e => `${e.type === 'dir' ? 'd' : '-'}  ${String(e.size || 0).padStart(8)}  ${e.name}`).join('\n');
            }
        });

        this.register('cat', {
            description: 'Read a text file from VFS',
            usage: 'cat <file>',
            run: async (args, { cwd }) => {
                if (!args[0]) return 'usage: cat <file>';
                const fs = vfs();
                if (!fs) throw new Error('VFS not mounted');
                const target = args[0].startsWith('/') ? args[0] : `${cwd}/${args[0]}`;
                return fs.readText(target);
            }
        });

        this.register('echo', {
            description: 'Write text to stdout or redirect (> / >>)',
            usage: 'echo <text> [> file]',
            run: async (args, { cwd }) => {
                const redirIdx = args.findIndex(a => a === '>' || a === '>>');
                if (redirIdx === -1) return args.join(' ');
                const op = args[redirIdx];
                const text = args.slice(0, redirIdx).join(' ');
                const fileArg = args[redirIdx + 1];
                if (!fileArg) throw new Error('Missing redirect target');
                const fs = vfs();
                if (!fs) throw new Error('VFS not mounted');
                const target = fileArg.startsWith('/') ? fileArg : `${cwd}/${fileArg}`;
                if (op === '>>') await fs.appendFile(target, `${text}\n`);
                else await fs.writeFile(target, `${text}\n`);
                return '';
            }
        });

        this.register('touch', {
            description: 'Create an empty file if absent',
            usage: 'touch <file>',
            run: async (args, { cwd }) => {
                if (!args[0]) return 'usage: touch <file>';
                const fs = vfs();
                const target = args[0].startsWith('/') ? args[0] : `${cwd}/${args[0]}`;
                if (!(await fs.exists(target))) await fs.writeFile(target, '');
                return '';
            }
        });

        this.register('mkdir', {
            description: 'Create a directory',
            usage: 'mkdir <dir>',
            run: async (args, { cwd }) => {
                if (!args[0]) return 'usage: mkdir <dir>';
                const fs = vfs();
                const target = args[0].startsWith('/') ? args[0] : `${cwd}/${args[0]}`;
                await fs.mkdir(target, true);
                return '';
            }
        });

        this.register('rm', {
            description: 'Remove a file or directory (-r)',
            usage: 'rm [-r] <path>',
            run: async (args, { cwd }) => {
                const recursive = args.includes('-r') || args.includes('-rf');
                const targetArg = args.find(a => !a.startsWith('-'));
                if (!targetArg) return 'usage: rm [-r] <path>';
                const fs = vfs();
                const target = targetArg.startsWith('/') ? targetArg : `${cwd}/${targetArg}`;
                await fs.remove(target, recursive);
                return '';
            }
        });

        this.register('ps', {
            description: 'List active processes',
            usage: 'ps',
            run: () => {
                const procs = this.kernel.services.get('processes');
                if (!procs) return 'Process service unavailable';
                return procs.list(false).map(p => `${String(p.pid).padEnd(6)} ${p.state.padEnd(10)} ${p.name}`).join('\n');
            }
        });

        this.register('services', {
            description: 'List system services',
            usage: 'services',
            run: () =>
                this.kernel.services.getStatus().map(s => `${s.name.padEnd(14)} ${s.status}`).join('\n')
        });

        this.register('pkgs', {
            description: 'List installed .npkg packages',
            usage: 'pkgs',
            run: (_args, { packageManager }) => {
                if (!packageManager) return 'PackageManager not attached';
                const list = packageManager.listInstalled();
                if (!list.length) return 'No .npkg packages installed';
                return list.map(p => `${p.manifest.id} (${p.manifest.version})`).join('\n');
            }
        });

        this.register('lock', {
            description: 'Lock the current session',
            usage: 'lock',
            run: () => {
                this.kernel.services.get('session')?.lock();
                return 'Session locked.';
            }
        });
    }
}

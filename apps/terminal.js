/**
 * ParallelOS Apps - Terminal Emulator
 */

import { ShellCommandRegistry } from '../system/shellCommands.js';

export class TerminalApp {
    /**
     * @param {Object} options
     * @param {import('../kernel/kernel.js').Kernel} options.kernel
     * @param {any} [options.packageManager]
     * @param {string} [options.initialCwd='/Users/Guest']
     */
    constructor(options) {
        this.kernel = options.kernel;
        this.packageManager = options.packageManager || null;
        this.registry = new ShellCommandRegistry(this.kernel);
        this.cwd = options.initialCwd || '/Users/Guest';
        this._history = [];
        this._histIdx = -1;
        this._root = null;
    }

    openWindow() {
        const winMgr = this.kernel.services.get('windows');
        const view = this.render();
        if (winMgr) {
            return winMgr.createWindow({
                title: 'ParallelOS Terminal',
                icon: '>_',
                width: 720,
                height: 440,
                content: view,
                onClose: () => { this._root = null; }
            });
        }
        return view;
    }

    render() {
        this._injectStyles();
        const root = document.createElement('div');
        root.className = 'pos-term-root';
        root.innerHTML = `
            <div class="pos-term-output" id="pos-term-output"></div>
            <form class="pos-term-input-row" id="pos-term-form">
                <span class="pos-term-prompt" id="pos-term-prompt">${this._escape(this.cwd)} $</span>
                <input type="text" class="pos-term-input" id="pos-term-input" autocomplete="off" spellcheck="false" />
            </form>
        `;
        this._root = root;

        this._appendLine('ParallelOS Shell (posh) — type "help" to list commands.', 'info');

        const form = root.querySelector('#pos-term-form');
        const input = root.querySelector('#pos-term-input');

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const line = input.value;
            input.value = '';
            if (line.trim()) {
                this._history.push(line);
                this._histIdx = this._history.length;
            }
            this._appendLine(`${this.cwd} $ ${line}`, 'cmd');

            const out = await this.registry.execute(line, {
                cwd: this.cwd,
                setCwd: (next) => {
                    this.cwd = next;
                    const promptEl = root.querySelector('#pos-term-prompt');
                    if (promptEl) promptEl.textContent = `${this.cwd} $`;
                },
                clear: () => {
                    const outEl = root.querySelector('#pos-term-output');
                    if (outEl) outEl.innerHTML = '';
                },
                packageManager: this.packageManager
            });

            if (out) this._appendLine(out, 'out');
        });

        input.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowUp' && this._history.length > 0) {
                e.preventDefault();
                this._histIdx = Math.max(0, this._histIdx - 1);
                input.value = this._history[this._histIdx] || '';
            } else if (e.key === 'ArrowDown' && this._history.length > 0) {
                e.preventDefault();
                this._histIdx = Math.min(this._history.length, this._histIdx + 1);
                input.value = this._history[this._histIdx] || '';
            }
        });

        setTimeout(() => input.focus(), 0);
        return root;
    }

    /** @private */
    _appendLine(text, kind = 'out') {
        const outEl = this._root?.querySelector('#pos-term-output');
        if (!outEl) return;
        const line = document.createElement('div');
        line.className = `pos-term-line ${kind}`;
        line.textContent = text;
        outEl.appendChild(line);
        outEl.scrollTop = outEl.scrollHeight;
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-terminal-style';
        if (document.getElementById(id)) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-term-root { display: flex; flex-direction: column; height: 100%; background: rgba(4, 7, 13, 0.92); border-radius: 10px; padding: 10px; box-sizing: border-box; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12.5px; color: #e2e8f0; }
            .pos-term-output { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 3px; padding-bottom: 8px; }
            .pos-term-line { white-space: pre-wrap; word-break: break-word; line-height: 1.4; }
            .pos-term-line.cmd { color: #7dd3fc; }
            .pos-term-line.info { color: #94a3b8; }
            .pos-term-input-row { display: flex; align-items: center; gap: 8px; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 8px; }
            .pos-term-prompt { color: #38bdf8; white-space: nowrap; }
            .pos-term-input { flex: 1; background: transparent; border: none; color: #f8fafc; font: inherit; outline: none; }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escape(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
}

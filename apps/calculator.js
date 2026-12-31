/**
 * ParallelOS Apps - Calculator
 */

export class CalculatorApp {
    constructor(kernel) {
        this.kernel = kernel;
        this._expr = '';
        this._memory = 0;
        this._history = [];
        this._root = null;
    }

    openWindow() {
        const winMgr = this.kernel.services.get('windows');
        const view = this.render();
        if (winMgr) {
            return winMgr.createWindow({
                title: 'Calculator',
                icon: '🧮',
                width: 340,
                height: 460,
                resizable: true,
                content: view,
                onClose: () => { this._root = null; }
            });
        }
        return view;
    }

    render() {
        this._injectStyles();
        const keys = [
            'MC', 'MR', 'M+', 'C',
            '(', ')', '%', '/',
            '7', '8', '9', '*',
            '4', '5', '6', '-',
            '1', '2', '3', '+',
            '0', '.', '⌫', '='
        ];

        const root = document.createElement('div');
        root.className = 'pos-calc-root';
        root.innerHTML = `
            <div class="pos-calc-history" id="pos-calc-history"></div>
            <div class="pos-calc-display" id="pos-calc-display">0</div>
            <div class="pos-calc-grid">
                ${keys.map(k => `<button type="button" class="pos-calc-key ${k === '=' ? 'eq' : ''}" data-k="${this._escape(k)}">${this._escape(k)}</button>`).join('')}
            </div>
        `;
        this._root = root;

        root.querySelectorAll('.pos-calc-key').forEach(btn => {
            btn.addEventListener('click', () => this._press(btn.getAttribute('data-k')));
        });

        return root;
    }

    /** @private */
    _press(key) {
        if (key === 'C') {
            this._expr = '';
        } else if (key === '⌫') {
            this._expr = this._expr.slice(0, -1);
        } else if (key === 'MC') {
            this._memory = 0;
        } else if (key === 'MR') {
            this._expr += String(this._memory);
        } else if (key === 'M+') {
            const val = this._evalSafe(this._expr || '0');
            if (Number.isFinite(val)) this._memory += val;
        } else if (key === '=') {
            const val = this._evalSafe(this._expr || '0');
            if (Number.isFinite(val)) {
                this._history.unshift(`${this._expr || '0'} = ${val}`);
                this._history = this._history.slice(0, 8);
                this._expr = String(val);
            } else {
                this._expr = 'Error';
            }
        } else {
            if (this._expr === 'Error') this._expr = '';
            this._expr += key;
        }
        this._updateDisplay();
    }

    /** @private */
    _evalSafe(expr) {
        const cleaned = String(expr).replace(/%/g, '*0.01');
        if (!/^[0-9+\-*/().\s]+$/.test(cleaned)) return NaN;
        try {
            const fn = new Function(`"use strict"; return (${cleaned});`);
            return Number(fn());
        } catch (_err) {
            return NaN;
        }
    }

    /** @private */
    _updateDisplay() {
        const disp = this._root?.querySelector('#pos-calc-display');
        const hist = this._root?.querySelector('#pos-calc-history');
        if (disp) disp.textContent = this._expr || '0';
        if (hist) hist.textContent = this._history[0] || '';
    }

    /** @private */
    _injectStyles() {
        const id = 'parallelos-calculator-style';
        if (document.getElementById(id)) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = `
            .pos-calc-root { display: flex; flex-direction: column; height: 100%; gap: 8px; }
            .pos-calc-history { min-height: 18px; font-size: 11.5px; color: #94a3b8; text-align: right; }
            .pos-calc-display { padding: 12px; border-radius: 10px; background: rgba(9,13,21,0.78); border: 1px solid rgba(255,255,255,0.12); font-size: 26px; font-weight: 600; text-align: right; overflow-x: auto; }
            .pos-calc-grid { flex: 1; display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
            .pos-calc-key { border-radius: 10px; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.07); color: #f8fafc; font-size: 14px; font-weight: 600; cursor: pointer; }
            .pos-calc-key.eq { background: #0284c7; border-color: #38bdf8; }
        `;
        document.head.appendChild(style);
    }

    /** @private */
    _escape(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
}

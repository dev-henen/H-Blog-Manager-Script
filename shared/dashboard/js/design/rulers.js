const SIZE = 20;
const KEY = 'penrook-dz-rulers';
export class Rulers {
    host;
    canvas;
    top;
    left;
    corner;
    frame = 0;
    shown;
    ro;
    constructor(host, canvas) {
        this.host = host;
        this.canvas = canvas;
        this.top = document.createElement('canvas');
        this.top.className = 'dz-ruler dz-ruler-top';
        this.left = document.createElement('canvas');
        this.left.className = 'dz-ruler dz-ruler-left';
        this.corner = document.createElement('div');
        this.corner.className = 'dz-ruler-corner';
        for (const el of [this.top, this.left, this.corner]) {
            el.setAttribute('aria-hidden', 'true');
            host.appendChild(el);
        }
        let saved = null;
        try {
            saved = localStorage.getItem(KEY);
        }
        catch { /* private mode */ }
        this.shown = saved !== '0';
        this.host.classList.toggle('rulers', this.shown);
        canvas.el.addEventListener('scroll', () => this.draw());
        canvas.el.addEventListener('zoom', () => this.draw());
        this.ro = new ResizeObserver(() => this.draw());
        this.ro.observe(host);
    }
    get visible() { return this.shown; }
    toggle() {
        this.shown = !this.shown;
        this.host.classList.toggle('rulers', this.shown);
        try {
            localStorage.setItem(KEY, this.shown ? '1' : '0');
        }
        catch { /* private mode */ }
        this.draw();
    }
    /** Redraw on the next frame (cheap to call often). */
    draw() {
        if (!this.shown || this.frame)
            return;
        this.frame = requestAnimationFrame(() => { this.frame = 0; this.paint(); });
    }
    destroy() {
        this.ro.disconnect();
        if (this.frame)
            cancelAnimationFrame(this.frame);
        this.top.remove();
        this.left.remove();
        this.corner.remove();
    }
    paint() {
        const css = getComputedStyle(this.host);
        const ink = css.getPropertyValue('--ink-2').trim() || '#666';
        const line = css.getPropertyValue('--line').trim() || '#ddd';
        const bg = css.getPropertyValue('--surface').trim() || '#fff';
        const accent = css.getPropertyValue('--accent').trim() || '#ff4545';
        const hostR = this.host.getBoundingClientRect();
        const f = this.canvas.frameRect();
        const z = this.canvas.zoom;
        const sel = this.canvas.selectionBox();
        // Ticks: the smallest step whose labels are at least 56 screen pixels apart.
        const step = [5, 10, 25, 50, 100, 200, 250, 500, 1000, 2000].find((s) => s * z >= 56) ?? 5000;
        const minor = step / 5;
        const draw = (cv, horizontal) => {
            const len = horizontal ? hostR.width - SIZE : hostR.height - SIZE;
            const dpr = window.devicePixelRatio || 1;
            cv.width = Math.max(1, Math.round((horizontal ? len : SIZE) * dpr));
            cv.height = Math.max(1, Math.round((horizontal ? SIZE : len) * dpr));
            cv.style.width = (horizontal ? len : SIZE) + 'px';
            cv.style.height = (horizontal ? SIZE : len) + 'px';
            const c = cv.getContext('2d');
            if (!c)
                return;
            c.setTransform(dpr, 0, 0, dpr, 0, 0);
            c.fillStyle = bg;
            c.fillRect(0, 0, horizontal ? len : SIZE, horizontal ? SIZE : len);
            // Screen position (in this ruler) of design coordinate 0, and the visible design range.
            const origin = horizontal ? f.left - hostR.left - SIZE : f.top - hostR.top - SIZE;
            if (sel) {
                const a = origin + (horizontal ? sel.x : sel.y) * z, b = a + (horizontal ? sel.w : sel.h) * z;
                c.fillStyle = accent;
                c.globalAlpha = 0.22;
                if (horizontal)
                    c.fillRect(a, 0, b - a, SIZE);
                else
                    c.fillRect(0, a, SIZE, b - a);
                c.globalAlpha = 1;
            }
            c.strokeStyle = line;
            c.lineWidth = 1;
            c.beginPath();
            if (horizontal) {
                c.moveTo(0, SIZE - 0.5);
                c.lineTo(len, SIZE - 0.5);
            }
            else {
                c.moveTo(SIZE - 0.5, 0);
                c.lineTo(SIZE - 0.5, len);
            }
            c.stroke();
            c.strokeStyle = ink;
            c.fillStyle = ink;
            c.font = '10px ui-sans-serif, system-ui, sans-serif';
            c.textBaseline = 'top';
            const from = Math.floor(-origin / z / minor) * minor, to = (len - origin) / z;
            c.beginPath();
            for (let v = from; v <= to; v += minor) {
                const p = Math.round(origin + v * z) + 0.5;
                const major = Math.abs(v % step) < 1e-6;
                const tick = major ? 8 : 4;
                if (horizontal) {
                    c.moveTo(p, SIZE - tick);
                    c.lineTo(p, SIZE);
                }
                else {
                    c.moveTo(SIZE - tick, p);
                    c.lineTo(SIZE, p);
                }
                if (major) {
                    if (horizontal)
                        c.fillText(String(Math.round(v)), p + 3, 2);
                    else {
                        c.save();
                        c.translate(2, p - 3);
                        c.rotate(-Math.PI / 2);
                        c.fillText(String(Math.round(v)), 0, 0);
                        c.restore();
                    }
                }
            }
            c.globalAlpha = 0.55;
            c.stroke();
            c.globalAlpha = 1;
        };
        draw(this.top, true);
        draw(this.left, false);
    }
}

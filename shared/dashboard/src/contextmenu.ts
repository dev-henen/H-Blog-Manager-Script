/*
 * Right-click menus, like a desktop app.
 *
 * Views register providers for elements inside their root:
 *     contextMenu(root, 'tr[data-id]', (row) => [{ label: 'Edit', icon: 'pen', action: () => … }, 'sep', …]);
 * On right-click, providers of the clicked element and its ancestors (closest first) build the menu,
 * then the workspace adds its general items. The browser's own menu is kept in text fields, over
 * selected text, and when Shift is held. The Menu key and Shift+F10 open the menu for the focused element.
 */
import { esc, leave } from './ui.js';
import { icon } from './icons.js';

export interface MenuAction {
    label: string;
    icon?: string;
    action: () => void | Promise<void>;
    danger?: boolean;
    disabled?: boolean;
    /** Shown on the right, e.g. "Ctrl+K". */
    hint?: string;
}
export type MenuItem = MenuAction | 'sep';
export type MenuProvider = (el: HTMLElement, e: MouseEvent | KeyboardEvent, hasSpecific: boolean) => MenuItem[] | null | undefined;

interface Registration { root: Element; selector: string; fn: MenuProvider }
const registrations: Registration[] = [];
let globalProvider: MenuProvider | null = null;

/** Register a provider for elements matching `selector` inside `root`; returns an unregister function. */
export function contextMenu(root: Element, selector: string, fn: MenuProvider): () => void {
    const reg = { root, selector, fn };
    registrations.push(reg);
    return () => { const i = registrations.indexOf(reg); if (i >= 0) registrations.splice(i, 1); };
}

/** The workspace's items for any element (links, tabs, background); added after the specific ones. */
export function setGlobalMenu(fn: MenuProvider): void { globalProvider = fn; }

let open: HTMLElement | null = null;
let restoreFocus: HTMLElement | null = null;

export function closeMenu(): void {
    if (!open) return;
    const el = open;
    open = null;
    leave(el, () => el.remove());
    restoreFocus?.focus({ preventScroll: true });
    restoreFocus = null;
}

/** Show a menu at a point (also used by "more" buttons). */
export function showMenu(x: number, y: number, items: MenuItem[]): void {
    closeMenu();
    // Drop leading, trailing and doubled separators.
    const clean = items.filter((it, i, all) => it !== 'sep' || (i > 0 && i < all.length - 1 && all[i - 1] !== 'sep'));
    if (!clean.length) return;
    restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const menu = document.createElement('div');
    menu.className = 'ctx-menu';
    menu.setAttribute('role', 'menu');
    const actions: MenuAction[] = [];
    menu.innerHTML = clean.map((it) => {
        if (it === 'sep') return '<div class="ctx-sep" role="separator"></div>';
        actions.push(it);
        return `<button type="button" role="menuitem" class="ctx-item${it.danger ? ' danger' : ''}" data-i="${actions.length - 1}" ${it.disabled ? 'disabled' : ''}>`
            + `<span class="ctx-icon">${it.icon ? icon(it.icon, 16) : ''}</span><span class="ctx-label">${esc(it.label)}</span>`
            + `${it.hint ? `<span class="ctx-hint">${esc(it.hint)}</span>` : ''}</button>`;
    }).join('');
    document.body.appendChild(menu);
    open = menu;

    // Keep it on screen.
    const r = menu.getBoundingClientRect();
    const left = Math.min(x, window.innerWidth - r.width - 6);
    const top = y + r.height > window.innerHeight - 6 ? Math.max(6, y - r.height) : y;
    menu.style.left = Math.max(6, left) + 'px';
    menu.style.top = top + 'px';

    const buttons = (): HTMLButtonElement[] => [...menu.querySelectorAll<HTMLButtonElement>('.ctx-item:not([disabled])')];
    buttons()[0]?.focus({ preventScroll: true });
    menu.addEventListener('click', (e) => {
        const b = (e.target as Element).closest<HTMLButtonElement>('.ctx-item');
        if (!b || b.disabled) return;
        const a = actions[Number(b.dataset.i)];
        restoreFocus = null;
        closeMenu();
        void a.action();
    });
    menu.addEventListener('keydown', (e) => {
        const list = buttons();
        const i = list.indexOf(document.activeElement as HTMLButtonElement);
        if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length]?.focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length]?.focus(); }
        else if (e.key === 'Home') { e.preventDefault(); list[0]?.focus(); }
        else if (e.key === 'End') { e.preventDefault(); list[list.length - 1]?.focus(); }
        else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeMenu(); }
    });
    menu.addEventListener('contextmenu', (e) => e.preventDefault());
}

/** Items for an element: specific providers (closest element first), then the global ones. */
export function itemsFor(start: Element, e: MouseEvent | KeyboardEvent): MenuItem[] {
    for (let i = registrations.length - 1; i >= 0; i--) {
        if (!registrations[i].root.isConnected) registrations.splice(i, 1);
    }
    const out: MenuItem[] = [];
    for (let el: Element | null = start; el && el !== document.body; el = el.parentElement) {
        for (const reg of registrations) {
            if (reg.root.contains(el) && el.matches(reg.selector)) {
                const items = reg.fn(el as HTMLElement, e, out.length > 0);
                if (items?.length) { if (out.length) out.push('sep'); out.push(...items); }
            }
        }
    }
    const general = globalProvider?.(start as HTMLElement, e, out.length > 0);
    if (general?.length) { if (out.length) out.push('sep'); out.push(...general); }
    return out;
}

const keepNative = (el: Element, e: MouseEvent): boolean => {
    if (e.shiftKey) return true;
    if (el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], iframe, .ctx-native')) return true;
    const sel = window.getSelection();
    return !!sel && !sel.isCollapsed && sel.toString().trim() !== '' && !!sel.anchorNode && el.contains(sel.anchorNode);
};

document.addEventListener('contextmenu', (e) => {
    const el = e.target instanceof Element ? e.target : null;
    if (!el || keepNative(el, e) || el.closest('.ctx-menu')) return;
    // Modal dialogs keep the browser menu (the workspace items make no sense behind them).
    if (el.closest('dialog')) return;
    const items = itemsFor(el, e);
    if (!items.length) return;
    e.preventDefault();
    showMenu(e.clientX, e.clientY, items);
});
document.addEventListener('keydown', (e) => {
    if (!(e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) return;
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || el.closest('input, textarea, select, [contenteditable]')) return;
    const items = itemsFor(el, e);
    if (!items.length) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    showMenu(r.left + Math.min(24, r.width / 2), r.top + Math.min(r.height, 28), items);
});
document.addEventListener('pointerdown', (e) => { if (open && !(e.target as Element).closest('.ctx-menu')) closeMenu(); }, true);
window.addEventListener('blur', closeMenu);
window.addEventListener('resize', closeMenu);
document.addEventListener('scroll', closeMenu, true);

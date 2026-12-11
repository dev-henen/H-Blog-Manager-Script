/*
 * Page designer: the editor for a page, a reusable section or a page layout.
 *
 *   toolbar      insert layers, undo/redo, screen size (desktop/tablet/phone), zoom
 *   left         Layers (tree) | Insert (elements, built-in sections, saved sections)
 *   centre       the canvas (canvas.ts)
 *   right        properties of the selection (inspector.ts), or the page's settings when nothing is selected
 *
 * Both side panels are resizable. Keyboard: Delete, Ctrl+Z / Ctrl+Shift+Z, Ctrl+C / X / V / D, Ctrl+G wrap,
 * Ctrl+Shift+G unwrap, Ctrl+S save, arrows nudge (free frames) or reorder, Enter edits text or goes into a
 * frame, Esc selects the parent, F T H I B insert a frame, text, heading, image or button.
 */
import { api, esc, toast, showError, confirmDialog, modal, can, boot, emit, on, uid, debounce } from '../ui.js';
import { openUrl } from '../workspace.js';
import { icon } from '../icons.js';
import { splitter } from '../resize.js';
import { contextMenu, showMenu } from '../contextmenu.js';
import { pickMedia } from '../views/media.js';
import { renderDesign } from './render.js';
import { Store, find, parentOf, removeNode, insertNode, cloneNode, makeNode, newId, mergedStyle, effLayout, setStyle, emptyDesign, label, } from './model.js';
import { Canvas, WIDTHS } from './canvas.js';
import { Inspector } from './inspector.js';
import { Layers } from './layers.js';
import { Rulers } from './rulers.js';
import { SECTIONS, LAYOUTS } from './presets.js';
import { htmlToDesign } from './convert.js';
const ELEMENTS = [
    ['frame', 'Frame', 'frame', 'F'], ['text', 'Text', 'type', 'T'], ['heading', 'Heading', 'type', 'H'], ['image', 'Image', 'image', 'I'],
    ['button', 'Button', 'button', 'B'], ['icon', 'Icon', 'star', ''], ['form', 'Form', 'mail', ''], ['video', 'Video', 'video', ''], ['divider', 'Divider', 'divider', ''], ['spacer', 'Spacer', 'spacer', ''],
];
const CLIP_KEY = 'penrook-design-clipboard';
/** Elements with a toolbar button (all of them are under Insert). */
const TOOLBAR = ['frame', 'text', 'heading', 'image', 'button', 'icon', 'form'];
export async function openDesigner(root, host, kind, idParam, query) {
    const canHtml = can('unfiltered_html');
    let page = { title: '', slug: '', status: 'published', show_in_menu: true, meta_description: '', layout: 'theme' };
    let lib = { name: '', description: '', layout: 'theme' };
    let design = emptyDesign();
    let savedAt = 0; // when the loaded version was saved (for offering a newer unsaved draft)
    const isNew = idParam === 'new';
    let docId = isNew ? undefined : Number(idParam);
    host.setHeader(isNew ? `New ${kind}` : 'Design');
    // ---- load ----
    try {
        if (kind === 'page' && !isNew) {
            const p = (await api(`/pages/${docId}`)).page;
            savedAt = Date.parse(String(p.updated_at || '1970-01-01').replace(' ', 'T') + (String(p.updated_at || '').endsWith('Z') ? '' : 'Z')) || 0;
            page = { id: p.id, title: p.title, slug: p.slug, status: p.status, show_in_menu: !!Number(p.show_in_menu), meta_description: p.meta_description || '', layout: p.layout === 'canvas' ? 'canvas' : 'theme', is_system: !!Number(p.is_system) };
            design = p.design ?? htmlToDesign(p.content || '', p.title, canHtml);
            if (!p.design)
                toast('This page was written as text. It has been turned into layers; save to keep the design.', 'info', 7000);
        }
        else if (kind !== 'page' && !isNew) {
            const it = (await api(`/design/library/${docId}`)).item;
            savedAt = Date.parse(String(it.updated_at || '1970-01-01').replace(' ', 'T') + (String(it.updated_at || '').endsWith('Z') ? '' : 'Z')) || 0;
            lib = { id: it.id, name: it.name, description: it.description, layout: it.design.layout === 'canvas' ? 'canvas' : 'theme' };
            design = it.design;
        }
        else {
            const from = query.get('from') || '';
            const preset = LAYOUTS.find((l) => 'preset:' + l.id === from);
            if (preset) {
                design = preset.build();
                page.layout = preset.layout;
                lib.layout = preset.layout;
            }
            else if (/^\d+$/.test(from)) {
                const it = (await api(`/design/library/${from}`)).item;
                design = JSON.parse(JSON.stringify(it.design));
                const fresh = (n) => { if (n.id !== 'root')
                    n.id = newId(); n.children?.forEach(fresh); };
                fresh(design.root);
                page.layout = lib.layout = it.design.layout === 'canvas' ? 'canvas' : 'theme';
            }
            const sec = SECTIONS.find((s) => 'preset:' + s.id === from);
            if (kind === 'section') {
                design = { version: 1, root: { id: 'root', type: 'frame', style: { padding: [0, 0, 0, 0] }, children: [sec ? sec.build() : makeNode('frame')] } };
                if (sec)
                    lib.name = sec.name;
            }
            if (kind === 'page')
                page.title = query.get('title') || '';
        }
    }
    catch (err) {
        showError(err);
        root.innerHTML = '<div class="empty">Could not open this design.</div>';
        return;
    }
    delete design.layout;
    // Saved sections: offered under Insert, and drawn wherever a page links to one.
    let saved = [];
    const sectionMap = () => Object.fromEntries(saved.map((it) => [it.id, it.design]));
    let components = {};
    async function loadSections() {
        try {
            saved = (await api('/design/library', { query: { kind: 'section' } })).items;
        }
        catch {
            saved = [];
        }
        components = sectionMap();
    }
    await loadSections();
    const store = new Store(design);
    const docName = () => kind === 'page' ? (page.title || 'Untitled page') : (lib.name || `Untitled ${kind}`);
    const docLayout = () => kind === 'page' ? page.layout : lib.layout;
    let metaDirty = false;
    const dirty = () => store.dirty || metaDirty;
    // ---- layout of the editor ----
    root.classList.add('dz-host');
    root.innerHTML = `
        <div class="dz">
            <div class="dz-toolbar" role="toolbar" aria-label="Designer">
                <div class="dz-tools">
                    ${ELEMENTS.filter(([k]) => TOOLBAR.includes(k)).map(([k, l, ic, key]) => `<button type="button" class="dz-tool" data-insert="${k}" title="${l}${key ? ` (${key})` : ''}" aria-label="Insert ${l.toLowerCase()}">${icon(ic, 17)}</button>`).join('')}
                    <button type="button" class="dz-tool" data-cmd="draw" title="Draw a frame (R)" aria-label="Draw a frame" aria-pressed="false">${icon('draw-frame', 17)}</button>
                    <span class="dz-sep"></span>
                    <button type="button" class="dz-tool" data-cmd="undo" title="Undo (Ctrl+Z)" aria-label="Undo">${icon('undo', 17)}</button>
                    <button type="button" class="dz-tool" data-cmd="redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo">${icon('redo', 17)}</button>
                </div>
                <div class="dz-bps" role="group" aria-label="Screen size">
                    ${['desktop', 'tablet', 'phone'].map((bp) => `<button type="button" data-bp="${bp}" class="${bp === 'desktop' ? 'on' : ''}" title="${bp[0].toUpperCase() + bp.slice(1)} (${WIDTHS[bp]}px)">${icon(bp, 17)}<span>${WIDTHS[bp]}</span></button>`).join('')}
                </div>
                <div class="dz-zoom">
                    <button type="button" class="dz-tool" data-cmd="rulers" title="Rulers (Shift+R)" aria-label="Rulers" aria-pressed="false">${icon('ruler', 17)}</button>
                    <button type="button" class="dz-tool" data-cmd="zoom-out" title="Zoom out (Ctrl+-)" aria-label="Zoom out">${icon('zoom-out', 17)}</button>
                    <button type="button" class="dz-zoomval" data-cmd="fit" title="Fit to the window (Ctrl+0)">100%</button>
                    <button type="button" class="dz-tool" data-cmd="zoom-in" title="Zoom in (Ctrl+=)" aria-label="Zoom in">${icon('zoom-in', 17)}</button>
                </div>
            </div>
            <div class="dz-body">
                <aside class="dz-left">
                    <div class="dz-tabs" role="tablist"><button type="button" class="on" data-tab="layers">${icon('layers', 15)} Layers</button><button type="button" data-tab="insert">${icon('plus', 15)} Insert</button></div>
                    <div class="dz-pane" data-pane="layers"></div>
                    <div class="dz-pane dz-insert" data-pane="insert" hidden></div>
                </aside>
                <div class="dz-split" data-split="left" aria-label="Resize layers panel"></div>
                <div class="dz-center"></div>
                <div class="dz-split" data-split="right" aria-label="Resize properties panel"></div>
                <aside class="dz-right"></aside>
            </div>
        </div>`;
    const dz = root.querySelector('.dz');
    const left = root.querySelector('.dz-left');
    // ---- parts ----
    const canvas = new Canvas(store, {
        contextMenu: (x, y) => showMenu(x, y, menuFor()),
        key: (e) => onKey(e),
        insertDrop: (payload, parentId, index, at) => insertPayload(payload, { parentId, index, at }),
        imageDblClick: (id) => void pickImageFor(id),
        layout: docLayout,
        askLink: (current) => askLink(current),
        icon: (name) => icon(name, 16),
        components: () => components,
        drawn: (parentId, index, at, w, h, parentW) => {
            const node = makeNode('frame');
            if (w > 0) {
                // In a column or row, a frame drawn (nearly) across its frame fills it.
                node.style = { ...node.style, w: !at && w >= parentW - 16 ? 'fill' : w, h, minH: undefined };
                delete node.style.minH;
            }
            insertNodes([node], { parentId, index, at });
        },
        drawMode: (onOff) => {
            const b = root.querySelector('[data-cmd="draw"]');
            b?.classList.toggle('on', onOff);
            b?.setAttribute('aria-pressed', String(onOff));
        },
    });
    root.querySelector('.dz-center').appendChild(canvas.el);
    const rulers = new Rulers(root.querySelector('.dz-center'), canvas);
    const syncRulerButton = () => {
        const b = root.querySelector('[data-cmd="rulers"]');
        b?.classList.toggle('on', rulers.visible);
        b?.setAttribute('aria-pressed', String(rulers.visible));
    };
    syncRulerButton();
    const layers = new Layers(store, (id) => canvas.reveal(id));
    root.querySelector('[data-pane="layers"]').appendChild(layers.el);
    const inspector = new Inspector(store, {
        canHtml,
        pickImage: async () => (await pickMedia({ type: 'image' }))?.url ?? null,
        docPanel: (el) => docPanel(el),
        action: (name) => command(name),
    });
    inspector.themeColors = () => canvas.themeColors();
    inspector.measure = (id) => {
        const el = canvas.el.querySelector('iframe').contentDocument?.querySelector(`[data-pd="${id}"]`);
        const r = el?.getBoundingClientRect();
        return { w: r?.width ?? 0, h: r?.height ?? 0 };
    };
    root.querySelector('.dz-right').appendChild(inspector.el);
    const offSplits = [
        splitter(root.querySelector('[data-split="left"]'), { target: dz, cssVar: '--dz-left', min: 180, max: 480, initial: 250, key: 'penrook-dz-left' }),
        splitter(root.querySelector('[data-split="right"]'), { target: dz, cssVar: '--dz-right', min: 240, max: 560, initial: 300, key: 'penrook-dz-right', invert: true }),
    ];
    // ---- header ----
    const header = () => {
        host.setHeader(`${kind === 'page' ? 'Page' : kind === 'section' ? 'Section' : 'Layout'}: ${docName()}${dirty() ? ' •' : ''}`, `<button type="button" class="btn ghost" data-dz-preview>${icon('external', 16)} Preview</button>`
            + `<button type="button" class="btn" data-dz-save>${icon('check', 16)} Save</button>`);
        host.actions.querySelector('[data-dz-save]')?.addEventListener('click', () => void save());
        host.actions.querySelector('[data-dz-preview]')?.addEventListener('click', () => void preview());
    };
    header();
    host.setLeaveGuard((silent) => !dirty() || (silent ? false : confirm('You have unsaved design changes. Leave anyway?')));
    // ---- reacting to changes ----
    let wasDirty = false;
    const offStore = store.on((what) => {
        if (what === 'design') {
            canvas.render();
            layers.render();
            inspector.sync();
        }
        if (what === 'selection') {
            canvas.drawOverlay();
            layers.render();
            inspector.render();
        }
        if (what === 'bp') {
            canvas.setWidth(WIDTHS[store.bp]);
            canvas.render();
            layers.render();
            inspector.render();
            root.querySelectorAll('[data-bp]').forEach((b) => b.classList.toggle('on', b.dataset.bp === store.bp));
        }
        if (what === 'history')
            syncHistory();
        if (what === 'design')
            keepDraft();
        rulers.draw();
        if (dirty() !== wasDirty) {
            wasDirty = dirty();
            header();
        }
    });
    const syncHistory = () => {
        root.querySelector('[data-cmd="undo"]').disabled = !store.canUndo;
        root.querySelector('[data-cmd="redo"]').disabled = !store.canRedo;
    };
    canvas.el.addEventListener('zoom', () => { root.querySelector('.dz-zoomval').textContent = Math.round(canvas.zoom * 100) + '%'; });
    await canvas.whenReady();
    // The theme's fonts and colours in the canvas (pages inside the theme).
    void api('/design/theme-look').then((look) => canvas.applyTheme(look)).then(() => inspector.render()).catch(() => { });
    canvas.setWidth(WIDTHS.desktop);
    canvas.render();
    layers.render();
    inspector.render();
    syncHistory();
    // ---- unsaved work is kept in this browser, and offered again when the design is opened ----
    // A new design's draft is kept per starting point (blank, a layout, a section).
    const newKey = `penrook-design-draft-${kind}-new${query.get('from') ? '-' + query.get('from') : ''}`;
    const draftKey = () => docId ? `penrook-design-draft-${kind}-${docId}` : newKey;
    let draft = null;
    try {
        draft = JSON.parse(localStorage.getItem(draftKey()) || 'null');
    }
    catch { /* none */ }
    const keepDraft = debounce(() => {
        if (!dirty())
            return;
        try {
            localStorage.setItem(draftKey(), JSON.stringify({ design: store.design, page, lib, at: Date.now() }));
        }
        catch { /* full */ }
    }, 1000);
    const clearDraft = () => {
        try {
            localStorage.removeItem(draftKey());
            if (isNew)
                localStorage.removeItem(newKey);
        }
        catch { /* ignore */ }
    };
    if (draft?.design?.root && draft.at > savedAt && JSON.stringify(draft.design.root) !== JSON.stringify(store.design.root)) {
        const when = new Date(draft.at).toLocaleString();
        if (await confirmDialog(`There are unsaved changes to this ${kind} in this browser, from ${when}. Restore them?`, { title: 'Restore unsaved changes?', confirm: 'Restore' })) {
            const d = draft;
            store.change((x) => { x.root = JSON.parse(JSON.stringify(d.design.root)); });
            if (kind === 'page' && d.page)
                page = { ...d.page, id: page.id, is_system: page.is_system };
            if (kind !== 'page' && d.lib)
                lib = { ...d.lib, id: lib.id };
            metaDirty = true;
            header();
            inspector.render();
        }
        else
            clearDraft();
    }
    // ---- toolbar ----
    root.querySelector('.dz-toolbar')?.addEventListener('click', (e) => {
        const t = e.target;
        const ins = t.closest('[data-insert]');
        if (ins) {
            insertKind(ins.dataset.insert);
            return;
        }
        const bp = t.closest('[data-bp]');
        if (bp) {
            store.setBp(bp.dataset.bp);
            return;
        }
        const cmd = t.closest('[data-cmd]');
        if (cmd)
            command(cmd.dataset.cmd);
    });
    left.querySelector('.dz-tabs')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-tab]');
        if (!b)
            return;
        left.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b));
        left.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.tab; });
        if (b.dataset.tab === 'insert')
            void drawInsert();
    });
    // ---- Insert panel ----
    async function drawInsert() {
        const pane = root.querySelector('[data-pane="insert"]');
        pane.innerHTML = `<h4>Elements</h4><div class="dz-elements">
            ${[...ELEMENTS, ...(canHtml ? [['html', 'HTML code', 'code', '']] : [])].map(([k, l, ic]) => `<button type="button" class="dz-el" draggable="true" data-drag="el:${k}" data-insert="${k}">${icon(ic, 18)}<span>${l}</span></button>`).join('')}
            </div>
            <h4>Sections</h4><div class="dz-sections">${SECTIONS.map((s) => `<button type="button" class="dz-secitem" draggable="true" data-drag="preset:${s.id}" data-add="preset:${s.id}"><strong>${esc(s.name)}</strong><small>${esc(s.description)}</small></button>`).join('')}</div>
            <h4>Saved sections</h4><p class="muted small dz-help">Linked: change the section once and every page using it follows. Right-click a link to make it a copy.</p><div class="dz-sections">${(saved || []).map((s) => `<button type="button" class="dz-secitem" draggable="true" data-drag="lib:${s.id}" data-add="lib:${s.id}"><strong>${esc(s.name)}</strong>${s.description ? `<small>${esc(s.description)}</small>` : ''}</button>`).join('') || '<p class="muted small">Select a frame and choose "Save as section" to reuse it on other pages.</p>'}</div>`;
    }
    const insertPane = root.querySelector('[data-pane="insert"]');
    insertPane.addEventListener('click', (e) => {
        const t = e.target;
        const el = t.closest('[data-insert]');
        if (el) {
            insertKind(el.dataset.insert);
            return;
        }
        const add = t.closest('[data-add]');
        if (add)
            insertPayload(add.dataset.add, null);
    });
    insertPane.addEventListener('dragstart', (e) => {
        const d = e.target.closest('[data-drag]');
        if (!d || !e.dataTransfer)
            return;
        e.dataTransfer.setData('application/x-penrook-insert', d.dataset.drag);
        e.dataTransfer.effectAllowed = 'copy';
    });
    /** Nodes for an Insert payload: "el:text", "preset:hero-center", "lib:12". */
    function payloadNodes(payload) {
        const [type, ref] = payload.split(':');
        if (type === 'el')
            return [makeNode(ref)];
        if (type === 'preset') {
            const s = SECTIONS.find((x) => x.id === ref);
            return s ? [s.build()] : [];
        }
        if (type === 'lib') {
            const it = saved.find((x) => String(x.id) === ref);
            return it ? [{ ...makeNode('component'), ref: it.id, name: it.name }] : [];
        }
        return [];
    }
    /** Where new layers go: into the selected frame, or after the selected layer. */
    function insertionPoint() {
        const n = store.first;
        if (!n)
            return { parentId: 'root', index: -1, at: null };
        if (n.type === 'frame' && !n.locked)
            return { parentId: n.id, index: -1, at: null };
        const p = parentOf(store.root, n.id);
        return { parentId: p.id, index: (p.children || []).findIndex((c) => c.id === n.id) + 1, at: null };
    }
    function insertNodes(nodes, where) {
        if (!nodes.length)
            return;
        const w = where ?? insertionPoint();
        const bp = store.bp;
        store.change((d) => {
            const p = find(d.root, w.parentId) ?? d.root;
            const free = effLayout(mergedStyle(p, bp), bp) === 'free';
            nodes.forEach((n, i) => {
                if (free)
                    setStyle(n, 'desktop', { x: Math.round((w.at?.x ?? 24) + i * 16), y: Math.round((w.at?.y ?? 24) + i * 16) });
                insertNode(p, n, w.index < 0 ? -1 : w.index + i);
            });
            delete p.open;
        });
        store.select(nodes.map((n) => n.id));
        canvas.reveal(nodes[0].id);
    }
    function insertKind(k) { insertNodes([makeNode(k)], null); if (k === 'image')
        void pickImageFor(store.first?.id ?? ''); }
    function insertPayload(payload, where) {
        insertNodes(payloadNodes(payload), where);
    }
    /** A link address for selected text: a web address, mailto:, tel:, a site path or #anchor (as the server allows). */
    async function askLink(current) {
        let value = current;
        const ok = (v) => !/[\s"'<>\\]/.test(v) && /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i.test(v);
        const v = await modal({
            title: current ? 'Edit link' : 'Add link',
            body: `<div class="form"><div class="field"><label>Link address</label><input data-href value="${esc(current)}" placeholder="https://… or /p/about" spellcheck="false">
                <small class="help" data-href-help>A web address, an email (mailto:…), a phone number (tel:…), a page on this site (/p/…) or #anchor.</small></div></div>`,
            actions: [{ label: 'Cancel', value: 'cancel', class: 'ghost' }, { label: current ? 'Save link' : 'Add link', value: 'save' }],
            onOpen: (dlg) => {
                const i = dlg.querySelector('[data-href]');
                i?.addEventListener('input', () => { value = i.value.trim(); });
                i?.select();
            },
        });
        if (v !== 'save' || !value)
            return null;
        if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(value))
            value = 'https://' + value; // example.com
        if (!ok(value)) {
            toast('That link address is not allowed.', 'error');
            return null;
        }
        return value;
    }
    async function pickImageFor(id) {
        const n = store.node(id);
        if (!n || n.type !== 'image')
            return;
        const m = await pickMedia({ type: 'image' });
        if (!m)
            return;
        store.change((d) => { const x = find(d.root, id); if (x) {
            x.src = m.url;
            if (!x.alt && m.alt)
                x.alt = m.alt;
        } });
        inspector.render();
    }
    // ---- document settings (nothing selected) ----
    function docPanel(el) {
        const u = uid('doc');
        if (kind === 'page') {
            el.innerHTML = `<div class="dz-sec dz-doc"><h4>${icon('pages', 15)} Page</h4>
                <div class="dz-field"><label for="${u}t">Title</label><input id="${u}t" data-doc="title" value="${esc(page.title)}" placeholder="Page title"></div>
                <div class="dz-field"><label for="${u}s">Address</label><div class="prefixed"><span>/p/</span><input id="${u}s" data-doc="slug" value="${esc(page.slug)}" placeholder="from the title" ${page.is_system ? 'readonly' : ''}></div></div>
                <div class="dz-field"><label for="${u}st">Status</label><select id="${u}st" data-doc="status"><option value="published">Published</option><option value="draft" ${page.status === 'draft' ? 'selected' : ''}>Draft</option></select></div>
                <label class="check-row"><input type="checkbox" data-doc="show_in_menu" ${page.show_in_menu ? 'checked' : ''}> Show in the site menu</label>
                <div class="dz-field"><label>Layout</label><div class="dz-seg wide"><button type="button" data-doc-layout="theme" class="${page.layout === 'theme' ? 'on' : ''}">Inside the theme</button><button type="button" data-doc-layout="canvas" class="${page.layout === 'canvas' ? 'on' : ''}">Full canvas</button></div>
                    <small class="help">${page.layout === 'theme' ? 'The theme\'s header, menu and footer go around your design.' : 'Your design is the whole page: add your own header and footer.'}</small></div>
                <div class="dz-field"><label for="${u}m">Description for search engines</label><textarea id="${u}m" data-doc="meta_description" rows="3" maxlength="320">${esc(page.meta_description)}</textarea></div>
                <button type="button" class="btn ghost small" data-select-root>${icon('frame', 15)} Page width and background</button></div>`;
        }
        else {
            el.innerHTML = `<div class="dz-sec dz-doc"><h4>${icon(kind, 15)} ${kind === 'section' ? 'Section' : 'Layout'}</h4>
                <div class="dz-field"><label for="${u}n">Name</label><input id="${u}n" data-doc="name" value="${esc(lib.name)}" placeholder="Name"></div>
                <div class="dz-field"><label for="${u}d">Description</label><input id="${u}d" data-doc="description" value="${esc(lib.description)}" placeholder="What it is for"></div>
                ${kind === 'layout' ? `<div class="dz-field"><label>For pages</label><div class="dz-seg wide"><button type="button" data-doc-layout="theme" class="${lib.layout === 'theme' ? 'on' : ''}">Inside the theme</button><button type="button" data-doc-layout="canvas" class="${lib.layout === 'canvas' ? 'on' : ''}">Full canvas</button></div></div>` : ''}
                <p class="help">${kind === 'section' ? 'Everything inside the page frame is inserted when this section is used.' : 'New pages can start from this layout.'}</p>
                <button type="button" class="btn ghost small" data-select-root>${icon('frame', 15)} Frame width and background</button></div>`;
        }
        el.querySelector('[data-select-root]')?.addEventListener('click', () => store.select(['root']));
        el.querySelectorAll('[data-doc-layout]').forEach((b) => b.addEventListener('click', () => {
            if (kind === 'page')
                page.layout = b.dataset.docLayout;
            else
                lib.layout = b.dataset.docLayout;
            metaDirty = true;
            header();
            canvas.render();
            inspector.render();
        }));
        el.querySelectorAll('[data-doc]').forEach((input) => {
            const onChange = () => {
                const k = input.dataset.doc;
                const v = input.type === 'checkbox' ? input.checked : input.value;
                if (kind === 'page')
                    page[k] = v;
                else
                    lib[k] = v;
                metaDirty = true;
                header();
                keepDraft();
            };
            input.addEventListener('input', onChange);
            input.addEventListener('change', onChange);
        });
    }
    // ---- commands ----
    const sel = () => store.selected.filter((n) => n.id !== 'root');
    function command(name) {
        const bp = store.bp;
        const ids = sel().map((n) => n.id);
        switch (name) {
            case 'undo':
                store.undo();
                inspector.render();
                return;
            case 'redo':
                store.redo();
                inspector.render();
                return;
            case 'zoom-in':
                canvas.zoomIn();
                return;
            case 'draw':
                if (canvas.isDrawing)
                    canvas.cancelDraw();
                else
                    canvas.startDraw();
                return;
            case 'rulers':
                rulers.toggle();
                syncRulerButton();
                return;
            case 'zoom-out':
                canvas.zoomOut();
                return;
            case 'fit':
                canvas.fitZoom();
                return;
            case 'delete':
                if (!ids.length)
                    return;
                store.change((d) => ids.forEach((id) => removeNode(d.root, id)));
                return;
            case 'duplicate': {
                if (!ids.length)
                    return;
                const copies = [];
                store.change((d) => ids.forEach((id) => {
                    const n = find(d.root, id);
                    const p = parentOf(d.root, id);
                    if (!n || !p?.children)
                        return;
                    const c = cloneNode(n);
                    if (effLayout(mergedStyle(p, bp), bp) === 'free')
                        setStyle(c, bp, { x: (mergedStyle(n, bp).x ?? 0) + 16, y: (mergedStyle(n, bp).y ?? 0) + 16 });
                    insertNode(p, c, p.children.findIndex((x) => x.id === id) + 1);
                    copies.push(c.id);
                }));
                store.select(copies);
                return;
            }
            case 'wrap': {
                if (!ids.length)
                    return;
                const p0 = parentOf(store.root, ids[0]);
                if (!p0)
                    return;
                const same = ids.filter((id) => parentOf(store.root, id)?.id === p0.id);
                const frameNode = makeNode('frame');
                frameNode.style = { gap: 16 };
                store.change((d) => {
                    const p = find(d.root, p0.id);
                    const kids = p.children || [];
                    const idx = Math.min(...same.map((id) => kids.findIndex((c) => c.id === id)));
                    const free = effLayout(mergedStyle(p, bp), bp) === 'free';
                    const moved = kids.filter((c) => same.includes(c.id));
                    if (free) {
                        const xs = moved.map((c) => mergedStyle(c, bp).x ?? 0), ys = moved.map((c) => mergedStyle(c, bp).y ?? 0);
                        setStyle(frameNode, 'desktop', { x: Math.min(...xs), y: Math.min(...ys), w: 'hug' });
                    }
                    p.children = kids.filter((c) => !same.includes(c.id));
                    moved.forEach((c) => { for (const k of ['style', 'tablet', 'phone'])
                        if (c[k]) {
                            delete c[k].x;
                            delete c[k].y;
                        } c.style = c.style || {}; });
                    frameNode.children = moved;
                    insertNode(p, frameNode, idx);
                });
                store.select([frameNode.id]);
                return;
            }
            case 'unwrap': {
                const n = store.first;
                if (!n || n.type !== 'frame' || n.id === 'root')
                    return;
                const id = n.id;
                const kidIds = (n.children || []).map((c) => c.id);
                store.change((d) => {
                    const p = parentOf(d.root, id);
                    const f = find(d.root, id);
                    if (!p?.children || !f)
                        return;
                    const i = p.children.findIndex((c) => c.id === id);
                    p.children.splice(i, 1, ...(f.children || []));
                });
                store.select(kidIds);
                return;
            }
            case 'up':
            case 'down': {
                const n = sel()[0];
                if (!n)
                    return;
                store.change((d) => {
                    const p = parentOf(d.root, n.id);
                    if (!p?.children)
                        return;
                    const i = p.children.findIndex((c) => c.id === n.id);
                    const j = name === 'up' ? i - 1 : i + 1;
                    if (j < 0 || j >= p.children.length)
                        return;
                    [p.children[i], p.children[j]] = [p.children[j], p.children[i]];
                }, 'move:' + n.id);
                return;
            }
            case 'parent': {
                const n = store.first;
                if (!n)
                    return;
                const p = parentOf(store.root, n.id);
                store.select(p ? [p.id] : []);
                return;
            }
            case 'child': {
                const n = store.first;
                if (n?.type === 'frame' && n.children?.length)
                    store.select([n.children[0].id]);
                else if (n && (n.type === 'text' || n.type === 'button'))
                    canvas.startEdit(n.id);
                return;
            }
            case 'hide':
                store.change((d) => ids.forEach((id) => { const x = find(d.root, id); if (x)
                    setStyle(x, bp, { show: false }); }));
                return;
            case 'copy':
            case 'cut': {
                const nodes = sel();
                if (!nodes.length)
                    return;
                const json = JSON.stringify({ penrook: 'design-layers', nodes });
                try {
                    localStorage.setItem(CLIP_KEY, json);
                }
                catch { /* full */ }
                void navigator.clipboard?.writeText(json).catch(() => { });
                if (name === 'cut')
                    command('delete');
                else
                    toast(`${nodes.length} layer${nodes.length > 1 ? 's' : ''} copied`);
                return;
            }
            case 'paste':
                void paste();
                return;
            case 'copy-style': {
                const n = store.first;
                if (!n)
                    return;
                try {
                    localStorage.setItem(CLIP_KEY + '-style', JSON.stringify({ style: n.style, tablet: n.tablet, phone: n.phone }));
                }
                catch { /* full */ }
                toast('Style copied');
                return;
            }
            case 'paste-style': {
                let st = null;
                try {
                    st = JSON.parse(localStorage.getItem(CLIP_KEY + '-style') || 'null');
                }
                catch { /* none */ }
                if (!st)
                    return;
                store.change((d) => ids.forEach((id) => {
                    const x = find(d.root, id);
                    if (!x)
                        return;
                    const keep = { x: x.style.x, y: x.style.y };
                    x.style = { ...JSON.parse(JSON.stringify(st.style || {})), ...(keep.x != null ? keep : {}) };
                    if (st.tablet)
                        x.tablet = JSON.parse(JSON.stringify(st.tablet));
                    else
                        delete x.tablet;
                    if (st.phone)
                        x.phone = JSON.parse(JSON.stringify(st.phone));
                    else
                        delete x.phone;
                }));
                return;
            }
            case 'save-section':
                void saveAsSection();
                return;
            case 'align-left':
            case 'align-hcenter':
            case 'align-right':
            case 'align-top':
            case 'align-vcenter':
            case 'align-bottom':
            case 'dist-h':
            case 'dist-v':
                align(name);
                return;
            case 'unlink': {
                const n = store.first;
                if (!n || n.type !== 'component')
                    return;
                const section = components[n.ref ?? 0];
                const id = n.id;
                store.change((d) => {
                    const p = parentOf(d.root, id);
                    const x = find(d.root, id);
                    if (!p?.children || !x)
                        return;
                    const copy = { id, type: 'frame', style: x.style, children: (section?.root.children || []).map(cloneNode) };
                    if (x.tablet)
                        copy.tablet = x.tablet;
                    if (x.phone)
                        copy.phone = x.phone;
                    if (x.name)
                        copy.name = x.name;
                    p.children[p.children.findIndex((c) => c.id === id)] = copy;
                });
                toast('Unlinked: this is now a copy you can change here');
                return;
            }
            case 'edit-section': {
                const n = store.first;
                if (n?.type === 'component' && n.ref)
                    openUrl(`/dashboard/design/section/${n.ref}`, 'tab');
                return;
            }
            case 'edit': {
                const n = store.first;
                if (n)
                    canvas.startEdit(n.id);
                return;
            }
        }
    }
    /**
     * Align layers in a free frame: one layer to its frame, several to the box around them; or space three or more
     * evenly (equal gaps) across or down. Positions are set at the current screen size.
     */
    function align(how) {
        const nodes = sel();
        if (!nodes.length)
            return;
        const parent = parentOf(store.root, nodes[0].id);
        const bp = store.bp;
        if (!parent || effLayout(mergedStyle(parent, bp), bp) !== 'free' || nodes.some((n) => parentOf(store.root, n.id)?.id !== parent.id)) {
            toast('Align works for layers placed freely in the same frame.', 'info');
            return;
        }
        const boxes = nodes.map((n) => { const s = mergedStyle(n, bp); const m = inspector.measure(n.id); return { id: n.id, x: s.x ?? 0, y: s.y ?? 0, w: m.w, h: m.h }; });
        const frame = inspector.measure(parent.id);
        const one = boxes.length === 1;
        const left = one ? 0 : Math.min(...boxes.map((b) => b.x)), top = one ? 0 : Math.min(...boxes.map((b) => b.y));
        const right = one ? frame.w : Math.max(...boxes.map((b) => b.x + b.w)), bottom = one ? frame.h : Math.max(...boxes.map((b) => b.y + b.h));
        const pos = {};
        if (how.startsWith('dist-')) {
            if (boxes.length < 3)
                return;
            const across = how === 'dist-h';
            const sorted = [...boxes].sort((a, b) => across ? a.x - b.x : a.y - b.y);
            const total = sorted.reduce((t, b) => t + (across ? b.w : b.h), 0);
            const gap = ((across ? right - left : bottom - top) - total) / (sorted.length - 1);
            let at = across ? left : top;
            for (const b of sorted) {
                pos[b.id] = across ? { x: Math.round(at) } : { y: Math.round(at) };
                at += (across ? b.w : b.h) + gap;
            }
        }
        else {
            for (const b of boxes) {
                pos[b.id] = how === 'align-left' ? { x: left } : how === 'align-right' ? { x: right - b.w } : how === 'align-hcenter' ? { x: (left + right - b.w) / 2 }
                    : how === 'align-top' ? { y: top } : how === 'align-bottom' ? { y: bottom - b.h } : { y: (top + bottom - b.h) / 2 };
            }
        }
        store.change((d) => {
            for (const [id, p] of Object.entries(pos)) {
                const x = find(d.root, id);
                if (x)
                    setStyle(x, bp, Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Math.round(v)])));
            }
        });
        inspector.render();
    }
    async function paste() {
        let text = '';
        try {
            text = await navigator.clipboard.readText();
        }
        catch { /* not allowed */ }
        if (!text.includes('"design-layers"')) {
            try {
                text = localStorage.getItem(CLIP_KEY) || '';
            }
            catch {
                text = '';
            }
        }
        let data = null;
        try {
            data = JSON.parse(text);
        }
        catch { /* not ours */ }
        if (data?.penrook !== 'design-layers' || !Array.isArray(data.nodes)) {
            toast('Nothing to paste', 'info');
            return;
        }
        insertNodes(data.nodes.map(cloneNode), null);
    }
    async function saveAsSection() {
        const nodes = sel();
        if (!nodes.length) {
            toast('Select the layers to save first', 'info');
            return;
        }
        let name = nodes.length === 1 ? label(nodes[0]) : 'Section';
        const v = await modal({
            title: 'Save as section',
            body: `<div class="form"><div class="field"><label>Name</label><input data-name value="${esc(name)}" maxlength="120"></div><p class="muted small">Saved sections appear under Insert in every design, and in Design, Sections.</p></div>`,
            actions: [{ label: 'Cancel', value: 'cancel', class: 'ghost' }, { label: 'Save section', value: 'save' }],
            onOpen: (dlg) => { const i = dlg.querySelector('[data-name]'); i?.addEventListener('input', () => { name = i.value; }); i?.select(); },
        });
        if (v !== 'save' || !name.trim())
            return;
        const sectionDesign = { version: 1, root: { id: 'root', type: 'frame', style: {}, children: nodes.map((n) => {
                    const c = cloneNode(n);
                    for (const k of ['style', 'tablet', 'phone'])
                        if (c[k]) {
                            delete c[k].x;
                            delete c[k].y;
                        }
                    return c;
                }) } };
        try {
            await api('/design/library', { method: 'POST', body: { kind: 'section', name: name.trim(), design: sectionDesign } });
            toast('Section saved');
            await loadSections();
            emit('changed:design-library');
        }
        catch (err) {
            showError(err);
        }
    }
    function menuFor() {
        const nodes = sel();
        const n = store.first;
        const items = [];
        if (n && (n.type === 'text' || n.type === 'button'))
            items.push({ label: 'Edit text', icon: 'pen', hint: 'Enter', action: () => command('edit') });
        if (n && n.type === 'image')
            items.push({ label: 'Choose image…', icon: 'image', action: () => void pickImageFor(n.id) });
        if (n?.type === 'component')
            items.push({ label: 'Edit section', icon: 'pen', action: () => command('edit-section') }, { label: 'Unlink, keep a copy', icon: 'unlink', action: () => command('unlink') });
        if (n && n.id !== 'root')
            items.push({ label: 'Select parent', icon: 'arrow-up', hint: 'Esc', action: () => command('parent') });
        if (nodes.length) {
            items.push('sep', { label: 'Copy', icon: 'copy', hint: 'Ctrl+C', action: () => command('copy') }, { label: 'Cut', hint: 'Ctrl+X', action: () => command('cut') }, { label: 'Paste', hint: 'Ctrl+V', action: () => command('paste') }, { label: 'Duplicate', hint: 'Ctrl+D', action: () => command('duplicate') }, 'sep', { label: 'Copy style', action: () => command('copy-style') }, { label: 'Paste style', action: () => command('paste-style') }, 'sep', { label: 'Wrap in frame', icon: 'frame', hint: 'Ctrl+G', action: () => command('wrap') }, ...(n?.type === 'frame' ? [{ label: 'Remove frame, keep contents', hint: 'Ctrl+Shift+G', action: () => command('unwrap') }] : []), { label: 'Move up', icon: 'arrow-up', action: () => command('up') }, { label: 'Move down', icon: 'arrow-down', action: () => command('down') }, { label: `Hide on ${store.bp === 'desktop' ? 'all screens' : store.bp + 's'}`, icon: 'eye-off', action: () => command('hide') }, 'sep', { label: 'Save as section…', icon: 'section', action: () => command('save-section') }, 'sep', { label: nodes.length > 1 ? `Delete ${nodes.length} layers` : 'Delete', icon: 'trash', hint: 'Del', danger: true, action: () => command('delete') });
        }
        else {
            items.push({ label: 'Paste', icon: 'copy', hint: 'Ctrl+V', action: () => command('paste') });
        }
        return items;
    }
    // A section saved here or in another tab: links show its new version.
    const offLib = on('changed:design-library', () => { void loadSections().then(() => { canvas.render(); inspector.render(); if (!root.querySelector('[data-pane="insert"]').hidden)
        void drawInsert(); }); });
    const offMenu = contextMenu(layers.el, '.dz-layer', (row) => {
        const id = row.dataset.id;
        if (!store.selection.includes(id))
            store.select([id]);
        return menuFor();
    });
    // ---- keyboard ----
    function onKey(e) {
        const t = e.target;
        if (t?.closest?.('input, textarea, select, [contenteditable]') || canvas.isEditing)
            return;
        const mod = e.ctrlKey || e.metaKey;
        const k = e.key.toLowerCase();
        const bp = store.bp;
        const run = (name) => { e.preventDefault(); e.stopPropagation(); command(name); };
        if (mod && k === 'z')
            return run(e.shiftKey ? 'redo' : 'undo');
        if (mod && k === 'y')
            return run('redo');
        if (mod && k === 's') {
            e.preventDefault();
            void save();
            return;
        }
        if (mod && k === 'c')
            return run('copy');
        if (mod && k === 'x')
            return run('cut');
        if (mod && k === 'v')
            return run('paste');
        if (mod && k === 'd')
            return run('duplicate');
        if (mod && k === 'g')
            return run(e.shiftKey ? 'unwrap' : 'wrap');
        if (mod && (k === '=' || k === '+'))
            return run('zoom-in');
        if (mod && k === '-')
            return run('zoom-out');
        if (mod && k === '0')
            return run('fit');
        if (e.altKey && !mod) {
            const alignKeys = { a: 'align-left', d: 'align-right', h: 'align-hcenter', w: 'align-top', s: 'align-bottom', v: 'align-vcenter' };
            const code = e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : k;
            if (alignKeys[code])
                return run(alignKeys[code]);
        }
        if (mod || e.altKey)
            return;
        if (k === 'delete' || k === 'backspace')
            return run('delete');
        if (k === 'escape')
            return run('parent');
        if (k === 'enter')
            return run('child');
        if (k.startsWith('arrow')) {
            const n = sel()[0];
            if (!n)
                return;
            e.preventDefault();
            if (parentOf(store.root, n.id) && effLayout(mergedStyle(parentOf(store.root, n.id), bp), bp) === 'free') {
                const step = e.shiftKey ? 10 : 1;
                const dx = k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0;
                const dy = k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0;
                const ids = sel().map((x) => x.id);
                store.change((d) => ids.forEach((id) => {
                    const x = find(d.root, id);
                    if (!x)
                        return;
                    const s = mergedStyle(x, bp);
                    setStyle(x, bp, { x: (s.x ?? 0) + dx, y: (s.y ?? 0) + dy });
                }), 'nudge');
            }
            else
                command(k === 'arrowup' || k === 'arrowleft' ? 'up' : 'down');
            return;
        }
        if (k === 'r' && e.shiftKey) {
            e.preventDefault();
            command('rulers');
            return;
        }
        if (k === 'r') {
            e.preventDefault();
            command('draw');
            return;
        }
        const map = { f: 'frame', t: 'text', h: 'heading', i: 'image', b: 'button' };
        if (map[k]) {
            e.preventDefault();
            insertKind(map[k]);
        }
    }
    root.addEventListener('keydown', onKey);
    // ---- save / preview ----
    async function save() {
        canvas.endEdit(true);
        const payload = JSON.parse(JSON.stringify(store.design));
        try {
            if (kind === 'page') {
                if (!page.title.trim()) {
                    toast('Give the page a title (click an empty part of the canvas for page settings).', 'error');
                    store.select([]);
                    return false;
                }
                const body = { title: page.title, slug: page.slug, status: page.status, show_in_menu: page.show_in_menu, meta_description: page.meta_description, layout: page.layout, design: payload };
                const r = docId ? await api(`/pages/${docId}`, { method: 'PUT', body }) : await api('/pages', { method: 'POST', body });
                if (!docId) {
                    docId = r.page.id;
                    page.id = r.page.id;
                    host.replaceUrl(`/dashboard/design/page/${docId}`);
                }
                page.slug = r.page.slug;
                toast(r.message);
                emit('changed:pages');
            }
            else {
                if (!lib.name.trim()) {
                    toast('Give it a name first.', 'error');
                    store.select([]);
                    return false;
                }
                if (kind === 'layout')
                    payload.layout = lib.layout;
                const body = { kind, name: lib.name, description: lib.description, design: payload };
                const r = docId ? await api(`/design/library/${docId}`, { method: 'PUT', body }) : await api('/design/library', { method: 'POST', body });
                if (!docId) {
                    docId = r.item.id;
                    host.replaceUrl(`/dashboard/design/${kind}/${docId}`);
                }
                toast(r.message);
            }
            store.dirty = false;
            clearDraft();
            metaDirty = false;
            wasDirty = false;
            header();
            inspector.render();
            emit('changed:design-library');
            return true;
        }
        catch (err) {
            showError(err);
            return false;
        }
    }
    async function preview() {
        if (kind === 'page') {
            if ((dirty() || !docId) && !(await save()))
                return;
            window.open(`/preview/page/${docId}`, '_blank', 'noopener');
            return;
        }
        const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(docName())}</title>
            <style>html,body{margin:0}body{font:16px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#111;background:#fff}</style></head>
            <body>${renderDesign(store.design, { layout: lib.layout, components })}</body></html>`;
        const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
        window.open(url, '_blank');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    if (kind === 'page' && isNew)
        store.select([]);
    canvas.focus();
    void boot;
    return () => {
        offStore();
        offLib();
        offMenu();
        offSplits.forEach((f) => f());
        canvas.destroy();
        rulers.destroy();
        root.removeEventListener('keydown', onKey);
        root.classList.remove('dz-host');
    };
}
/** Ask before deleting a library item (used by the Design library). */
export async function confirmDelete(name) {
    return confirmDialog(`Delete "${name}"? Pages that used it keep their copy.`, { confirm: 'Delete', danger: true });
}

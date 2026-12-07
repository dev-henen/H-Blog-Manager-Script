/* Appearance: themes (preview, activate, install .penrook/.zip, export, AI builder) and plugins. */
import { api, upload, html, raw, esc, toast, showError, confirmDialog, modal, download, boot, can, $, target, ApiError, skeleton } from '../ui.js';
import type { ViewContext } from '../ui.js';
import { icon } from '../icons.js';
import { mountMenus } from './menus-panel.js';

interface Theme {
    slug: string; name: string; version: string; author: string; description: string;
    screenshot: string | null; active: boolean; protected: boolean; features: string[]; legacy: boolean;
    /** Enabled features this theme has no pages for. */
    missing_features?: string[];
}
interface PluginField { key: string; label: string; type: 'text' | 'url' | 'email' | 'textarea' | 'secret' | 'bool' | 'select'; help: string; options: string[]; max: number }
interface Plugin {
    slug: string; name: string; description: string; version: string; author: string; enabled: boolean;
    settings: PluginField[]; values: Record<string, string | boolean>;
}
interface InstallResult { message: string; warnings?: string[] }

export async function render(root: HTMLElement, { host }: ViewContext): Promise<void> {
    host.setHeader('Appearance', `<label class="btn ghost">${icon('upload', 16)} Install theme<input type="file" accept=".penrook,.zip" hidden data-upload></label>`);
    root.innerHTML = `
        <section class="panel ai-box">
            <div>
                <h2>${icon('sparkles', 20)} Build a theme with AI</h2>
                <p>Describe the look you want to any AI assistant. It returns one <code>.penrook</code> file that you import here.</p>
                <ol class="steps">
                    <li><button class="btn small" data-kit>${icon('download', 16)} Download the theme kit</button> (a single file with everything the AI needs)</li>
                    <li>Give it to your AI with a request such as <em>“Make a minimalist dark theme for a photography blog, with big images and a serif font.”</em></li>
                    <li>Import the <code>.penrook</code> file it returns, or paste its text below. Penrook checks every template before installing.</li>
                </ol>
            </div>
            <details class="paste">
                <summary>Paste .penrook text</summary>
                <textarea rows="8" data-paste placeholder="PENROOK-THEME 1&#10;name: …&#10;@@@ FILE templates/base.twig @@@ …"></textarea>
                <button class="btn small" data-install-paste>Install pasted theme</button>
            </details>
        </section>
        <h2 class="section-title">Themes</h2>
        <div class="theme-grid" data-themes>${skeleton('cards', 4)}</div>
        <h2 class="section-title">Menus</h2>
        <div class="panel" data-menus></div>
        ${can('manage_plugins') ? '<h2 class="section-title">Plugins</h2><div class="panel" data-plugins></div>' : ''}
        <p class="muted small">Building a theme by hand? Read docs/themes.md in the Penrook folder, and pack it with <code>php engines/php/bin/penrook theme:pack themes/your-theme</code>.</p>`;

    mountMenus($(root, '[data-menus]'));
    const grid = $(root, '[data-themes]');
    async function loadThemes(): Promise<void> {
        try {
            const { items } = await api<{ items: Theme[] }>('/themes');
            // Themes made for the current site type first (declared by the theme or recommended by the type).
            // Themes with pages for every feature the site uses first.
            const suits = (t: Theme): boolean => (boot.features || []).length > 0 && !(t.missing_features || []).length;
            items.sort((x, y) => (Number(y.active) - Number(x.active)) || (Number(suits(y)) - Number(suits(x))));
            grid.innerHTML = items.map((t) => html`<article class="theme-card ${t.active ? 'active' : ''}">
                <div class="theme-shot">${t.screenshot ? html`<img src="${t.screenshot}" alt="" loading="lazy">` : html`<span>${t.name}</span>`}</div>
                <div class="theme-body">
                    <h3>${t.name} ${t.active ? html`<span class="badge green">active</span>` : ''} ${t.legacy ? html`<span class="badge">converted</span>` : ''} ${suits(t) && !t.active ? html`<span class="badge blue" title="Has pages for every feature this site uses">fits your site</span>` : ''}</h3>
                    <p class="muted small">${t.description || ''} ${t.version ? html`· v${t.version}` : ''}</p>
                    ${(t.missing_features || []).length ? html`<p class="small warn-note">${raw(icon('layers', 14))} No pages for ${(t.missing_features || []).join(', ')}: the Default theme's pages are used.</p>` : ''}
                    <div class="row-actions">
                        ${t.active ? '' : html`<button class="btn small" data-activate="${t.slug}">Activate</button>`}
                        <a class="btn ghost small" href="${boot.site.url}/?preview_theme=${t.slug}" target="_blank" rel="noopener">Preview</a>
                        <button class="btn ghost small" data-export="${t.slug}" title="Download as .penrook">Export</button>
                        ${t.active || t.protected ? '' : html`<button class="btn ghost small danger" data-delete="${t.slug}">Delete</button>`}
                    </div>
                </div></article>`.value).join('');
        } catch (err) { showError(err); }
    }

    function report(res: InstallResult): void {
        toast(res.message);
        (res.warnings || []).slice(0, 5).forEach((w) => toast(w, 'info', 7000));
        loadThemes();
    }
    async function showLintErrors(err: unknown): Promise<void> {
        if (!(err instanceof ApiError) || !Object.keys(err.errors).length) { showError(err); return; }
        const list = Object.entries(err.errors).map(([where, msg]) => `${where}: ${msg}`).join('\n');
        await modal({
            title: 'The theme has template errors',
            body: html`<p>${err.message}</p><pre class="code-block">${list}</pre>`,
            actions: [{ label: 'Copy errors', value: 'copy', class: 'ghost' }, { label: 'OK', value: 'ok' }],
        }).then((v) => { if (v === 'copy') navigator.clipboard.writeText(list).then(() => toast('Copied. Paste them back to your AI to fix.')); });
    }

    const uploadInput = $<HTMLInputElement>(host.actions, '[data-upload]');
    uploadInput.addEventListener('change', async () => {
        const file = uploadInput.files?.[0];
        uploadInput.value = '';
        if (!file) return;
        const fd = new FormData();
        fd.append('theme', file);
        try { report(await upload<InstallResult>('/themes', fd)); } catch (err) { showLintErrors(err); }
    });
    const paste = $<HTMLTextAreaElement>(root, '[data-paste]');
    $(root, '[data-install-paste]').addEventListener('click', async () => {
        const text = paste.value;
        if (!text.trim()) { toast('Paste the .penrook text first', 'error'); return; }
        try { report(await api<InstallResult>('/themes', { method: 'POST', body: { bundle: text } })); paste.value = ''; } catch (err) { showLintErrors(err); }
    });
    $(root, '[data-kit]').addEventListener('click', () => download('/themes/ai-kit', 'penrook-theme-kit.md').catch(showError));
    grid.addEventListener('click', async (e) => {
        const act = target(e).closest<HTMLElement>('[data-activate]');
        const exp = target(e).closest<HTMLElement>('[data-export]');
        const del = target(e).closest<HTMLElement>('[data-delete]');
        try {
            if (act) { await api(`/themes/${act.dataset.activate}/activate`, { method: 'POST' }); toast('Theme activated'); loadThemes(); }
            if (exp) await download(`/themes/${exp.dataset.export}/export`, `${exp.dataset.export}.penrook`);
            if (del && await confirmDialog(`Delete the theme "${del.dataset.delete}"?`, { confirm: 'Delete', danger: true })) {
                await api(`/themes/${del.dataset.delete}`, { method: 'DELETE' }); toast('Theme deleted'); loadThemes();
            }
        } catch (err) { showError(err); }
    });
    loadThemes();

    const pluginsBox = root.querySelector<HTMLElement>('[data-plugins]');
    if (pluginsBox) {
        let plugins: Plugin[] = [];
        const loadPlugins = async () => {
            try {
                const { items } = await api<{ items: Plugin[] }>('/plugins');
                plugins = items;
                pluginsBox.innerHTML = items.length ? items.map((p) => html`<div class="plugin-row">
                    <div><strong>${p.name}</strong> <small class="muted">${p.version ? 'v' + p.version : ''} ${p.author ? '· ' + p.author : ''}</small><p class="muted small">${p.description}</p></div>
                    ${p.settings.length ? html`<button type="button" class="btn ghost small" data-plugin-settings="${p.slug}">${raw(icon('settings', 16))} Settings</button>` : ''}
                    <label class="switch"><input type="checkbox" data-plugin="${p.slug}" ${p.enabled ? 'checked' : ''}><span></span><span class="sr">Enable ${p.name}</span></label></div>`.value).join('')
                    : '<p class="muted">No plugins installed. Put plugins in the <code>plugins/</code> folder (see docs/plugins.md).</p>';
            } catch (err) { showError(err); }
        };
        pluginsBox.addEventListener('change', async (e) => {
            const c = target(e).closest<HTMLInputElement>('[data-plugin]');
            if (!c) return;
            try { const r = await api<{ message: string }>(`/plugins/${c.dataset.plugin}`, { method: 'POST', body: { enabled: c.checked } }); toast(r.message); } catch (err) { c.checked = !c.checked; showError(err); }
        });
        pluginsBox.addEventListener('click', (e) => {
            const b = target(e).closest<HTMLElement>('[data-plugin-settings]');
            const p = b && plugins.find((x) => x.slug === b.dataset.pluginSettings);
            if (p) editPluginSettings(p, loadPlugins);
        });
        loadPlugins();
    }
}

/** The settings form a plugin declares in plugin.json "settings". */
async function editPluginSettings(p: Plugin, reload: () => void): Promise<void> {
    const values: Record<string, string | boolean> = { ...p.values };
    const input = (f: PluginField) => {
        const v = values[f.key];
        const attrs = html`name="${f.key}" id="pf-${f.key}" maxlength="${f.max}"`;
        switch (f.type) {
            case 'bool': return html`<label class="check-row"><input type="checkbox" name="${f.key}" ${v ? 'checked' : ''}> ${f.label}</label>`;
            case 'textarea': return html`<textarea ${attrs} rows="4">${String(v ?? '')}</textarea>`;
            case 'select': return html`<select name="${f.key}" id="pf-${f.key}">${f.options.map((o) => html`<option value="${o}" ${o === v ? 'selected' : ''}>${o}</option>`)}</select>`;
            default: return html`<input ${attrs} type="${f.type === 'secret' ? 'password' : f.type}" value="${String(v ?? '')}" autocomplete="off">`;
        }
    };
    const v = await modal({
        title: `${p.name} settings`,
        body: html`<div class="form" data-f>${p.settings.map((f) => html`<div class="field">
            ${f.type === 'bool' ? '' : html`<label for="pf-${f.key}">${f.label}</label>`}${input(f)}
            ${f.help ? html`<p class="muted small">${f.help}</p>` : ''}</div>`)}</div>`,
        actions: [{ label: 'Cancel', value: 'cancel', class: 'ghost' }, { label: 'Save', value: 'save' }],
        onOpen: (dlg) => {
            const track = (e: Event) => {
                const el = e.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
                if (el.name) values[el.name] = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el.value;
            };
            $(dlg, '[data-f]').addEventListener('input', track);
            $(dlg, '[data-f]').addEventListener('change', track);
        },
    });
    if (v !== 'save') return;
    try {
        const r = await api<{ message: string }>(`/plugins/${p.slug}/settings`, { method: 'POST', body: values });
        toast(r.message); reload();
    } catch (err) { showError(err); }
}

export { esc };

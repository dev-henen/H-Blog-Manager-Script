/* Settings: tabbed form generated from a field list. */
import { api, html, esc, toast, showError, formData, modal } from '../ui.js';
import { setHeader } from '../app.js';

const TABS = {
    general: { label: 'General', fields: [
        ['site.name', 'Site name', 'text'],
        ['site.description', 'Tagline', 'text'],
        ['site.url', 'Site address', 'url', 'Leave empty to detect it automatically. Set it if you use a CDN or proxy.'],
        ['site.logo', 'Logo URL', 'text', 'Optional. Upload an image in Media and paste its URL here.'],
        ['site.language', 'Language code', 'text', 'For example en, fr, es. Used in the <html lang> attribute.'],
        ['site.timezone', 'Timezone', 'timezone'],
        ['site.date_format', 'Date format', 'text', 'PHP date format, e.g. "M j, Y" → Jan 5, 2026; "j F Y" → 5 January 2026.'],
        ['site.posts_per_page', 'Posts per page', 'number'],
        ['site.cookie_notice', 'Show the cookie notice', 'bool'],
    ] },
    social: { label: 'Social links', custom: 'social' },
    email: { label: 'Email', fields: [
        ['mail.transport', 'Send email with', 'select', 'SMTP is more reliable. Most hosts and services (Gmail, Brevo, Mailgun, SES…) provide SMTP details.', { mail: "PHP mail() (server's default)", smtp: 'SMTP server' }],
        ['mail.from_address', 'From address', 'email', 'Use an address on your own domain to avoid spam folders.'],
        ['mail.from_name', 'From name', 'text'],
        ['mail.smtp_host', 'SMTP host', 'text', '', null, 'smtp'],
        ['mail.smtp_port', 'SMTP port', 'number', 'Usually 587 (TLS) or 465 (SSL).', null, 'smtp'],
        ['mail.smtp_encryption', 'Encryption', 'select', '', { tls: 'TLS (STARTTLS)', ssl: 'SSL', none: 'None' }, 'smtp'],
        ['mail.smtp_user', 'SMTP username', 'text', '', null, 'smtp'],
        ['mail.smtp_pass', 'SMTP password', 'password', 'Stored on your server; never shown again.', null, 'smtp'],
        ['newsletter.enabled', 'Allow newsletter sign-ups', 'bool'],
        ['newsletter.batch_size', 'Emails per batch', 'number', 'How many queued emails are sent per background run (about once a minute).'],
    ], extra: 'test-email' },
    seo: { label: 'SEO & code', fields: [
        ['seo.noindex', 'Hide the site from search engines', 'bool', 'Adds noindex and blocks crawlers in robots.txt. Useful while you build the site.'],
        ['seo.head_code', 'Code before </head>', 'code', 'Analytics, verification tags, custom CSS. Added to every theme page.'],
        ['seo.footer_code', 'Code before </body>', 'code', 'Chat widgets, extra scripts.'],
    ] },
    content: { label: 'Content & media', fields: [
        ['media.max_image_mb', 'Max image size (MB)', 'number'],
        ['media.max_video_mb', 'Max video/audio size (MB)', 'number', 'The server limit also applies (see System).'],
        ['media.optimize', 'Optimise images on upload', 'bool', 'Fixes phone photo rotation, removes hidden metadata such as GPS location, and shrinks the file.'],
        ['media.max_width', 'Maximum image width (px)', 'number', 'Larger images are scaled down. 2400 suits full-width photos on high-resolution screens.'],
        ['media.quality', 'Image quality (40–100)', 'number', '82 is visually lossless for photos at a much smaller size.'],
        ['media.webp', 'Convert JPEG and PNG to WebP when smaller', 'bool', 'WebP works in every current browser and is usually 25–35% smaller.'],
    ], extra: 'image-engine' },
    advanced: { label: 'Advanced', fields: [
        ['cache.page_ttl', 'Page cache (seconds)', 'number', 'Public pages are cached as HTML for this long. 0 turns caching off. Saving content clears the cache automatically.'],
        ['api.enabled', 'Public JSON API (/api/v1)', 'bool', 'Read-only access to published content for apps and other front ends.'],
        ['site.maintenance', 'Maintenance mode', 'bool', 'Visitors see a "back soon" page. Logged-in users still see the site.'],
        ['site.maintenance_message', 'Maintenance message', 'text'],
        ['updates.mode', 'Updates', 'select', 'Auto installs new releases by itself; Manual shows them in System; Paused never checks.', { manual: 'Manual: notify me', auto: 'Automatic', paused: 'Paused' }],
        ['updates.repo', 'Update source (GitHub owner/repo)', 'text', 'Change only if you run a fork.'],
        ['updates.prerelease', 'Include pre-releases', 'bool'],
    ], extra: 'cron' },
};

/** "What kind of site is this?" — switches the site type (fields, labels, starter pages). */
async function siteTypePicker(root, before) {
    const box = document.createElement('section');
    box.className = 'panel site-types';
    box.innerHTML = '<div class="loading">Loading site types…</div>';
    before.before(box);
    let data;
    try { data = await api('/site-types'); } catch (err) { box.remove(); showError(err); return; }
    const draw = () => {
        const cur = data.items.find((t) => t.slug === data.current);
        box.innerHTML = html`<h3>Site type${cur ? html`: <span class="type-current">${cur.icon} ${cur.name}</span>` : ''}</h3>
            <p class="muted small">Adds fields that suit your content (for example prep time for recipes, price for real estate) and renames posts in the dashboard. Switching never deletes data: fields from other types are kept and come back if you switch again.</p>
            <div class="type-grid" role="radiogroup" aria-label="Site type">${data.items.map((t) => html`<button type="button" role="radio" aria-checked="${t.slug === data.current}" class="type-card ${t.slug === data.current ? 'on' : ''}" data-type="${t.slug}">
                <span class="type-icon" aria-hidden="true">${t.icon}</span><strong>${t.name}</strong>
                <small class="muted">${t.description}</small>
                ${t.fields.length ? html`<small class="type-fields">${t.fields.slice(0, 4).join(' · ')}${t.fields.length > 4 ? ' …' : ''}</small>` : ''}
            </button>`)}</div>`.value;
    };
    draw();
    box.addEventListener('click', async (e) => {
        const card = e.target.closest('[data-type]');
        if (!card || card.dataset.type === data.current) return;
        const t = data.items.find((x) => x.slug === card.dataset.type);
        const choice = await modal({
            title: `Switch to ${t.name}?`,
            body: html`<p>${t.description}</p><p class="muted small">The dashboard will reload. Starter pages that don't exist yet can be added for you (you can edit or delete them later).</p>`,
            actions: [{ label: 'Cancel', value: 'cancel', class: 'ghost' }, { label: 'Switch only', value: 'switch', class: 'ghost' }, { label: 'Switch and add pages', value: 'pages' }],
        });
        if (choice !== 'switch' && choice !== 'pages') return;
        try {
            const r = await api('/site-types/apply', { method: 'POST', body: { type: t.slug, create_pages: choice === 'pages' } });
            toast(r.message);
            setTimeout(() => location.reload(), 900); // labels and fields come from the boot payload
        } catch (err) { showError(err); }
    });
}

export async function render(root, { params }) {
    setHeader('Settings');
    const tab = TABS[params[0]] ? params[0] : 'general';
    root.innerHTML = `
        <nav class="tabs" aria-label="Settings sections">${Object.entries(TABS).map(([k, t]) => `<a href="/dashboard/settings/${k}" data-nav class="${k === tab ? 'on' : ''}">${t.label}</a>`).join('')}</nav>
        <form class="panel form settings-form" data-form novalidate><div class="loading">Loading…</div></form>`;
    const form = root.querySelector('[data-form]');
    let data;
    try { data = await api('/settings'); } catch (err) { showError(err); return; }
    const s = data.settings;
    const def = TABS[tab];

    if (def.custom === 'social') {
        const links = (s['social.links'] || []).slice();
        const draw = () => {
            form.innerHTML = `<p class="muted">Shown in your theme's header and footer. Names like facebook, x, instagram, youtube, linkedin, github and tiktok get matching icons.</p>
                <div data-links>${links.map((l, i) => html`<div class="social-row"><input data-i="${i}" data-k="name" value="${l.name}" placeholder="network (e.g. instagram)"><input data-i="${i}" data-k="url" value="${l.url}" placeholder="https://…"><button type="button" class="icon-btn" data-rm="${i}" aria-label="Remove">✕</button></div>`.value).join('')}</div>
                <div class="row-actions"><button type="button" class="btn ghost" data-add>Add link</button><button class="btn" type="submit">Save</button></div>`;
        };
        draw();
        form.addEventListener('input', (e) => { const el = e.target.closest('[data-i]'); if (el) links[el.dataset.i][el.dataset.k] = el.value; });
        form.addEventListener('click', (e) => {
            if (e.target.closest('[data-add]')) { links.push({ name: '', url: '' }); draw(); }
            const rm = e.target.closest('[data-rm]'); if (rm) { links.splice(Number(rm.dataset.rm), 1); draw(); }
        });
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            try { await api('/settings', { method: 'PUT', body: { 'social.links': links.filter((l) => l.name && l.url) } }); toast('Social links saved'); } catch (err) { showError(err, form); }
        });
        return;
    }

    form.innerHTML = def.fields.map(([key, label, type, help, options, group]) => {
        const id = 'f-' + key.replace(/\./g, '-');
        const value = s[key];
        const helpHtml = help ? `<small class="help">${esc(help)}</small>` : '';
        const attrs = group ? ` data-group="${group}"` : '';
        let input;
        switch (type) {
            case 'bool': return `<div class="field"${attrs}><label class="check-row"><input type="checkbox" id="${id}" name="${key}" ${value ? 'checked' : ''}> ${esc(label)}</label>${helpHtml}</div>`;
            case 'select': input = `<select id="${id}" name="${key}">${Object.entries(options).map(([v, l]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`; break;
            case 'timezone': input = `<input id="${id}" name="${key}" list="tz-list" value="${esc(value)}"><datalist id="tz-list">${data.timezones.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>`; break;
            case 'code': input = `<textarea id="${id}" name="${key}" rows="6" class="mono" spellcheck="false">${esc(value)}</textarea>`; break;
            case 'number': input = `<input id="${id}" name="${key}" type="number" value="${esc(value)}">`; break;
            case 'password': input = `<input id="${id}" name="${key}" type="password" value="${esc(value)}" autocomplete="new-password">`; break;
            default: input = `<input id="${id}" name="${key}" type="${type === 'url' ? 'url' : type === 'email' ? 'email' : 'text'}" value="${esc(value ?? '')}">`;
        }
        return `<div class="field"${attrs}><label for="${id}">${esc(label)}</label>${input}${helpHtml}</div>`;
    }).join('') + `<div class="row-actions"><button class="btn" type="submit">Save changes</button>${def.extra === 'test-email' ? '<button type="button" class="btn ghost" data-test>Send a test email</button>' : ''}</div>`
        + (def.extra === 'image-engine' ? html`<div class="callout">${data.image_engine
            ? html`Images are processed with <strong>${data.image_engine === 'gd' ? 'GD' : 'Imagick'}</strong>${data.webp ? '' : ' (this server cannot write WebP, so images keep their format)'}.`
            : html`<strong>Image optimisation is unavailable:</strong> this server has neither the GD nor the Imagick PHP extension. Uploads are stored as they are. Ask your host to enable GD.`}</div>`.value : '')
        + (def.extra === 'cron' ? html`<div class="callout"><strong>Background jobs.</strong> Scheduled posts and newsletters are sent automatically while people use the site. For exact timing, add a cron job that runs every 5 minutes:
            <pre class="code-block">curl -s ${data.cron_url} > /dev/null</pre>or on the command line: <code>php engines/php/bin/penrook cron</code></div>`.value : '');

    if (tab === 'general') siteTypePicker(root, form);

    const syncGroups = () => {
        const smtp = form.querySelector('[name="mail.transport"]')?.value === 'smtp';
        form.querySelectorAll('[data-group="smtp"]').forEach((el) => { el.hidden = !smtp; });
    };
    form.addEventListener('change', syncGroups); syncGroups();

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        try { const r = await api('/settings', { method: 'PUT', body: formData(form) }); toast(r.message); } catch (err) { showError(err, form); }
    });
    form.querySelector('[data-test]')?.addEventListener('click', async () => {
        try { await api('/settings', { method: 'PUT', body: formData(form) }); const r = await api('/settings/test-email', { method: 'POST', body: {} }); toast(r.message); } catch (err) { showError(err); }
    });
}

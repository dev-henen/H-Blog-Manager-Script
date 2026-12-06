/* Settings: tabbed form generated from a field list. */
import { api, html, raw, esc, toast, showError, formData, modal, $, field, target } from '../ui.js';
import { setHeader } from '../app.js';
import { icon } from '../icons.js';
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
            ['mail.smtp_host', 'SMTP host', 'text', '', null, 'mail.transport=smtp'],
            ['mail.smtp_port', 'SMTP port', 'number', 'Usually 587 (TLS) or 465 (SSL).', null, 'mail.transport=smtp'],
            ['mail.smtp_encryption', 'Encryption', 'select', '', { tls: 'TLS (STARTTLS)', ssl: 'SSL', none: 'None' }, 'mail.transport=smtp'],
            ['mail.smtp_user', 'SMTP username', 'text', '', null, 'mail.transport=smtp'],
            ['mail.smtp_pass', 'SMTP password', 'password', 'Stored on your server; never shown again.', null, 'mail.transport=smtp'],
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
    storage: { label: 'Storage & CDN', fields: [
            ['storage.driver', 'Store new uploads in', 'select', 'Files uploaded earlier stay where they are and keep working.', {
                    local: 'This server (uploads/ folder)',
                    s3: 'S3-compatible: AWS S3, Cloudflare R2, Google Cloud Storage, Backblaze B2, DigitalOcean Spaces, Wasabi…',
                    cloudinary: 'Cloudinary',
                    bunny: 'Bunny Storage (bunny.net)',
                    azure: 'Azure Blob Storage',
                }],
            ['storage.s3_provider', 'Provider', 'select', 'Fills in the endpoint and options below; replace the <placeholders>.', {
                    aws: 'Amazon S3', r2: 'Cloudflare R2', gcs: 'Google Cloud Storage (HMAC keys)', b2: 'Backblaze B2',
                    spaces: 'DigitalOcean Spaces', wasabi: 'Wasabi', linode: 'Akamai / Linode Object Storage', scaleway: 'Scaleway',
                    oracle: 'Oracle Cloud (S3 compatibility)', other: 'Other (MinIO, SeaweedFS, Garage, Ceph…)',
                }, 'storage.driver=s3'],
            ['storage.s3_endpoint', 'Endpoint', 'url', 'The S3 API address from your provider.', null, 'storage.driver=s3'],
            ['storage.s3_region', 'Region', 'text', 'For example us-east-1. Use "auto" for Cloudflare R2.', null, 'storage.driver=s3'],
            ['storage.s3_bucket', 'Bucket', 'text', '', null, 'storage.driver=s3'],
            ['storage.s3_key', 'Access key ID', 'text', '', null, 'storage.driver=s3'],
            ['storage.s3_secret', 'Secret access key', 'password', 'Stored on your server; never shown again.', null, 'storage.driver=s3'],
            ['storage.s3_prefix', 'Folder inside the bucket', 'text', 'Optional, for example "media". Lets several sites share one bucket.', null, 'storage.driver=s3'],
            ['storage.s3_public_url', 'Public URL', 'url', 'The address visitors load files from: a custom domain or CDN in front of the bucket (e.g. https://media.example.com) or R2\'s public bucket URL. Leave empty to use the endpoint.', null, 'storage.driver=s3'],
            ['storage.s3_path_style', 'Use path-style URLs', 'bool', 'Needed for MinIO and some self-hosted servers (endpoint/bucket/file instead of bucket.endpoint/file).', null, 'storage.driver=s3'],
            ['storage.s3_acl_public', 'Mark each file as public (ACL)', 'bool', 'For AWS S3 buckets with ACLs, Spaces and Wasabi. Not for R2 or B2: make the bucket public instead.', null, 'storage.driver=s3'],
            ['storage.cloudinary_cloud', 'Cloud name', 'text', 'In your Cloudinary console under Dashboard → Product environment.', null, 'storage.driver=cloudinary'],
            ['storage.cloudinary_key', 'API key', 'text', '', null, 'storage.driver=cloudinary'],
            ['storage.cloudinary_secret', 'API secret', 'password', 'Stored on your server; never shown again.', null, 'storage.driver=cloudinary'],
            ['storage.cloudinary_folder', 'Folder', 'text', 'Optional, for example "my-site".', null, 'storage.driver=cloudinary'],
            ['storage.bunny_zone', 'Storage zone name', 'text', 'bunny.net → Storage → your zone.', null, 'storage.driver=bunny'],
            ['storage.bunny_key', 'Storage zone password', 'password', 'Storage zone → FTP & API Access → Password (not your account API key).', null, 'storage.driver=bunny'],
            ['storage.bunny_region', 'Main storage region', 'select', '', { '': 'Falkenstein (DE)', ny: 'New York', la: 'Los Angeles', sg: 'Singapore', syd: 'Sydney', uk: 'London', se: 'Stockholm', br: 'São Paulo', jh: 'Johannesburg' }, 'storage.driver=bunny'],
            ['storage.bunny_public_url', 'Pull zone URL', 'url', 'The pull zone connected to this storage zone, e.g. https://my-site.b-cdn.net or your custom hostname.', null, 'storage.driver=bunny'],
            ['storage.bunny_prefix', 'Folder', 'text', 'Optional.', null, 'storage.driver=bunny'],
            ['storage.azure_account', 'Storage account name', 'text', '', null, 'storage.driver=azure'],
            ['storage.azure_key', 'Access key', 'password', 'Storage account → Security + networking → Access keys.', null, 'storage.driver=azure'],
            ['storage.azure_container', 'Container', 'text', 'Set its access level to "Blob (anonymous read access for blobs only)", or put Azure CDN / Front Door in front and fill in the public URL.', null, 'storage.driver=azure'],
            ['storage.azure_public_url', 'Public URL', 'url', 'Optional custom domain or CDN, e.g. https://media.example.com.', null, 'storage.driver=azure'],
            ['storage.azure_prefix', 'Folder', 'text', 'Optional.', null, 'storage.driver=azure'],
            ['storage.azure_endpoint', 'Blob endpoint', 'url', 'Leave empty for https://<account>.blob.core.windows.net. Set for Azure Government/China or the Azurite emulator.', null, 'storage.driver=azure'],
            ['storage.keep_local', 'Also keep a copy on this server', 'bool', 'Uses disk space, but keeps "Download media (.zip)" backups complete.', null, 'storage.driver=s3|cloudinary|bunny|azure'],
            ['delivery.provider', 'Serve images from this server through', 'select', 'Rewrites links to files in uploads/ on the public site and API. Your content is not changed, so you can switch any time.', {
                    none: 'Nothing: serve directly',
                    cdn: 'A CDN pull zone (Cloudflare, BunnyCDN, KeyCDN, CloudFront…)',
                    cloudflare: 'Cloudflare Image Resizing (site proxied by Cloudflare)',
                    cloudinary: 'Cloudinary (fetch)',
                    imgix: 'imgix',
                    imagekit: 'ImageKit',
                }],
            ['delivery.base_url', 'CDN or service URL', 'url', 'CDN: https://cdn.example.com, set up to pull from this site. imgix: https://<source>.imgix.net with a Web Folder source pointing at this site\'s /uploads/. ImageKit: https://ik.imagekit.io/<id> with this site\'s /uploads/ as origin.', null, 'delivery.provider=cdn|imgix|imagekit'],
            ['delivery.cloudinary_cloud', 'Cloudinary cloud name', 'text', 'Turn on "Fetched URL" delivery in Cloudinary and allow this site\'s domain. Images get automatic format and quality.', null, 'delivery.provider=cloudinary'],
        ], extra: 'storage-test' },
    advanced: { label: 'Advanced', fields: [
            ['cache.page_ttl', 'Page cache (seconds)', 'number', 'Public pages are cached as HTML for this long. 0 turns caching off. Saving content clears the cache automatically.'],
            ['site.render_mode', 'How visitors see the site', 'select', 'App-style: the first page comes from the server (good for search engines); after that the browser renders pages itself with the theme’s templates, so moving around the site is faster. Headless: Penrook only manages content and serves it through the API; your own app (React, Vue, Svelte, Next.js…) renders the site. Sign-in and newsletter pages keep working.', {
                    server: 'Penrook renders pages with the active theme',
                    client: 'App-style: the browser renders pages with the active theme',
                    headless: 'Headless: my own front end renders the site',
                }],
            ['site.frontend_url', 'Front-end address', 'url', 'Visitors who open a page here are sent to the same path on this address. Leave empty to show a short notice instead.', null, 'site.render_mode=headless'],
            ['api.enabled', 'Public JSON API (/api/v1)', 'bool', 'Read-only access to published content for apps and other front ends.'],
            ['api.cors_origins', 'Sites allowed to call the API from a browser', 'text', 'Leave empty to allow any site. Otherwise list origins separated by commas, e.g. https://app.example.com, http://localhost:3000.'],
            ['site.maintenance', 'Maintenance mode', 'bool', 'Visitors see a "back soon" page. Logged-in users still see the site.'],
            ['site.maintenance_message', 'Maintenance message', 'text'],
            ['updates.mode', 'Updates', 'select', 'Auto installs new releases by itself; Manual shows them in System; Paused never checks.', { manual: 'Manual: notify me', auto: 'Automatic', paused: 'Paused' }],
            ['updates.repo', 'Update source (GitHub owner/repo)', 'text', 'Change only if you run a fork.'],
            ['updates.prerelease', 'Include pre-releases', 'bool'],
        ], extra: 'cron' },
};
/** "What kind of site is this?" — switches the site type (fields, labels, starter pages). */
async function siteTypePicker(before) {
    const box = document.createElement('section');
    box.className = 'panel site-types';
    box.innerHTML = '<div class="loading">Loading site types…</div>';
    before.before(box);
    let data;
    try {
        data = await api('/site-types');
    }
    catch (err) {
        box.remove();
        showError(err);
        return;
    }
    const draw = () => {
        const cur = data.items.find((t) => t.slug === data.current);
        box.innerHTML = html `<h3>Site type${cur ? html `: <span class="type-current">${raw(icon(cur.icon, 18))} ${cur.name}</span>` : ''}</h3>
            <p class="muted small">Adds fields that suit your content (for example prep time for recipes, price for real estate) and renames posts in the dashboard. Switching never deletes data: fields from other types are kept and come back if you switch again.</p>
            <div class="type-grid" role="radiogroup" aria-label="Site type">${data.items.map((t) => html `<button type="button" role="radio" aria-checked="${t.slug === data.current}" class="type-card ${t.slug === data.current ? 'on' : ''}" data-type="${t.slug}">
                <span class="type-icon" aria-hidden="true">${raw(icon(t.icon, 22))}</span><strong>${t.name}</strong>
                <small class="muted">${t.description}</small>
                ${t.fields.length ? html `<small class="type-fields">${t.fields.slice(0, 4).join(' · ')}${t.fields.length > 4 ? ' …' : ''}</small>` : ''}
            </button>`)}</div>`.value;
    };
    draw();
    box.addEventListener('click', async (e) => {
        const card = target(e).closest('[data-type]');
        if (!card || card.dataset.type === data.current)
            return;
        const t = data.items.find((x) => x.slug === card.dataset.type);
        if (!t)
            return;
        const choice = await modal({
            title: `Switch to ${t.name}?`,
            body: html `<p>${t.description}</p><p class="muted small">The dashboard will reload. Starter pages that don't exist yet can be added for you (you can edit or delete them later).</p>`,
            actions: [{ label: 'Cancel', value: 'cancel', class: 'ghost' }, { label: 'Switch only', value: 'switch', class: 'ghost' }, { label: 'Switch and add pages', value: 'pages' }],
        });
        if (choice !== 'switch' && choice !== 'pages')
            return;
        try {
            const r = await api('/site-types/apply', { method: 'POST', body: { type: t.slug, create_pages: choice === 'pages' } });
            toast(r.message);
            setTimeout(() => location.reload(), 900); // labels and fields come from the boot payload
        }
        catch (err) {
            showError(err);
        }
    });
}
export async function render(root, { params }) {
    setHeader('Settings');
    const tab = params[0] && TABS[params[0]] ? params[0] : 'general';
    root.innerHTML = `
        <nav class="tabs" aria-label="Settings sections">${Object.entries(TABS).map(([k, t]) => `<a href="/dashboard/settings/${k}" data-nav class="${k === tab ? 'on' : ''}">${t.label}</a>`).join('')}</nav>
        <form class="panel form settings-form" data-form novalidate><div class="loading">Loading…</div></form>`;
    const form = $(root, '[data-form]');
    let data;
    try {
        data = await api('/settings');
    }
    catch (err) {
        showError(err);
        return;
    }
    const s = data.settings;
    const def = TABS[tab];
    if (def.custom === 'social') {
        const links = (s['social.links'] || []).slice();
        const draw = () => {
            form.innerHTML = `<p class="muted">Shown in your theme's header and footer. Names like facebook, x, instagram, youtube, linkedin, github and tiktok get matching icons.</p>
                <div data-links>${links.map((l, i) => html `<div class="social-row"><input data-i="${i}" data-k="name" value="${l.name}" placeholder="network (e.g. instagram)"><input data-i="${i}" data-k="url" value="${l.url}" placeholder="https://…"><button type="button" class="icon-btn" data-rm="${i}" aria-label="Remove">${raw(icon('close', 16))}</button></div>`.value).join('')}</div>
                <div class="row-actions"><button type="button" class="btn ghost" data-add>Add link</button><button class="btn" type="submit">Save</button></div>`;
        };
        draw();
        form.addEventListener('input', (e) => {
            const el = target(e).closest('[data-i]');
            if (el && (el.dataset.k === 'name' || el.dataset.k === 'url'))
                links[Number(el.dataset.i)][el.dataset.k] = el.value;
        });
        form.addEventListener('click', (e) => {
            if (target(e).closest('[data-add]')) {
                links.push({ name: '', url: '' });
                draw();
            }
            const rm = target(e).closest('[data-rm]');
            if (rm) {
                links.splice(Number(rm.dataset.rm), 1);
                draw();
            }
        });
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                await api('/settings', { method: 'PUT', body: { 'social.links': links.filter((l) => l.name && l.url) } });
                toast('Social links saved');
            }
            catch (err) {
                showError(err, form);
            }
        });
        return;
    }
    form.innerHTML = (def.fields || []).map(([key, label, type, help, options, group]) => {
        const id = 'f-' + key.replace(/\./g, '-');
        const value = s[key];
        const helpHtml = help ? `<small class="help">${esc(help)}</small>` : '';
        const attrs = group ? ` data-group="${group}"` : '';
        let input;
        switch (type) {
            case 'bool': return `<div class="field"${attrs}><label class="check-row"><input type="checkbox" id="${id}" name="${key}" ${value ? 'checked' : ''}> ${esc(label)}</label>${helpHtml}</div>`;
            case 'select':
                input = `<select id="${id}" name="${key}">${Object.entries(options || {}).map(([v, l]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
                break;
            case 'timezone':
                input = `<input id="${id}" name="${key}" list="tz-list" value="${esc(value)}"><datalist id="tz-list">${data.timezones.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>`;
                break;
            case 'code':
                input = `<textarea id="${id}" name="${key}" rows="6" class="mono" spellcheck="false">${esc(value)}</textarea>`;
                break;
            case 'number':
                input = `<input id="${id}" name="${key}" type="number" value="${esc(value)}">`;
                break;
            case 'password':
                input = `<input id="${id}" name="${key}" type="password" value="${esc(value)}" autocomplete="new-password">`;
                break;
            default: input = `<input id="${id}" name="${key}" type="${type === 'url' ? 'url' : type === 'email' ? 'email' : 'text'}" value="${esc(value ?? '')}">`;
        }
        return `<div class="field"${attrs}><label for="${id}">${esc(label)}</label>${input}${helpHtml}</div>`;
    }).join('') + `<div class="row-actions"><button class="btn" type="submit">Save changes</button>${def.extra === 'test-email' ? '<button type="button" class="btn ghost" data-test>Send a test email</button>' : ''}${def.extra === 'storage-test' ? '<button type="button" class="btn ghost" data-test-storage>Test storage</button>' : ''}</div>`
        + (def.extra === 'image-engine' ? html `<div class="callout">${data.image_engine
            ? html `Images are processed with <strong>${data.image_engine === 'gd' ? 'GD' : 'Imagick'}</strong>${data.webp ? '' : ' (this server cannot write WebP, so images keep their format)'}.`
            : html `<strong>Image optimisation is unavailable:</strong> this server has neither the GD nor the Imagick PHP extension. Uploads are stored as they are. Ask your host to enable GD.`}</div>`.value : '')
        + (def.extra === 'cron' ? html `<div class="callout"><strong>Background jobs.</strong> Scheduled posts and newsletters are sent automatically while people use the site. For exact timing, add a cron job that runs every 5 minutes:
            <pre class="code-block">curl -s ${data.cron_url} > /dev/null</pre>or on the command line: <code>php engines/php/bin/penrook cron</code></div>`.value : '');
    if (tab === 'general')
        siteTypePicker(form);
    // S3-compatible provider presets: [endpoint, region, path-style].
    const S3_PRESETS = {
        aws: ['https://s3.us-east-1.amazonaws.com', 'us-east-1', false],
        r2: ['https://<account-id>.r2.cloudflarestorage.com', 'auto', true],
        gcs: ['https://storage.googleapis.com', 'auto', true],
        b2: ['https://s3.us-west-004.backblazeb2.com', 'us-west-004', false],
        spaces: ['https://nyc3.digitaloceanspaces.com', 'nyc3', false],
        wasabi: ['https://s3.us-east-1.wasabisys.com', 'us-east-1', false],
        linode: ['https://us-east-1.linodeobjects.com', 'us-east-1', false],
        scaleway: ['https://s3.fr-par.scw.cloud', 'fr-par', false],
        oracle: ['https://<namespace>.compat.objectstorage.<region>.oraclecloud.com', '<region>', true],
        other: [null, null, true],
    };
    const provider = form.querySelector('[name="storage.s3_provider"]');
    provider?.addEventListener('change', () => {
        const preset = S3_PRESETS[provider.value];
        if (!preset)
            return;
        const [endpoint, region, pathStyle] = preset;
        if (endpoint !== null)
            field(form, 'storage.s3_endpoint').value = endpoint;
        if (region !== null)
            field(form, 'storage.s3_region').value = region;
        field(form, 'storage.s3_path_style').checked = pathStyle;
    });
    // Fields shown only for some values of another field: data-group="key=value1|value2".
    const syncGroups = () => {
        form.querySelectorAll('[data-group]').forEach((el) => {
            const [key, values = ''] = (el.dataset.group || '').split('=');
            const current = form.querySelector(`[name="${CSS.escape(key)}"]`)?.value ?? '';
            el.hidden = !values.split('|').includes(current);
        });
    };
    form.addEventListener('change', syncGroups);
    syncGroups();
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            const r = await api('/settings', { method: 'PUT', body: formData(form) });
            toast(r.message);
        }
        catch (err) {
            showError(err, form);
        }
    });
    const storageTest = form.querySelector('[data-test-storage]');
    storageTest?.addEventListener('click', async () => {
        const b = storageTest;
        b.disabled = true;
        b.textContent = 'Testing…';
        try {
            toast((await api('/settings/storage/test', { method: 'POST', body: formData(form) })).message);
        }
        catch (err) {
            showError(err, form);
        }
        finally {
            b.disabled = false;
            b.textContent = 'Test storage';
        }
    });
    form.querySelector('[data-test]')?.addEventListener('click', async () => {
        try {
            await api('/settings', { method: 'PUT', body: formData(form) });
            const r = await api('/settings/test-email', { method: 'POST', body: {} });
            toast(r.message);
        }
        catch (err) {
            showError(err);
        }
    });
}

/* My account: profile, password, email change (with code), signed-in devices. */
import { api, html, esc, toast, showError, timeAgo, fmtDate, formData, boot, $, field, target, skeleton } from '../ui.js';
import type { ViewContext } from '../ui.js';
import { icon } from '../icons.js';

interface Session { id: number; device: string | null; ip: string; current: boolean; last_seen_at: string; created_at: string }
type Msg = { message: string };

export async function render(root: HTMLElement, { host }: ViewContext): Promise<void> {
    host.setHeader('My account');
    const u = boot.user;
    root.innerHTML = `
        <div class="cols-2">
            <form class="panel form" data-profile>
                <h3>Profile</h3>
                <div class="field"><label>Name</label><input name="name" value="${esc(u.name)}"></div>
                <div class="field"><label>Short bio <small>(themes may show it under your posts)</small></label><textarea name="bio" rows="3">${esc(u.bio || '')}</textarea></div>
                <div class="field"><label>Avatar URL</label><input name="avatar" value="${esc(u.avatar || '')}"></div>
                <button class="btn">${icon('check', 16)} Save profile</button>
            </form>
            <form class="panel form" data-password>
                <h3>Password</h3>
                <div class="field"><label>Current password</label><input name="current_password" type="password" autocomplete="current-password"></div>
                <div class="field"><label>New password</label><input name="new_password" type="password" autocomplete="new-password"><small class="help">At least 8 characters, mixing letters with numbers or symbols. Other devices are signed out.</small></div>
                <button class="btn">${icon('check', 16)} Change password</button>
            </form>
            <form class="panel form" data-email>
                <h3>Email address</h3>
                <p class="muted">Currently <strong data-current-email>${esc(u.email)}</strong>.</p>
                <div data-step1>
                    <div class="field"><label>New email</label><input name="email" type="email"></div>
                    <div class="field"><label>Confirm with your password</label><input name="password" type="password" autocomplete="current-password"></div>
                    <button class="btn">Send confirmation code</button>
                </div>
                <div data-step2 hidden>
                    <div class="field"><label>6-digit code from the new inbox</label><input name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></div>
                    <button class="btn">Confirm new email</button>
                </div>
            </form>
            <section class="panel">
                <header class="panel-head"><h3>Signed-in devices</h3><button class="btn ghost small" data-others>Sign out other devices</button></header>
                <ul class="list" data-sessions><li>${skeleton('rows', 2)}</li></ul>
            </section>
        </div>`;

    const profileForm = $<HTMLFormElement>(root, '[data-profile]');
    profileForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try { const r = await api<Msg & { user: Record<string, unknown> }>('/account/profile', { method: 'PUT', body: formData(profileForm) }); Object.assign(boot.user, r.user); toast(r.message); } catch (err) { showError(err, profileForm); }
    });
    const passwordForm = $<HTMLFormElement>(root, '[data-password]');
    passwordForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try { const r = await api<Msg>('/account/password', { method: 'POST', body: formData(passwordForm) }); passwordForm.reset(); toast(r.message); loadSessions(); } catch (err) { showError(err, passwordForm); }
    });
    const emailForm = $<HTMLFormElement>(root, '[data-email]');
    const step1 = $(emailForm, '[data-step1]');
    const step2El = $(emailForm, '[data-step2]');
    emailForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const step2 = !step2El.hidden;
        const body = formData(emailForm);
        try {
            if (!step2) {
                const r = await api<Msg>('/account/email', { method: 'POST', body: { email: body.email, password: body.password } });
                toast(r.message);
                step1.hidden = true;
                step2El.hidden = false;
                field(emailForm, 'code').focus();
            } else {
                const r = await api<Msg & { user: { email: string } }>('/account/email/confirm', { method: 'POST', body: { code: body.code } });
                toast(r.message);
                boot.user.email = r.user.email;
                $(emailForm, '[data-current-email]').textContent = r.user.email;
                emailForm.reset();
                step1.hidden = false;
                step2El.hidden = true;
            }
        } catch (err) { showError(err, emailForm); }
    });

    const list = $(root, '[data-sessions]');
    async function loadSessions(): Promise<void> {
        try {
            const { items } = await api<{ items: Session[] }>('/account/sessions');
            list.innerHTML = items.map((s) => html`<li><div><strong>${s.device || 'Unknown device'}</strong> ${s.current ? html`<span class="badge green">this device</span>` : ''}
                <br><small class="muted">${s.ip} · active ${timeAgo(s.last_seen_at)} · signed in ${fmtDate(s.created_at)}</small></div>
                ${s.current ? '' : html`<button class="btn ghost small" data-revoke="${s.id}">Sign out</button>`}</li>`.value).join('');
        } catch (err) { showError(err); }
    }
    list.addEventListener('click', async (e) => {
        const b = target(e).closest<HTMLElement>('[data-revoke]');
        if (!b) return;
        try { const r = await api<Msg>(`/account/sessions/${b.dataset.revoke}`, { method: 'DELETE' }); toast(r.message); loadSessions(); } catch (err) { showError(err); }
    });
    $(root, '[data-others]').addEventListener('click', async () => {
        try { const r = await api<Msg>('/account/sessions/revoke-others', { method: 'POST' }); toast(r.message); loadSessions(); } catch (err) { showError(err); }
    });
    loadSessions();
}

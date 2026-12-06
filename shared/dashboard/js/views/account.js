/* My account: profile, password, email change (with code), signed-in devices. */
import { api, html, esc, toast, showError, timeAgo, fmtDate, formData, boot } from '../ui.js';
import { setHeader } from '../app.js';

export async function render(root) {
    setHeader('My account');
    const u = boot.user;
    root.innerHTML = `
        <div class="cols-2">
            <form class="panel form" data-profile>
                <h3>Profile</h3>
                <div class="field"><label>Name</label><input name="name" value="${esc(u.name)}"></div>
                <div class="field"><label>Short bio <small>(themes may show it under your posts)</small></label><textarea name="bio" rows="3">${esc(u.bio || '')}</textarea></div>
                <div class="field"><label>Avatar URL</label><input name="avatar" value="${esc(u.avatar || '')}"></div>
                <button class="btn">Save profile</button>
            </form>
            <form class="panel form" data-password>
                <h3>Password</h3>
                <div class="field"><label>Current password</label><input name="current_password" type="password" autocomplete="current-password"></div>
                <div class="field"><label>New password</label><input name="new_password" type="password" autocomplete="new-password"><small class="help">At least 8 characters, mixing letters with numbers or symbols. Other devices are signed out.</small></div>
                <button class="btn">Change password</button>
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
                <ul class="list" data-sessions><li class="loading">Loading…</li></ul>
            </section>
        </div>`;

    root.querySelector('[data-profile]').addEventListener('submit', async (e) => {
        e.preventDefault();
        try { const r = await api('/account/profile', { method: 'PUT', body: formData(e.target) }); Object.assign(boot.user, r.user); toast(r.message); } catch (err) { showError(err, e.target); }
    });
    root.querySelector('[data-password]').addEventListener('submit', async (e) => {
        e.preventDefault();
        try { const r = await api('/account/password', { method: 'POST', body: formData(e.target) }); e.target.reset(); toast(r.message); loadSessions(); } catch (err) { showError(err, e.target); }
    });
    const emailForm = root.querySelector('[data-email]');
    emailForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const step2 = !emailForm.querySelector('[data-step2]').hidden;
        const body = formData(emailForm);
        try {
            if (!step2) {
                const r = await api('/account/email', { method: 'POST', body: { email: body.email, password: body.password } });
                toast(r.message);
                emailForm.querySelector('[data-step1]').hidden = true;
                emailForm.querySelector('[data-step2]').hidden = false;
                emailForm.code.focus();
            } else {
                const r = await api('/account/email/confirm', { method: 'POST', body: { code: body.code } });
                toast(r.message);
                boot.user.email = r.user.email;
                emailForm.querySelector('[data-current-email]').textContent = r.user.email;
                emailForm.reset();
                emailForm.querySelector('[data-step1]').hidden = false;
                emailForm.querySelector('[data-step2]').hidden = true;
            }
        } catch (err) { showError(err, emailForm); }
    });

    const list = root.querySelector('[data-sessions]');
    async function loadSessions() {
        try {
            const { items } = await api('/account/sessions');
            list.innerHTML = items.map((s) => html`<li><div><strong>${s.device || 'Unknown device'}</strong> ${s.current ? html`<span class="badge green">this device</span>` : ''}
                <br><small class="muted">${s.ip} · active ${timeAgo(s.last_seen_at)} · signed in ${fmtDate(s.created_at)}</small></div>
                ${s.current ? '' : html`<button class="btn ghost small" data-revoke="${s.id}">Sign out</button>`}</li>`.value).join('');
        } catch (err) { showError(err); }
    }
    list.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-revoke]');
        if (!b) return;
        try { const r = await api(`/account/sessions/${b.dataset.revoke}`, { method: 'DELETE' }); toast(r.message); loadSessions(); } catch (err) { showError(err); }
    });
    root.querySelector('[data-others]').addEventListener('click', async () => {
        try { const r = await api('/account/sessions/revoke-others', { method: 'POST' }); toast(r.message); loadSessions(); } catch (err) { showError(err); }
    });
    loadSessions();
}

/* Users & roles (admins only). */
import { api, html, esc, toast, showError, confirmDialog, modal, fmtDate, timeAgo, statusBadge, boot, $, target, copyText } from '../ui.js';
import { icon } from '../icons.js';
import { contextMenu } from '../contextmenu.js';
const ROLES = {
    admin: 'Everything, including settings, users, themes and updates.',
    editor: 'All posts, pages, media, tags and subscribers.',
    author: 'Writes and publishes their own posts and uploads media.',
};
export async function render(root, { host }) {
    host.setHeader('Users', `<button class="btn" data-new>${icon('plus', 16)} Add user</button>`);
    root.innerHTML = `<div class="panel"><table class="table"><thead><tr><th>Name</th><th>Role</th><th>Status</th><th class="num">Posts</th><th class="hide-sm">Last login</th><th></th></tr></thead><tbody data-rows></tbody></table></div>
        <div class="panel"><h3>Roles</h3><dl class="facts">${Object.entries(ROLES).map(([r, d]) => `<dt>${r}</dt><dd>${d}</dd>`).join('')}</dl></div>`;
    const rows = $(root, '[data-rows]');
    let users = [];
    async function load() {
        try {
            users = (await api('/users')).items;
            rows.innerHTML = users.map((u) => html `<tr data-id="${u.id}">
                <td><strong>${u.name}</strong>${u.id === boot.user.id ? html ` <span class="badge">you</span>` : ''}<br><small class="muted">${u.email}</small></td>
                <td>${u.role}</td><td>${statusBadge(u.status)}</td><td class="num">${u.posts}</td>
                <td class="hide-sm">${u.last_login_at ? timeAgo(u.last_login_at) : 'never'}</td>
                <td class="actions"><button class="btn ghost small" data-edit="${u.id}">Edit</button></td></tr>`.value).join('');
        }
        catch (err) {
            showError(err);
        }
    }
    async function edit(user) {
        const isNew = !user;
        const form = user || { name: '', email: '', role: 'author', status: 'active' };
        const values = { name: form.name, email: form.email, role: form.role, status: form.status, password: '' };
        const v = await modal({
            title: isNew ? 'Add user' : `Edit ${form.name}`,
            body: html `<div class="form" data-f>
                <div class="field"><label>Name</label><input name="name" value="${form.name}"></div>
                <div class="field"><label>Email</label><input name="email" type="email" value="${form.email}"></div>
                <div class="field"><label>Role</label><select name="role">${Object.keys(ROLES).map((r) => html `<option value="${r}" ${r === form.role ? 'selected' : ''}>${r}</option>`)}</select></div>
                <div class="field"><label>Status</label><select name="status"><option value="active">active</option><option value="disabled" ${form.status === 'disabled' ? 'selected' : ''}>disabled</option></select></div>
                <div class="field"><label>${isNew ? 'Password' : 'New password'} <small>${isNew ? '' : '(leave empty to keep)'}</small></label><input name="password" type="password" autocomplete="new-password"></div>
            </div>`,
            actions: [
                ...(!user || user.id === boot.user.id ? [] : [{ label: 'Delete', value: 'delete', class: 'ghost danger' }]),
                { label: 'Cancel', value: 'cancel', class: 'ghost' }, { label: isNew ? 'Create' : 'Save', value: 'save' },
            ],
            onOpen: (dlg) => {
                $(dlg, '[data-f]').addEventListener('input', (e) => {
                    const el = e.target;
                    if (el.name)
                        values[el.name] = el.value;
                });
            },
        });
        if (v === 'save') {
            try {
                const r = !user ? await api('/users', { method: 'POST', body: values }) : await api(`/users/${user.id}`, { method: 'PUT', body: values });
                toast(r.message);
                load();
            }
            catch (err) {
                showError(err);
            }
        }
        else if (v === 'delete' && user && await confirmDialog(`Delete ${user.name}? Their posts are kept.`, { confirm: 'Delete', danger: true })) {
            try {
                await api(`/users/${user.id}`, { method: 'DELETE' });
                toast('User deleted');
                load();
            }
            catch (err) {
                showError(err);
            }
        }
    }
    $(host.actions, '[data-new]').addEventListener('click', () => edit(null));
    contextMenu(rows, 'tr[data-id]', (tr) => {
        const u = users.find((x) => String(x.id) === tr.dataset.id);
        if (!u)
            return [];
        const me = u.id === boot.user.id;
        return [
            { label: 'Edit', icon: 'pen', action: () => edit(u) },
            { label: 'Copy email', icon: 'copy', action: () => copyText(u.email, 'Email') },
            ...(me ? [] : [
                'sep',
                { label: u.status === 'disabled' ? 'Enable sign-in' : 'Disable sign-in', icon: u.status === 'disabled' ? 'check' : 'close', action: async () => {
                        try {
                            const r = await api(`/users/${u.id}`, { method: 'PUT', body: { name: u.name, email: u.email, role: u.role, status: u.status === 'disabled' ? 'active' : 'disabled', password: '' } });
                            toast(r.message);
                            load();
                        }
                        catch (err) {
                            showError(err);
                        }
                    } },
                { label: 'Delete user', icon: 'trash', danger: true, action: async () => {
                        if (!(await confirmDialog(`Delete ${u.name}? Their posts are kept.`, { confirm: 'Delete', danger: true })))
                            return;
                        try {
                            await api(`/users/${u.id}`, { method: 'DELETE' });
                            toast('User deleted');
                            load();
                        }
                        catch (err) {
                            showError(err);
                        }
                    } },
            ]),
        ];
    });
    rows.addEventListener('click', (e) => {
        const b = target(e).closest('[data-edit]');
        const u = b && users.find((x) => String(x.id) === b.dataset.edit);
        if (u)
            edit(u);
    });
    load();
}
export { esc, fmtDate };

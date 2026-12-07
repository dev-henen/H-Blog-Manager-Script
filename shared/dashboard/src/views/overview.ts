/* Overview: key numbers, views chart, top posts, recent drafts, quick actions. */
import { api, html, raw, esc, num, short, bytes, fmtDate, timeAgo, showError, can, boot, statusBadge, $, target } from '../ui.js';
import { icon } from '../icons.js';
import type { Cleanup, ViewContext } from '../ui.js';

interface DayViews { day: string; views: number }
interface DayCount { day: string; count: number }
interface Stats {
    totals: Record<string, number>;
    views: DayViews[];
    subscribers: DayCount[];
    top_posts: { slug: string; title: string; views: number }[];
}
interface PostSummary { id: number; title: string; status: string; published_at: string | null; updated_at: string }

let chart: ChartInstance | null = null;

export async function render(root: HTMLElement, { host }: ViewContext): Promise<Cleanup> {
    host.setHeader(`Welcome back, ${boot.user.name.split(' ')[0]}`, can('publish_posts') ? `<a class="btn" href="/dashboard/posts/new" data-open="drawer">${icon('plus', 16)} New post</a>` : '');
    root.innerHTML = `
        <div class="stats" data-stats>${'<div class="stat skeleton"></div>'.repeat(4)}</div>
        <div class="cols-2">
            <section class="panel span-2">
                <header class="panel-head"><h2>Views</h2>
                    <div class="seg" role="group" aria-label="Range"><button data-days="7">7d</button><button data-days="30" class="on">30d</button><button data-days="90">90d</button></div>
                </header>
                <div class="chart-wrap"><canvas data-chart height="260" aria-label="Daily views"></canvas></div>
            </section>
            <section class="panel"><header class="panel-head"><h2>Top posts</h2></header><ol class="ranked" data-top></ol></section>
            <section class="panel"><header class="panel-head"><h2>Drafts &amp; scheduled</h2><a href="/dashboard/posts?status=draft" data-nav>All drafts</a></header><ul class="list" data-drafts></ul></section>
        </div>`;

    async function load(days = 30): Promise<void> {
        try {
            const data = await api<Stats>('/stats', { query: { days } });
            const t = data.totals;
            $(root, '[data-stats]').innerHTML = [
                stat('Published posts', num(t.published), `${num(t.drafts)} drafts · ${num(t.scheduled)} scheduled`, '/dashboard/posts'),
                stat('Total views', short(t.views), `${num(t.views_today)} today`),
                can('manage_subscribers') ? stat('Subscribers', num(t.subscribers), 'newsletter', '/dashboard/subscribers') : stat('Pages', num(t.pages), 'custom pages'),
                stat('Media', num(t.media), bytes(t.media_size), '/dashboard/media'),
            ].join('');
            drawChart($<HTMLCanvasElement>(root, '[data-chart]'), data.views, data.subscribers, days);
            $(root, '[data-top]').innerHTML = data.top_posts.length
                ? data.top_posts.map((p) => html`<li><a href="/read/${p.slug}" target="_blank" rel="noopener">${p.title}</a><span>${short(p.views)}</span></li>`).join('')
                : '<li class="muted">No views in this period yet.</li>';
        } catch (err) { showError(err); }
    }

    $(root, '.seg').addEventListener('click', (e) => {
        const b = target(e).closest<HTMLElement>('[data-days]');
        if (!b) return;
        root.querySelectorAll('[data-days]').forEach((x) => x.classList.toggle('on', x === b));
        load(Number(b.dataset.days));
    });

    load();
    try {
        const [drafts, scheduled] = await Promise.all([
            api<{ items: PostSummary[] }>('/posts', { query: { status: 'draft', per_page: 5, order: 'updated' } }),
            api<{ items: PostSummary[] }>('/posts', { query: { status: 'scheduled', per_page: 5 } }),
        ]);
        const items = [...scheduled.items, ...drafts.items].slice(0, 6);
        $(root, '[data-drafts]').innerHTML = items.length
            ? items.map((p) => html`<li><a href="/dashboard/posts/${p.id}" data-nav>${p.title || 'Untitled'}</a>
                <span>${statusBadge(p.status)} <small class="muted">${p.status === 'scheduled' ? fmtDate(p.published_at, true) : timeAgo(p.updated_at)}</small></span></li>`).join('')
            : '<li class="muted">Nothing waiting. Nice.</li>';
    } catch (err) { showError(err); }

    return () => { if (chart) { chart.destroy(); chart = null; } };
}

function stat(label: string, value: string, sub: string, href?: string): string {
    const inner = `<span class="stat-label">${esc(label)}</span><strong class="stat-value">${esc(value)}</strong><span class="stat-sub">${esc(sub)}</span>`;
    return href ? `<a class="stat" href="${href}" data-nav>${inner}</a>` : `<div class="stat">${inner}</div>`;
}

function drawChart(canvas: HTMLCanvasElement, views: DayViews[], subs: DayCount[], days: number): void {
    const Chart = window.Chart;
    if (!Chart) { setTimeout(() => drawChart(canvas, views, subs, days), 150); return; }
    const styles = getComputedStyle(document.documentElement);
    const accent = styles.getPropertyValue('--accent-text').trim() || '#0a7a94'; // primary colour (the logo's cyan)
    const muted = styles.getPropertyValue('--muted').trim() || '#888';
    const line = styles.getPropertyValue('--line').trim() || '#eee';
    const labels = views.map((v) => new Date(v.day + 'T00:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }));
    const datasets: Record<string, unknown>[] = [{
        label: 'Views', data: views.map((v) => v.views), borderColor: accent, backgroundColor: accent + '22',
        fill: true, tension: .3, pointRadius: days > 45 ? 0 : 2, borderWidth: 2, yAxisID: 'y',
    }];
    if (can('manage_subscribers')) {
        datasets.push({ label: 'New subscribers', data: subs.map((s) => s.count), type: 'bar', backgroundColor: muted + '55', yAxisID: 'y2', barPercentage: .6 });
    }
    if (chart) chart.destroy();
    chart = new Chart(canvas, {
        type: 'line',
        data: { labels, datasets },
        options: {
            responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
            plugins: { legend: { labels: { color: muted, boxWidth: 12 } } },
            scales: {
                x: { ticks: { color: muted, maxTicksLimit: 8 }, grid: { display: false } },
                y: { beginAtZero: true, ticks: { color: muted, precision: 0 }, grid: { color: line } },
                y2: { beginAtZero: true, position: 'right', display: datasets.length > 1, ticks: { color: muted, precision: 0 }, grid: { display: false } },
            },
        },
    });
}

export { raw };

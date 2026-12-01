// The bell: a drop-down of everything that needs attention, for Leti and for brides.
// Tapping one opens the page where it is handled and marks it read.
import { now } from '../db';
import { html } from '../html';
import { type AuthedCtx, notFound, page, type Router, redirect } from '../http';
import { csrfField, empty, shell } from '../layout';
import { markRead } from '../notify';
import { listTime } from './messages';

interface Row {
  id: string;
  kind: string;
  title: string;
  body: string;
  href: string;
  created_at: string;
  read_at: string | null;
}

const ICON: Record<string, string> = {
  message: '💬',
  agreement_ready: '📝',
  agreement_signed: '✍️',
  agreement_declined: '↩️',
  inquiry_new: '💌',
  preview_scheduled: '🗓️',
  inspiration_added: '📸',
  timeline_ready: '⏰',
  timeline_updated: '⏰',
  payment_waiting: '⏳',
  payment_received: '💳',
};

function list(rows: Row[]) {
  return rows.length
    ? html`<ul class="n-list">
        ${rows.map(
          (n) => html`<li class="${n.read_at ? '' : 'unread'}">
            <a href="/notifications/${n.id}/open">
              <span class="n-ic" aria-hidden="true">${ICON[n.kind] ?? '•'}</span>
              <span class="n-main"><b>${n.title}</b>${n.body ? html`<span>${n.body}</span>` : ''}</span>
              <time>${listTime(n.created_at)}</time>
            </a>
          </li>`,
        )}
      </ul>`
    : empty(
        'You’re all caught up',
        'New messages, signatures and anything that needs you will show up here.',
      );
}

async function rowsFor(ctx: AuthedCtx, limit: number) {
  return ctx.db.all<Row>(
    `SELECT id, kind, title, body, href, created_at, read_at FROM notifications
      WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
    ctx.session.user.id,
    limit,
  );
}

async function index(ctx: AuthedCtx) {
  const rows = await rowsFor(ctx, ctx.url.searchParams.get('partial') ? 12 : 100);
  const unread = rows.some((r) => !r.read_at);
  const actions = unread
    ? html`<form method="post" action="/notifications/read" class="n-readall">${csrfField(ctx)}<button class="text-link">Mark all as read</button></form>`
    : '';
  // The bell's drop-down asks for just the list.
  if (ctx.url.searchParams.get('partial'))
    return page(
      html`<div class="n-drop-inner"><div class="n-drop-head"><b>Notifications</b>${actions}</div>${list(rows)}<a class="n-all" href="/notifications">See all</a></div>`,
    );
  const body = html`
    <div class="page-head"><p class="eyebrow">Notifications</p>${actions}</div>
    <h1 class="page-title">Notifications</h1>
    ${list(rows)}`;
  const u = ctx.session.user;
  const space = u.student && !u.bride ? ('learn' as const) : undefined;
  return page(
    shell(ctx, { title: 'Notifications', active: 'notifications', body, ...(space ? { space } : {}) }),
  );
}

async function open(ctx: AuthedCtx) {
  const n = await ctx.db.first<{ href: string }>(
    'SELECT href FROM notifications WHERE id = ? AND user_id = ?',
    ctx.params.id ?? '',
    ctx.session.user.id,
  );
  if (!n) return notFound();
  await ctx.db.run(
    'UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ?',
    now(),
    ctx.params.id ?? '',
  );
  // Only ever an in-portal path.
  return redirect(n.href.startsWith('/') && !n.href.startsWith('//') ? n.href : '/');
}

async function readAll(ctx: AuthedCtx) {
  await markRead(ctx.db, ctx.session.user.id);
  return redirect('/notifications');
}

export function registerNotifications(r: Router) {
  r.user('GET', '/notifications', index);
  r.user('GET', '/notifications/:id/open', open);
  r.user('POST', '/notifications/read', readAll);
}

// Messages: iPhone-style conversations between Leti and each bride.
//
// One conversation per wedding. Leti sees an inbox of every bride (search by name, email
// or phone; ✎ to start a new one); a bride sees only her own conversation with Leti.
// Access is checked on every request: a bride can only read, send, react to and download
// within her own wedding's conversation — the wedding is always looked up from her session.
import { inviteIfNeeded } from '../auth';
import { type Db, newId, now } from '../db';
import { sniffMatches, UPLOAD_TYPES } from '../files';
import { fileSize, firstName, initials } from '../format';
import { html, type Part, raw, type SafeHtml } from '../html';
import { type AuthedCtx, json, notFound, page, type Router, redirect } from '../http';
import { shell } from '../layout';
import { getWedding, weddingForClient } from '../model';
import { markRead, notifyAdmins, notifyBride } from '../notify';
import { serveStored } from './records';

const TZ = 'America/New_York';
const MAX_BODY = 4000;
const MAX_FILE = 25 * 1024 * 1024;

export const REACTIONS: Record<string, string> = {
  heart: '❤️',
  like: '👍',
  dislike: '👎',
  laugh: '😂',
  emphasis: '‼️',
  question: '❓',
};

interface Msg {
  id: string;
  wedding_id: string;
  sender_role: 'admin' | 'client';
  sender_id: string;
  body: string;
  storage_key: string | null;
  content_type: string | null;
  file_name: string | null;
  size_bytes: number;
  created_at: string;
  read_at: string | null;
}

// ── Time labels, the way Messages shows them ─────────────────────────────────
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-US', { timeZone: TZ, ...o }).format(new Date(iso));
const dayKey = (iso: string) => fmt(iso, { year: 'numeric', month: '2-digit', day: '2-digit' });
const clock = (iso: string) => fmt(iso, { hour: 'numeric', minute: '2-digit' });
function dayDiff(iso: string) {
  const a = new Date(dayKey(iso));
  const b = new Date(dayKey(new Date().toISOString()));
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}
/** "Today 3:24 PM", "Yesterday 7:59 PM", "Tuesday 7:26 PM", "Nov 3, 7:26 PM". */
export function stamp(iso: string) {
  const d = dayDiff(iso);
  if (d <= 0) return `Today ${clock(iso)}`;
  if (d === 1) return `Yesterday ${clock(iso)}`;
  if (d < 7) return `${fmt(iso, { weekday: 'long' })} ${clock(iso)}`;
  return `${fmt(iso, { month: 'short', day: 'numeric' })}, ${clock(iso)}`;
}
/** Inbox column: "7:59 PM", "Yesterday", "Tuesday", "11/3/26". */
export function listTime(iso: string) {
  const d = dayDiff(iso);
  if (d <= 0) return clock(iso);
  if (d === 1) return 'Yesterday';
  if (d < 7) return fmt(iso, { weekday: 'long' });
  return fmt(iso, { month: 'numeric', day: 'numeric', year: '2-digit' });
}

// ── Data ──────────────────────────────────────────────────────────────────────
async function loadThread(db: Db, weddingId: string) {
  const [msgs, reacts] = await db.batch([
    {
      sql: 'SELECT * FROM messages WHERE wedding_id = ? AND deleted_at IS NULL ORDER BY created_at, rowid LIMIT 2000',
      params: [weddingId],
    },
    {
      sql: `SELECT r.message_id, r.user_id, r.reaction FROM message_reactions r JOIN messages m ON m.id = r.message_id
             WHERE m.wedding_id = ? ORDER BY r.created_at`,
      params: [weddingId],
    },
  ]);
  return {
    msgs: (msgs ?? []) as unknown as Msg[],
    reacts: (reacts ?? []) as unknown as { message_id: string; user_id: string; reaction: string }[],
  };
}

/** Changes whenever anything visible in the conversation changes (for live refresh). */
async function threadVersion(db: Db, weddingId: string) {
  const v = await db.first<{ v: string }>(
    `SELECT (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') || ':' || COALESCE(MAX(read_at), '')
               FROM messages WHERE wedding_id = ?1 AND deleted_at IS NULL)
         || '|' ||
            (SELECT COUNT(*) || ':' || COALESCE(MAX(r.created_at), '') FROM message_reactions r
               JOIN messages m ON m.id = r.message_id WHERE m.wedding_id = ?1) AS v`,
    weddingId,
  );
  return v?.v ?? '';
}

async function markThreadRead(ctx: AuthedCtx, weddingId: string, readerRole: 'admin' | 'client') {
  // The top-bar count was read before this page opened: take this conversation off it.
  const opened = await ctx.db.first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM messages WHERE wedding_id = ? AND sender_role <> ? AND read_at IS NULL AND deleted_at IS NULL`,
    weddingId,
    readerRole,
  );
  if (ctx.session.badges)
    ctx.session.badges.messages = Math.max(0, ctx.session.badges.messages - (opened?.n ?? 0));
  await ctx.db.run(
    `UPDATE messages SET read_at = ? WHERE wedding_id = ? AND sender_role <> ? AND read_at IS NULL`,
    now(),
    weddingId,
    readerRole,
  );
  await markRead(ctx.db, ctx.session.user.id, { kind: 'message', weddingId });
}

// ── Rendering ─────────────────────────────────────────────────────────────────
function avatarCircle(name: string, photo: string | null, cls = 'm-av') {
  return photo
    ? html`<span class="${cls}"><img src="${photo}" alt="" /></span>`
    : html`<span class="${cls}">${initials(name)}</span>`;
}

function attachment(m: Msg, base: string) {
  if (!m.storage_key) return '';
  const href = `${base}/file/${m.id}`;
  if ((m.content_type ?? '').startsWith('image/'))
    return html`<a class="m-photo" href="${href}" target="_blank" rel="noopener"><img src="${href}" alt="${m.file_name ?? 'Photo'}" loading="lazy" /></a>`;
  if ((m.content_type ?? '').startsWith('video/'))
    return html`<video class="m-photo" src="${href}" controls playsinline preload="metadata"></video>`;
  return html`<a class="m-doc" href="${href}" target="_blank" rel="noopener">
    <span class="m-doc-ic" aria-hidden="true">PDF</span>
    <span class="m-doc-t"><b>${m.file_name ?? 'Document'}</b><small>PDF Document · ${fileSize(m.size_bytes)}</small></span>
  </a>`;
}

/** Turns links in a message into tappable links (text is escaped first). */
function linkify(text: string): SafeHtml {
  const esc = html`${text}`.value;
  return raw(
    esc.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)'"])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>'),
  );
}

export function renderThread(
  msgs: Msg[],
  reacts: { message_id: string; user_id: string; reaction: string }[],
  me: 'admin' | 'client',
  base: string,
  version: string,
): SafeHtml {
  const out: Part[] = [];
  let lastShown = '';
  const lastMine = [...msgs].reverse().find((m) => m.sender_role === me);
  msgs.forEach((m, i) => {
    const prev = msgs[i - 1];
    const next = msgs[i + 1];
    // A time heading whenever an hour or more has passed, like Messages.
    if (!prev || Date.parse(m.created_at) - Date.parse(prev.created_at) > 3600_000 || lastShown === '') {
      out.push(html`<p class="m-when">${stamp(m.created_at)}</p>`);
      lastShown = m.created_at;
    }
    const mine = m.sender_role === me;
    const tail =
      !next ||
      next.sender_role !== m.sender_role ||
      Date.parse(next.created_at) - Date.parse(m.created_at) > 3600_000;
    const mineR = reacts.filter((r) => r.message_id === m.id);
    const badges = [...new Set(mineR.map((r) => REACTIONS[r.reaction]).filter(Boolean))];
    out.push(html`<div class="m-row ${mine ? 'me' : 'them'} ${tail ? 'tail' : ''}">
      <div class="m-bubble ${m.storage_key && !m.body ? 'bare' : ''}" data-msg="${m.id}" tabindex="0">
        ${attachment(m, base)}${m.body ? html`<p>${linkify(m.body)}</p>` : ''}
        ${badges.length ? html`<span class="m-react" aria-label="Reactions">${badges.join('')}</span>` : ''}
      </div>
    </div>`);
    if (lastMine && m.id === lastMine.id)
      out.push(html`<p class="m-status">${m.read_at ? `Read ${clock(m.read_at)}` : 'Delivered'}</p>`);
  });
  return html`<div class="m-thread" id="thread" data-version="${version}" aria-live="polite">
    ${out.length ? out : html`<p class="m-empty">No messages yet. Say hello 👋</p>`}
  </div>`;
}

function composer(action: string) {
  return html`<form class="m-compose" method="post" action="${action}" data-compose data-attach="${action}/attach">
    <button type="button" class="m-plus" data-plus aria-label="Add a photo or file">+</button>
    <div class="m-plus-menu" data-plus-menu hidden>
      <label><input type="file" accept="image/*" capture="environment" data-attach-input hidden />📷 Camera</label>
      <label><input type="file" accept="image/*,video/mp4,video/quicktime" multiple data-attach-input hidden />🖼️ Photos</label>
      <label><input type="file" accept="application/pdf" multiple data-attach-input hidden />📄 Document</label>
    </div>
    <label class="m-field"><span class="vh">Message</span>
      <textarea name="body" rows="1" maxlength="${MAX_BODY}" placeholder="Message" enterkeyhint="send" autocomplete="off"></textarea>
    </label>
    <button class="m-send" aria-label="Send">↑</button>
    <p class="m-sending" data-sending hidden></p>
  </form>`;
}

function reactionBar() {
  return html`<div class="m-tapback" data-tapback hidden role="menu">
    ${Object.entries(REACTIONS).map(([k, e]) => html`<button type="button" data-react="${k}" aria-label="${k}">${e}</button>`)}
    <button type="button" class="m-copy" data-copy>Copy</button>
  </div>`;
}

function threadPage(
  ctx: AuthedCtx,
  o: { title: string; header: SafeHtml; thread: SafeHtml; action: string; back: string; active: string },
) {
  const body = html`<section class="m-screen" data-thread-screen data-poll="${o.action}/poll" data-react-base="${o.action.startsWith('/admin') ? '/admin/messages' : '/my/messages'}/react">
    <header class="m-head">
      <a class="m-back" href="${o.back}" aria-label="Back to messages">‹${ctx.session.badges?.messages ? html`<b>${ctx.session.badges.messages}</b>` : ''}</a>
      ${o.header}
    </header>
    ${o.thread}
    ${composer(o.action)}
    ${reactionBar()}
  </section>`;
  return page(shell(ctx, { title: o.title, active: o.active, body, bodyClass: 'is-thread' }));
}

// ── Leti: inbox, new message, conversation ────────────────────────────────────
interface InboxRow {
  id: string;
  bride_name: string;
  bride_email: string;
  phone: string;
  uid: string | null;
  avatar_updated_at: string | null;
  last_body: string | null;
  last_file: string | null;
  last_at: string | null;
  unread: number;
}

async function inboxRows(db: Db) {
  return db.all<InboxRow>(
    `SELECT w.id, w.bride_name, w.bride_email, w.phone, u.id AS uid, u.avatar_updated_at,
            lm.body AS last_body, lm.file_name AS last_file, lm.created_at AS last_at,
            (SELECT COUNT(*) FROM messages m WHERE m.wedding_id = w.id AND m.sender_role = 'client'
                AND m.read_at IS NULL AND m.deleted_at IS NULL) AS unread
       FROM weddings w
       LEFT JOIN users u ON u.id = w.client_user_id
       LEFT JOIN messages lm ON lm.id = (SELECT id FROM messages m WHERE m.wedding_id = w.id AND m.deleted_at IS NULL
                                          ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1)
      WHERE w.status <> 'archived'
      ORDER BY lm.created_at IS NULL, lm.created_at DESC, w.bride_name COLLATE NOCASE`,
  );
}

const photoOf = (r: { uid: string | null; avatar_updated_at: string | null }) =>
  r.uid && r.avatar_updated_at ? `/avatar/${r.uid}?v=${encodeURIComponent(r.avatar_updated_at)}` : null;

const searchKey = (r: InboxRow) =>
  `${r.bride_name} ${r.bride_email} ${r.phone} ${r.phone.replace(/\D/g, '')}`.toLowerCase();

async function inbox(ctx: AuthedCtx) {
  const rows = await inboxRows(ctx.db);
  const talks = rows.filter((r) => r.last_at);
  const body = html`<section class="m-inbox" data-inbox>
    <div class="m-inbox-top">
      <h1 class="m-title">Messages</h1>
    </div>
    <div class="m-top-people" data-top-people hidden>
      ${talks
        .slice(0, 4)
        .map(
          (r) =>
            html`<a href="/admin/messages/${r.id}">${avatarCircle(r.bride_name, photoOf(r), 'm-av m-av-lg')}<span>${firstName(r.bride_name)}</span></a>`,
        )}
    </div>
    <ul class="m-list" data-m-list>
      ${talks.map(
        (r) => html`<li data-key="${searchKey(r)}">
          <a href="/admin/messages/${r.id}" class="${r.unread ? 'unread' : ''}">
            ${r.unread ? html`<i class="m-dot" aria-label="Unread"></i>` : html`<i class="m-dot-space"></i>`}
            ${avatarCircle(r.bride_name, photoOf(r))}
            <span class="m-li-main">
              <span class="m-li-top"><b>${r.bride_name}</b><time>${r.last_at ? listTime(r.last_at) : ''}</time><span class="m-chev" aria-hidden="true">›</span></span>
              <span class="m-li-prev">${r.last_body || (r.last_file ? `Attachment: ${r.last_file}` : '')}</span>
            </span>
          </a>
        </li>`,
      )}
      ${rows
        .filter((r) => !r.last_at)
        .map(
          (r) => html`<li class="m-only-search" data-key="${searchKey(r)}" hidden>
            <a href="/admin/messages/${r.id}"><i class="m-dot-space"></i>${avatarCircle(r.bride_name, photoOf(r))}
              <span class="m-li-main"><span class="m-li-top"><b>${r.bride_name}</b><time></time><span class="m-chev" aria-hidden="true">›</span></span>
              <span class="m-li-prev">${r.bride_email}</span></span></a>
          </li>`,
        )}
    </ul>
    ${talks.length ? '' : html`<p class="m-empty" data-m-empty>No conversations yet. Tap ✎ to message a bride.</p>`}
    <div class="m-dock">
      <label class="m-search"><span class="vh">Search brides</span>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input type="search" placeholder="Search" autocomplete="off" data-m-search />
      </label>
      <a class="m-new" href="/admin/messages/new" aria-label="New message">✎</a>
    </div>
  </section>`;
  return page(shell(ctx, { title: 'Messages', active: 'messages', body, bodyClass: 'is-inbox' }));
}

async function compose(ctx: AuthedCtx) {
  const rows = (await inboxRows(ctx.db)).sort((a, b) => a.bride_name.localeCompare(b.bride_name));
  const letters = [...new Set(rows.map((r) => (r.bride_name[0] ?? '#').toUpperCase()))];
  const body = html`<section class="m-sheet" data-compose-sheet>
    <header class="m-sheet-head"><h1>New Message</h1><a class="m-x" href="/admin/messages" aria-label="Cancel">×</a></header>
    <label class="m-to"><span>To:</span><input type="text" autocomplete="off" autofocus data-m-to aria-label="To" /><button type="button" class="m-to-plus" data-all-brides aria-label="All brides">+</button></label>
    <ul class="m-list m-pick" data-m-list data-pick hidden>
      ${rows.map(
        (
          r,
        ) => html`<li data-key="${searchKey(r)}"><a href="/admin/messages/${r.id}">${avatarCircle(r.bride_name, photoOf(r))}
          <span class="m-li-main"><b>${r.bride_name}</b><span class="m-li-prev">${r.bride_email}${r.phone ? ` · ${r.phone}` : ''}</span></span></a></li>`,
      )}
    </ul>
    <div class="m-contacts" data-contacts hidden>
      <p class="m-contacts-h">Brides</p>
      ${letters.map(
        (L) => html`<p class="m-letter" id="L-${L}">${L}</p>
          <ul class="m-list">${rows
            .filter((r) => (r.bride_name[0] ?? '#').toUpperCase() === L)
            .map(
              (r) =>
                html`<li><a href="/admin/messages/${r.id}">${avatarCircle(r.bride_name, photoOf(r))}<span class="m-li-main"><b>${r.bride_name}</b><span class="m-li-prev">${r.phone || r.bride_email}</span></span></a></li>`,
            )}</ul>`,
      )}
      <nav class="m-index" aria-label="Jump to letter">${letters.map((L) => html`<a href="#L-${L}">${L}</a>`)}</nav>
    </div>
  </section>`;
  return page(shell(ctx, { title: 'New message', active: 'messages', body, bodyClass: 'is-inbox' }));
}

async function adminThread(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  await markThreadRead(ctx, w.id, 'admin');
  const [{ msgs, reacts }, version, u] = await Promise.all([
    loadThread(ctx.db, w.id),
    threadVersion(ctx.db, w.id),
    w.client_user_id
      ? ctx.db.first<{ id: string; avatar_updated_at: string | null }>(
          'SELECT id, avatar_updated_at FROM users WHERE id = ?',
          w.client_user_id,
        )
      : Promise.resolve(null),
  ]);
  const base = `/admin/messages/${w.id}`;
  const header = html`<a class="m-who" href="/admin/weddings/${w.id}/wedding" aria-label="Open ${w.bride_name}'s profile">
    ${avatarCircle(w.bride_name, u ? photoOf({ uid: u.id, avatar_updated_at: u.avatar_updated_at }) : null, 'm-av m-av-head')}
    <span class="m-who-name">${w.bride_name} <i aria-hidden="true">›</i></span>
  </a>
  ${w.client_user_id ? '' : html`<p class="m-note">${firstName(w.bride_name)} isn’t in the portal yet. Your first message sends her portal invitation by email, so she can read and reply here.</p>`}`;
  return threadPage(ctx, {
    title: `Messages · ${w.bride_name}`,
    header,
    thread: renderThread(msgs, reacts, 'admin', base, version),
    action: base,
    back: '/admin/messages',
    active: 'messages',
  });
}

// ── The bride: her one conversation with Leti ─────────────────────────────────
async function leti(db: Db) {
  return db.first<{ id: string; name: string; avatar_updated_at: string | null }>(
    `SELECT id, name, avatar_updated_at FROM users WHERE role = 'admin' AND status = 'active' ORDER BY created_at LIMIT 1`,
  );
}

async function clientThread(ctx: AuthedCtx) {
  const w = await weddingForClient(ctx.db, ctx.session.user.id);
  if (!w) return notFound();
  await markThreadRead(ctx, w.id, 'client');
  const [{ msgs, reacts }, version, l] = await Promise.all([
    loadThread(ctx.db, w.id),
    threadVersion(ctx.db, w.id),
    leti(ctx.db),
  ]);
  const name = l?.name ?? 'Leticia Silva';
  const header = html`<a class="m-who" href="/my" aria-label="Your wedding">
    ${avatarCircle(name, l?.avatar_updated_at ? `/avatar/${l.id}?v=${encodeURIComponent(l.avatar_updated_at)}` : null, 'm-av m-av-head')}
    <span class="m-who-name">${name} <i aria-hidden="true">›</i></span>
  </a>`;
  return threadPage(ctx, {
    title: 'Messages',
    header,
    thread: renderThread(msgs, reacts, 'client', '/my/messages', version),
    action: '/my/messages',
    back: '/my',
    active: 'messages',
  });
}

// ── Shared actions (each checks the conversation belongs to the caller) ──────
async function threadFor(ctx: AuthedCtx): Promise<{ id: string; bride_name: string } | null> {
  if (ctx.session.user.role === 'admin') return (await getWedding(ctx.db, ctx.params.id ?? '')) ?? null;
  return (await weddingForClient(ctx.db, ctx.session.user.id)) ?? null;
}

const wantsJson = (ctx: AuthedCtx) => (ctx.req.headers.get('accept') ?? '').includes('application/json');

async function afterSend(ctx: AuthedCtx, w: { id: string; bride_name: string }, preview: string) {
  const origin = ctx.env.PUBLIC_ORIGIN || ctx.url.origin;
  const short = preview.length > 140 ? `${preview.slice(0, 137)}…` : preview;
  if (ctx.session.user.role === 'admin') {
    const full = await getWedding(ctx.db, w.id);
    if (full && !full.client_user_id) {
      // She isn't in the portal yet: her invitation tells her a message is waiting.
      ctx.defer(inviteIfNeeded(ctx, full, ctx.session.user.id, 'message'));
      return;
    }
    ctx.defer(
      notifyBride(ctx, origin, w.id, {
        kind: 'message',
        title: 'New message from Leticia',
        body: short,
        href: '/my/messages',
      }),
    );
  } else {
    ctx.defer(
      notifyAdmins(ctx, origin, {
        kind: 'message',
        title: `New message from ${w.bride_name}`,
        body: short,
        href: `/admin/messages/${w.id}`,
        weddingId: w.id,
      }),
    );
  }
}

async function send(ctx: AuthedCtx) {
  const w = await threadFor(ctx);
  if (!w) return notFound();
  const body = String(ctx.form?.get('body') ?? '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, MAX_BODY);
  const back = ctx.session.user.role === 'admin' ? `/admin/messages/${w.id}` : '/my/messages';
  if (!body) return wantsJson(ctx) ? json({ ok: false, reason: 'empty' }, 400) : redirect(back);
  await ctx.db.run(
    'INSERT INTO messages (id, wedding_id, sender_role, sender_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    newId(),
    w.id,
    ctx.session.user.role,
    ctx.session.user.id,
    body,
    now(),
  );
  await afterSend(ctx, w, body);
  return wantsJson(ctx) ? json({ ok: true }) : redirect(back);
}

async function attach(ctx: AuthedCtx) {
  const w = await threadFor(ctx);
  if (!w) return notFound();
  if (ctx.files.backend === 'none') return json({ ok: false, reason: 'no-storage' }, 503);
  const type = (ctx.req.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  const spec = UPLOAD_TYPES[type];
  if (!spec) return json({ ok: false, reason: 'type' }, 415);
  const buf = await ctx.req.arrayBuffer();
  if (buf.byteLength === 0) return json({ ok: false, reason: 'empty' }, 400);
  if (buf.byteLength > Math.min(MAX_FILE, ctx.files.maxBytes))
    return json({ ok: false, reason: 'too-large' }, 413);
  if (!sniffMatches(type, new Uint8Array(buf.slice(0, 16)))) return json({ ok: false, reason: 'type' }, 415);
  const id = newId();
  const key = `weddings/${w.id}/messages/${id}.${spec.ext}`;
  const put = await ctx.files.put(key, buf, type);
  if (!put.ok) return json({ ok: false, reason: put.reason }, 507);
  const name = (ctx.url.searchParams.get('name') ?? '').slice(0, 160) || `${spec.kind}.${spec.ext}`;
  await ctx.db.run(
    `INSERT INTO messages (id, wedding_id, sender_role, sender_id, body, storage_key, content_type, file_name, size_bytes, created_at)
     VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?)`,
    id,
    w.id,
    ctx.session.user.role,
    ctx.session.user.id,
    key,
    type,
    name,
    buf.byteLength,
    now(),
  );
  await afterSend(
    ctx,
    w,
    spec.kind === 'document' ? `📄 ${name}` : spec.kind === 'video' ? '🎬 Video' : '📷 Photo',
  );
  return json({ ok: true });
}

async function poll(ctx: AuthedCtx) {
  const w = await threadFor(ctx);
  if (!w) return notFound();
  const role = ctx.session.user.role;
  const before = ctx.url.searchParams.get('v') ?? '';
  // Seeing new messages arrive counts as reading them.
  await ctx.db.run(
    `UPDATE messages SET read_at = ? WHERE wedding_id = ? AND sender_role <> ? AND read_at IS NULL`,
    now(),
    w.id,
    role,
  );
  const version = await threadVersion(ctx.db, w.id);
  if (version === before) return new Response(null, { status: 204 });
  await markRead(ctx.db, ctx.session.user.id, { kind: 'message', weddingId: w.id });
  const { msgs, reacts } = await loadThread(ctx.db, w.id);
  const base = role === 'admin' ? `/admin/messages/${w.id}` : '/my/messages';
  return page(renderThread(msgs, reacts, role, base, version));
}

/** A message the caller may see: Leti any; a bride only within her own wedding. */
async function visibleMessage(ctx: AuthedCtx) {
  const m = await ctx.db.first<Msg>(
    'SELECT * FROM messages WHERE id = ? AND deleted_at IS NULL',
    ctx.params.mid ?? '',
  );
  if (!m) return null;
  if (ctx.session.user.role === 'admin') return m;
  const w = await weddingForClient(ctx.db, ctx.session.user.id);
  return w && w.id === m.wedding_id ? m : null;
}

async function react(ctx: AuthedCtx) {
  const m = await visibleMessage(ctx);
  if (!m) return notFound();
  const r = String(ctx.form?.get('reaction') ?? '');
  if (!REACTIONS[r]) return json({ ok: false }, 400);
  const mine = await ctx.db.first<{ reaction: string }>(
    'SELECT reaction FROM message_reactions WHERE message_id = ? AND user_id = ?',
    m.id,
    ctx.session.user.id,
  );
  if (mine?.reaction === r) {
    // Same tapback again takes it off, like on iPhone.
    await ctx.db.run(
      'DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?',
      m.id,
      ctx.session.user.id,
    );
  } else {
    await ctx.db.run(
      `INSERT INTO message_reactions (message_id, user_id, reaction, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (message_id, user_id) DO UPDATE SET reaction = excluded.reaction, created_at = excluded.created_at`,
      m.id,
      ctx.session.user.id,
      r,
      now(),
    );
  }
  return json({ ok: true });
}

async function file(ctx: AuthedCtx) {
  const m = await visibleMessage(ctx);
  if (!m?.storage_key) return notFound();
  return serveStored(ctx, m.storage_key, m.content_type ?? 'application/octet-stream', m.file_name ?? 'file');
}

export function registerMessages(r: Router) {
  r.admin('GET', '/admin/messages', inbox);
  r.admin('GET', '/admin/messages/new', compose);
  r.admin('GET', '/admin/messages/:id', adminThread);
  r.admin('POST', '/admin/messages/:id', send);
  r.admin('POST', '/admin/messages/:id/attach', attach);
  r.admin('GET', '/admin/messages/:id/poll', poll);
  r.admin('POST', '/admin/messages/react/:mid', react);
  r.admin('GET', '/admin/messages/:id/file/:mid', file);
  r.client('GET', '/my/messages', clientThread);
  r.client('POST', '/my/messages', send);
  r.client('POST', '/my/messages/attach', attach);
  r.client('GET', '/my/messages/poll', poll);
  r.client('POST', '/my/messages/react/:mid', react);
  r.client('GET', '/my/messages/file/:mid', file);
}

// Leti Silva Academy — the student side (/learn).
// Only students with active access reach these routes (the dispatcher checks); every
// query below is scoped to the signed-in student's own id.
import {
  coverUrl,
  getItem,
  type Item,
  listItems,
  logForUser,
  noticeAdmins,
  progressFor,
  recordEvent,
  todoState,
  touchStudent,
} from '../academy/model';
import { newId, now } from '../db';
import { sniffMatches, UPLOAD_TYPES } from '../files';
import { fileSize, firstName, longDate } from '../format';
import { html, type Part, type SafeHtml } from '../html';
import { type AuthedCtx, field, json, notFound, page, type Router, redirect } from '../http';
import { csrfField, empty, shell, signOutButton } from '../layout';
import { avatarEditor } from './account';
import { renderThread } from './messages';
import { serveStored } from './records';

const origin = (ctx: AuthedCtx) => ctx.env.PUBLIC_ORIGIN || ctx.url.origin;
const assets = (ctx: AuthedCtx) =>
  html`<link rel="stylesheet" href="/css/academy.css?v=${ctx.cfg.commit}" /><script src="/js/academy.js?v=${ctx.cfg.commit}" defer></script>`;
const learnPage = (ctx: AuthedCtx, title: string, active: string, body: Part, bodyClass = '') =>
  page(shell(ctx, { title, active, body: html`${assets(ctx)}${body}`, space: 'learn', bodyClass }));

// ── Cards ─────────────────────────────────────────────────────────────────────
export function moduleCard(i: Item, base: string, finished: boolean, href: string) {
  const cover = coverUrl(i, base);
  return html`<a class="ac-card" href="${href}" data-track="click" data-item="${i.id}">
    ${cover ? html`<img src="${cover}" alt="" loading="lazy" />` : html`<span class="ac-card-blank"></span>`}
    ${finished ? html`<span class="ac-badge">✓ Finished</span>` : ''}
    <span class="ac-card-text">
      <span class="ac-card-title">${i.title}</span>
      ${i.subtitle ? html`<span class="ac-card-sub">${i.subtitle}</span>` : ''}
      <span class="ac-tags">${i.video_key ? '▶ Video' : '▶ Video soon'}${i.workbook_key ? html`<b>↓ PDF</b>` : ''}</span>
    </span>
  </a>`;
}

export function resourceRow(i: Item, base: string) {
  const tag = (i.file_type ?? 'pdf').toUpperCase();
  return html`<li class="ac-res">
    ${
      i.file_key
        ? html`<a class="ac-res-link" href="${base}/media/${i.id}/file" data-track="download" data-item="${i.id}" target="_blank" rel="noopener">`
        : html`<div class="ac-res-link">`
    }
      <span class="ac-swatch" data-color="${/^#[0-9a-f]{6}$/i.test(i.color) ? i.color : '#b49a78'}" aria-hidden="true"></span>
      <span class="ac-res-text">
        <b>${i.title}</b>
        ${i.subtitle ? html`<i>${i.subtitle}</i>` : ''}
        ${i.description ? html`<span>${i.description}</span>` : ''}
        <small>${i.file_key ? `↓ ${tag}` : 'Coming soon'}</small>
      </span>
    ${i.file_key ? html`</a>` : html`</div>`}
  </li>`;
}

// ── Home ──────────────────────────────────────────────────────────────────────
async function home(ctx: AuthedCtx) {
  const me = ctx.session.user;
  ctx.defer(touchStudent(ctx.db, me.id));
  const [items, prog, todo] = await Promise.all([
    listItems(ctx.db, { publishedOnly: true }),
    progressFor(ctx.db, me.id),
    todoState(ctx.db, me.id),
  ]);
  const pct = todo.total ? Math.round((todo.completed / todo.total) * 100) : 0;
  const grid = (kind: Item['kind']) =>
    items
      .filter((i) => i.kind === kind)
      .map((i) => moduleCard(i, '/learn', Boolean(prog.get(i.id)?.finished_at), `/learn/m/${i.id}`));
  const body = html`
    <p class="eyebrow">Welcome back</p>
    <h1 class="page-title">Hello ${firstName(me.name)}</h1>
    <div class="ac-home-cards">
      <a class="card ac-cta" href="/learn/checkins/new">
        <p class="eyebrow">Every fortnight</p>
        <h2>Submit your check-in</h2>
        <p class="muted">Tell me how it’s going. Takes about ten minutes.</p>
        <span class="btn btn-ink btn-sm">Start it</span>
      </a>
      <a class="card ac-cta" href="/learn/todo">
        <p class="eyebrow">${todo.sections[0]?.period || 'Your plan'}</p>
        <h2>Your to-do list</h2>
        <p class="muted">${todo.next ? `Next up: ${todo.next.title}` : 'All done — beautiful work.'}</p>
        <div class="ac-bar"><i class="ac-w-${Math.round(pct / 5) * 5}"></i></div>
        <p class="ac-bar-label"><span>${todo.completed} of ${todo.total} done</span><span>${pct}%</span></p>
      </a>
    </div>
    <section class="ac-sec">
      <h2 class="section-title">Courses</h2>
      <p class="muted">The full programs. Each one is a video and a workbook you can download and keep.</p>
      <div class="ac-grid">${grid('course')}</div>
    </section>
    <section class="ac-sec">
      <h2 class="section-title">Mini trainings</h2>
      <p class="muted">Shorter sessions on one tool or one idea. Watch it, then go and do it.</p>
      <div class="ac-grid">${grid('mini')}</div>
    </section>
    <section class="ac-sec">
      <h2 class="section-title">Resources</h2>
      <p class="muted">The guides, templates and wording you’ll come back to.</p>
      <ul class="ac-res-list">${items.filter((i) => i.kind === 'resource').map((i) => resourceRow(i, '/learn'))}</ul>
    </section>`;
  return learnPage(ctx, 'Modules', 'l-modules', body);
}

// ── A module ──────────────────────────────────────────────────────────────────
interface Post {
  id: string;
  role: 'admin' | 'student';
  body: string;
  created_at: string;
  name: string;
  user_id: string;
}

export function discussionList(
  posts: Post[],
  canDelete: (p: Post) => boolean,
  deleteAction: (p: Post) => string,
  csrf: SafeHtml,
) {
  return posts.length
    ? html`<ul class="ac-posts">${posts.map(
        (p) => html`<li class="${p.role === 'admin' ? 'from-leti' : ''}">
          <p class="ac-post-head"><b>${p.role === 'admin' ? 'Leticia' : p.name}</b> · ${longDate(p.created_at.slice(0, 10))}</p>
          <p class="prose">${p.body}</p>
          ${canDelete(p) ? html`<form method="post" action="${deleteAction(p)}">${csrf}<button class="text-link" data-confirm="Remove this post?">Remove</button></form>` : ''}
        </li>`,
      )}</ul>`
    : html`<p class="muted">No questions yet — be the first.</p>`;
}

export const loadPosts = (ctx: AuthedCtx, itemId: string) =>
  ctx.db.all<Post>(
    `SELECT d.id, d.role, d.body, d.created_at, d.user_id, u.name FROM academy_discussion d JOIN users u ON u.id = d.user_id
      WHERE d.item_id = ? AND d.deleted_at IS NULL ORDER BY d.created_at`,
    itemId,
  );

async function moduleView(ctx: AuthedCtx) {
  const me = ctx.session.user;
  const i = await getItem(ctx.db, ctx.params.id ?? '', true);
  if (!i || i.kind === 'resource') return notFound();
  const [prog, posts] = await Promise.all([progressFor(ctx.db, me.id), loadPosts(ctx, i.id)]);
  const p = prog.get(i.id);
  ctx.defer(recordEvent(ctx.db, me.id, i.id, 'view'));
  ctx.defer(touchStudent(ctx.db, me.id));
  const cover = coverUrl(i, '/learn');
  const body = html`
    <a class="text-link" href="/learn">← All modules</a>
    <p class="eyebrow gap">${i.kind === 'mini' ? 'Mini training' : 'Module'}</p>
    <h1 class="page-title">${i.title}</h1>
    ${i.subtitle ? html`<p class="ac-subtitle">${i.subtitle}</p>` : ''}
    ${
      i.video_key
        ? html`<video class="ac-video" controls playsinline preload="metadata" ${cover ? html`poster="${cover}"` : ''}
            data-track-video data-item="${i.id}" data-resume="${p && !p.finished_at ? Math.max(0, p.max_position - 3) : 0}"
            src="/learn/media/${i.id}/video"></video>`
        : html`<div class="ac-video ac-video-soon">${cover ? html`<img src="${cover}" alt="" />` : ''}<span>Video coming soon</span></div>`
    }
    ${
      i.workbook_key
        ? html`<a class="card ac-workbook" href="/learn/media/${i.id}/workbook" target="_blank" rel="noopener" data-track="download" data-item="${i.id}">
            <span><span class="eyebrow">Workbook</span><b>${i.workbook_name ?? 'Workbook'}</b> <span class="muted">(${fileSize(i.workbook_size)})</span></span><span aria-hidden="true">↓</span></a>`
        : ''
    }
    ${i.description ? html`<p class="prose ac-desc">${i.description}</p>` : ''}
    <form method="post" action="/learn/m/${i.id}/finish" class="ac-finish">
      ${csrfField(ctx)}
      <button class="btn ${p?.finished_at ? 'btn-line' : 'btn-ink'} btn-sm">${p?.finished_at ? '✓ Finished — mark as not done' : 'Mark as finished'}</button>
    </form>
    <section class="ac-sec">
      <p class="eyebrow">Questions &amp; discussion</p>
      ${discussionList(
        posts,
        (x) => x.user_id === me.id,
        (x) => `/learn/discussion/${x.id}/delete`,
        csrfField(ctx),
      )}
      <form method="post" action="/learn/m/${i.id}/discuss" class="stack">
        ${csrfField(ctx)}
        <label class="field"><span class="vh">Your question</span><textarea name="body" rows="3" maxlength="3000" required placeholder="Ask a question about this module, or share how it’s going…"></textarea></label>
        <button class="btn btn-ink btn-sm">Post</button>
      </form>
    </section>`;
  return learnPage(ctx, i.title, 'l-modules', body);
}

async function toggleFinish(ctx: AuthedCtx) {
  const me = ctx.session.user;
  const i = await getItem(ctx.db, ctx.params.id ?? '', true);
  if (!i) return notFound();
  const cur = (await progressFor(ctx.db, me.id)).get(i.id);
  const finished = !cur?.finished_at;
  await ctx.db.run(
    `INSERT INTO academy_progress (user_id, item_id, finished_at, last_seen_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, item_id) DO UPDATE SET finished_at = excluded.finished_at, last_seen_at = excluded.last_seen_at`,
    me.id,
    i.id,
    finished ? now() : null,
    now(),
  );
  if (finished) ctx.defer(recordEvent(ctx.db, me.id, i.id, 'complete'));
  return redirect(`/learn/m/${i.id}`);
}

async function discuss(ctx: AuthedCtx) {
  const me = ctx.session.user;
  const i = await getItem(ctx.db, ctx.params.id ?? '', true);
  if (!i) return notFound();
  const body = field(ctx.form, 'body', 3000);
  if (body.length >= 2) {
    await ctx.db.run(
      `INSERT INTO academy_discussion (id, item_id, user_id, role, body, created_at) VALUES (?, ?, ?, 'student', ?, ?)`,
      newId(),
      i.id,
      me.id,
      body,
      now(),
    );
    ctx.defer(
      noticeAdmins(ctx, origin(ctx), {
        kind: 'academy_question',
        title: `${me.name} asked about ${i.title}`,
        body: body.slice(0, 200),
        href: `/academy/content/${i.id}#discussion`,
      }),
    );
  }
  return redirect(`/learn/m/${i.id}#discussion`);
}

async function deleteOwnPost(ctx: AuthedCtx) {
  const r = await ctx.db.first<{ item_id: string }>(
    `UPDATE academy_discussion SET deleted_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL RETURNING item_id`,
    now(),
    ctx.params.pid ?? '',
    ctx.session.user.id,
  );
  return r ? redirect(`/learn/m/${r.item_id}`) : notFound();
}

/** Private files: covers, videos (with range requests), workbooks and resources. */
export async function serveMedia(ctx: AuthedCtx, publishedOnly: boolean) {
  const i = await getItem(ctx.db, ctx.params.id ?? '', publishedOnly);
  if (!i) return notFound();
  const what = ctx.params.what;
  const pick: Record<string, [string | null, string | null, string]> = {
    cover: [i.cover_key, i.cover_type, 'cover'],
    video: [i.video_key, i.video_type, `${i.title}.mp4`],
    workbook: [i.workbook_key, 'application/pdf', i.workbook_name ?? 'workbook.pdf'],
    file: [
      i.file_key,
      i.file_type === 'word'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/pdf',
      i.file_name ?? 'resource',
    ],
  };
  const [key, type, name] = pick[what ?? ''] ?? [null, null, ''];
  if (!key) return notFound();
  if (publishedOnly && (what === 'workbook' || what === 'file') && !ctx.req.headers.get('range'))
    ctx.defer(recordEvent(ctx.db, ctx.session.user.id, i.id, 'download', what));
  return serveStored(ctx, key, type ?? 'application/octet-stream', name);
}

// ── Analytics beacon ──────────────────────────────────────────────────────────
const EVENT_KINDS = new Set(['play', 'progress', 'click', 'download', 'pause', 'ended']);
async function events(ctx: AuthedCtx) {
  const me = ctx.session.user;
  const kind = field(ctx.form, 'kind', 20);
  const itemId = field(ctx.form, 'item', 40) || null;
  if (!EVENT_KINDS.has(kind)) return json({ ok: false }, 400);
  if (itemId && !(await getItem(ctx.db, itemId, true))) return json({ ok: false }, 404);
  if (kind === 'progress' && itemId) {
    // Heartbeat: keep the furthest point watched; log a milestone when a quarter is crossed.
    const pos = Math.max(0, Number(field(ctx.form, 'pos', 20)) || 0);
    const dur = Math.max(0, Number(field(ctx.form, 'dur', 20)) || 0);
    const before = (await progressFor(ctx.db, me.id)).get(itemId);
    await ctx.db.run(
      `INSERT INTO academy_progress (user_id, item_id, max_position, duration, last_seen_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, item_id) DO UPDATE SET max_position = MAX(max_position, excluded.max_position),
         duration = MAX(duration, excluded.duration), last_seen_at = excluded.last_seen_at`,
      me.id,
      itemId,
      pos,
      dur,
      now(),
    );
    if (dur > 0) {
      const was = before?.duration ? (before.max_position / before.duration) * 100 : 0;
      const nowPct = (Math.max(pos, before?.max_position ?? 0) / dur) * 100;
      for (const q of [25, 50, 75, 100])
        if (was < q - (q === 100 ? 2 : 0) && nowPct >= q - (q === 100 ? 2 : 0))
          await recordEvent(ctx.db, me.id, itemId, `q${q}`);
    }
  } else if (kind !== 'pause') {
    await recordEvent(ctx.db, me.id, itemId, kind, field(ctx.form, 'detail', 200));
  }
  return json({ ok: true });
}

// ── To-do ─────────────────────────────────────────────────────────────────────
async function todo(ctx: AuthedCtx) {
  const t = await todoState(ctx.db, ctx.session.user.id);
  const body = html`
    <a class="text-link" href="/learn">← Back</a>
    <p class="eyebrow gap">Your plan</p>
    <h1 class="page-title">Your to-do list</h1>
    <p class="lede">Work through these in order. Tick things off as you go — it saves on its own, and I can see how you’re getting on.</p>
    ${
      t.sections.length
        ? t.sections.map((s) => {
            const items = t.items.filter((x) => x.section_id === s.id);
            const done = items.filter((x) => t.done.has(x.id)).length;
            return html`<section class="ac-sec ac-todo-sec">
              <div class="ac-todo-head"><h2>${s.period ? html`<span class="eyebrow">${s.period}</span>` : ''}${s.title}</h2><span class="muted">${done} of ${items.length} done</span></div>
              ${s.subtitle ? html`<p class="muted">${s.subtitle}</p>` : ''}
              <div class="ac-bar"><i class="ac-w-${items.length ? Math.round((done / items.length) * 20) * 5 : 0}"></i></div>
              <ul class="ac-todos">${items.map(
                (x) => html`<li>
                  <form method="post" action="/learn/todo/${x.id}" data-todo>
                    ${csrfField(ctx)}
                    <label class="ac-check"><input type="checkbox" name="done" value="1" ${t.done.has(x.id) ? html`checked` : ''} /><span><b>${x.title}</b>${x.body ? html`<span class="muted">${x.body}</span>` : ''}</span></label>
                    <noscript><button class="btn btn-line btn-xs">Save</button></noscript>
                  </form>
                  ${x.item_id ? html`<a class="text-link ac-open" href="/learn/m/${x.item_id}">Open it →</a>` : ''}
                </li>`,
              )}</ul>
            </section>`;
          })
        : empty('Nothing here yet', 'Your to-do list will appear here.')
    }`;
  return learnPage(ctx, 'To-do', 'l-todo', body);
}

async function todoToggle(ctx: AuthedCtx) {
  const me = ctx.session.user;
  const id = ctx.params.tid ?? '';
  if (!(await ctx.db.first('SELECT 1 AS x FROM academy_todo_items WHERE id = ?', id))) return notFound();
  if (field(ctx.form, 'done') === '1')
    await ctx.db.run(
      'INSERT INTO academy_todo_done (user_id, todo_id, done_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
      me.id,
      id,
      now(),
    );
  else await ctx.db.run('DELETE FROM academy_todo_done WHERE user_id = ? AND todo_id = ?', me.id, id);
  return (ctx.req.headers.get('accept') ?? '').includes('application/json')
    ? json({ ok: true })
    : redirect('/learn/todo');
}

// ── Check-ins ─────────────────────────────────────────────────────────────────
export interface Checkin {
  id: string;
  answers: string;
  reply: string;
  replied_at: string | null;
  created_at: string;
}
const parseAnswers = (s: string): { q: string; a: string }[] => {
  try {
    return JSON.parse(s);
  } catch {
    return [];
  }
};

async function checkins(ctx: AuthedCtx) {
  const rows = await ctx.db.all<Checkin>(
    'SELECT * FROM academy_checkins WHERE user_id = ? ORDER BY created_at DESC',
    ctx.session.user.id,
  );
  const body = html`
    <p class="eyebrow">Every fortnight</p>
    <h1 class="page-title">Your check-ins</h1>
    <a class="btn btn-ink btn-sm" href="/learn/checkins/new">Submit your check-in</a>
    ${
      rows.length
        ? html`<ul class="ac-checkins">${rows.map(
            (c) => html`<li class="card">
              <div class="ac-ci-head"><b>${longDate(c.created_at.slice(0, 10))}</b>${c.replied_at ? html`<span class="chip chip-ok">With Leticia ✓</span>` : html`<span class="chip">With Leticia</span>`}</div>
              <a class="text-link" href="/learn/checkins/${c.id}">What you wrote →</a>
            </li>`,
          )}</ul>`
        : html`<div class="gap">${empty('No check-ins yet', 'Your first one takes about ten minutes.')}</div>`
    }`;
  return learnPage(ctx, 'Check-ins', 'l-checkins', body);
}

async function checkinNew(ctx: AuthedCtx) {
  const qs = await ctx.db.all<{ id: string; prompt: string }>(
    'SELECT id, prompt FROM academy_checkin_questions WHERE active = 1 ORDER BY position, rowid',
  );
  const body = html`
    <a class="text-link" href="/learn/checkins">← Back</a>
    <p class="eyebrow gap">Every fortnight</p>
    <h1 class="page-title">Your check-in</h1>
    <form method="post" action="/learn/checkins" class="stack card">
      ${csrfField(ctx)}
      ${qs.map((q) => html`<label class="field"><span>${q.prompt}</span><textarea name="q_${q.id}" rows="4" maxlength="4000"></textarea></label>`)}
      <button class="btn btn-ink">Send to Leticia</button>
    </form>`;
  return learnPage(ctx, 'Check-in', 'l-checkins', body);
}

async function checkinSubmit(ctx: AuthedCtx) {
  const me = ctx.session.user;
  const qs = await ctx.db.all<{ id: string; prompt: string }>(
    'SELECT id, prompt FROM academy_checkin_questions WHERE active = 1 ORDER BY position, rowid',
  );
  const answers = qs.map((q) => ({ q: q.prompt, a: field(ctx.form, `q_${q.id}`, 4000) })).filter((x) => x.a);
  if (!answers.length) return redirect('/learn/checkins/new?m=bad-input');
  await ctx.db.run(
    'INSERT INTO academy_checkins (id, user_id, answers, created_at) VALUES (?, ?, ?, ?)',
    newId(),
    me.id,
    JSON.stringify(answers),
    now(),
  );
  ctx.defer(
    noticeAdmins(ctx, origin(ctx), {
      kind: 'academy_checkin',
      title: `${me.name} sent her check-in`,
      href: '/academy/inbox',
    }),
  );
  ctx.defer(logForUser(ctx.db, me.id, 'checkin', 'Sent a check-in'));
  return redirect('/learn/checkins?m=saved');
}

async function checkinView(ctx: AuthedCtx) {
  const c = await ctx.db.first<Checkin>(
    'SELECT * FROM academy_checkins WHERE id = ? AND user_id = ?',
    ctx.params.cid ?? '',
    ctx.session.user.id,
  );
  if (!c) return notFound();
  const body = html`
    <a class="text-link" href="/learn/checkins">← Your check-ins</a>
    <h1 class="page-title gap">${longDate(c.created_at.slice(0, 10))}</h1>
    ${checkinBody(c)}`;
  return learnPage(ctx, 'Check-in', 'l-checkins', body);
}

export function checkinBody(c: Checkin) {
  return html`<div class="card ac-ci">
      ${parseAnswers(c.answers).map((x) => html`<p class="eyebrow">${x.q}</p><p class="prose">${x.a}</p>`)}
    </div>
    ${c.reply ? html`<div class="card ac-ci-reply"><p class="eyebrow">From Leticia · ${longDate((c.replied_at ?? '').slice(0, 10))}</p><p class="prose">${c.reply}</p></div>` : ''}`;
}

// ── Ask Leticia (private conversation + FAQ library) ──────────────────────────
export interface AMsg {
  id: string;
  student_id: string;
  sender_role: 'admin' | 'student';
  sender_id: string;
  body: string;
  storage_key: string | null;
  content_type: string | null;
  file_name: string | null;
  size_bytes: number;
  created_at: string;
  read_at: string | null;
}
export const loadAsk = (ctx: AuthedCtx, studentId: string) =>
  ctx.db.all<AMsg>(
    'SELECT * FROM academy_messages WHERE student_id = ? ORDER BY created_at, rowid',
    studentId,
  );
export async function askVersion(ctx: AuthedCtx, studentId: string) {
  const v = await ctx.db.first<{ v: string }>(
    `SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') || ':' || COALESCE(MAX(read_at), '') AS v FROM academy_messages WHERE student_id = ?`,
    studentId,
  );
  return v?.v ?? '';
}
/** Renders with the shared Messages look: the viewer's side is "me". */
export function askThread(msgs: AMsg[], me: 'admin' | 'student', base: string, version: string) {
  const mapped = msgs.map((m) => ({
    ...m,
    wedding_id: m.student_id,
    sender_role: (m.sender_role === 'student' ? 'client' : 'admin') as 'admin' | 'client',
  }));
  return renderThread(mapped, [], me === 'student' ? 'client' : 'admin', base, version);
}
export function askComposer(action: string) {
  return html`<form class="m-compose" method="post" action="${action}" data-compose data-attach="${action}/attach">
    <button type="button" class="m-plus" data-plus aria-label="Add a photo or video">+</button>
    <div class="m-plus-menu" data-plus-menu hidden>
      <label><input type="file" accept="image/*" capture="environment" data-attach-input hidden />📷 Camera</label>
      <label><input type="file" accept="image/*,video/mp4,video/quicktime" multiple data-attach-input hidden />🖼️ Photos &amp; videos</label>
      <label><input type="file" accept="application/pdf" multiple data-attach-input hidden />📄 Document</label>
    </div>
    <label class="m-field"><span class="vh">Message</span><textarea name="body" rows="1" maxlength="4000" placeholder="Write to Leticia…" enterkeyhint="send"></textarea></label>
    <button class="m-send" aria-label="Send">↑</button>
    <p class="m-sending" data-sending hidden></p>
  </form>
  <div class="m-tapback" data-tapback hidden role="menu"><button type="button" class="m-copy" data-copy>Copy</button></div>`;
}

async function ask(ctx: AuthedCtx) {
  const me = ctx.session.user;
  await ctx.db.run(
    `UPDATE academy_messages SET read_at = ? WHERE student_id = ? AND sender_role = 'admin' AND read_at IS NULL`,
    now(),
    me.id,
  );
  const [msgs, version, faq] = await Promise.all([
    loadAsk(ctx, me.id),
    askVersion(ctx, me.id),
    ctx.db.all<{ id: string; category: string; question: string; answer: string }>(
      'SELECT id, category, question, answer FROM academy_faq WHERE published = 1 ORDER BY position, rowid',
    ),
  ]);
  const cats = [...new Set(faq.map((f) => f.category))];
  const body = html`
    <p class="eyebrow">Just you and me</p>
    <h1 class="page-title">Ask Leticia</h1>
    <p class="lede">Ask me anything between check-ins: a reel you’re unsure about, your pricing, a win you want to share. Add photos or videos as examples. I reply myself, usually within 24 hours on business days. This is completely private.</p>
    <section class="m-screen ac-ask" data-thread-screen data-poll="/learn/ask/poll" data-react-base="/learn/ask/react">
      ${askThread(msgs, 'student', '/learn/ask', version)}
      ${askComposer('/learn/ask')}
    </section>
    <section class="ac-sec" data-faq>
      <p class="eyebrow">While you wait</p>
      <h2 class="section-title">The questions I get asked most</h2>
      <label class="searchbar"><span class="vh">Search questions</span><input type="search" placeholder="Search — try pricing, views, burnt out…" data-faq-search /></label>
      <div class="chip-row" role="radiogroup" aria-label="Category">
        <label class="fchip"><input type="radio" name="faqcat" value="" checked data-faq-cat /><span>All</span></label>
        ${cats.map((c) => html`<label class="fchip"><input type="radio" name="faqcat" value="${c}" data-faq-cat /><span>${c}</span></label>`)}
      </div>
      ${cats.map(
        (c) => html`<div class="ac-faq-group" data-faq-group="${c}">
          <p class="eyebrow gap">${c}</p>
          <ul class="ac-faq">${faq
            .filter((f) => f.category === c)
            .map(
              (
                f,
              ) => html`<li data-faq-item data-cat="${c}" data-key="${`${f.question} ${f.answer}`.toLowerCase()}">
                ${
                  f.answer
                    ? html`<details><summary><span>${f.question}</span><i>Open</i></summary><p class="prose">${f.answer}</p></details>`
                    : html`<div class="ac-faq-soon"><span>${f.question}</span><i>Coming</i></div>`
                }
              </li>`,
            )}</ul>
        </div>`,
      )}
    </section>`;
  return learnPage(ctx, 'Ask Leticia', 'l-ask', body);
}

export async function insertAsk(
  ctx: AuthedCtx,
  studentId: string,
  role: 'admin' | 'student',
  body: string,
  file?: { key: string; type: string; name: string; size: number },
) {
  await ctx.db.run(
    `INSERT INTO academy_messages (id, student_id, sender_role, sender_id, body, storage_key, content_type, file_name, size_bytes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId(),
    studentId,
    role,
    ctx.session.user.id,
    body,
    file?.key ?? null,
    file?.type ?? null,
    file?.name ?? null,
    file?.size ?? 0,
    now(),
  );
}

export async function readAttachment(ctx: AuthedCtx, prefix: string) {
  if (ctx.files.backend === 'none') return { error: json({ ok: false, reason: 'no-storage' }, 503) };
  const type = (ctx.req.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  const spec = UPLOAD_TYPES[type];
  if (!spec) return { error: json({ ok: false, reason: 'type' }, 415) };
  const buf = await ctx.req.arrayBuffer();
  if (!buf.byteLength) return { error: json({ ok: false, reason: 'empty' }, 400) };
  if (buf.byteLength > Math.min(25 * 1024 * 1024, ctx.files.maxBytes))
    return { error: json({ ok: false, reason: 'too-large' }, 413) };
  if (!sniffMatches(type, new Uint8Array(buf.slice(0, 16))))
    return { error: json({ ok: false, reason: 'type' }, 415) };
  const key = `${prefix}/${newId()}.${spec.ext}`;
  const put = await ctx.files.put(key, buf, type);
  if (!put.ok) return { error: json({ ok: false, reason: put.reason }, 507) };
  const name = (ctx.url.searchParams.get('name') ?? '').slice(0, 160) || `${spec.kind}.${spec.ext}`;
  return { file: { key, type, name, size: buf.byteLength } };
}

async function askSend(ctx: AuthedCtx) {
  const me = ctx.session.user;
  const body = field(ctx.form, 'body', 4000);
  if (!body) return json({ ok: false }, 400);
  await insertAsk(ctx, me.id, 'student', body);
  ctx.defer(logForUser(ctx.db, me.id, 'message', 'Sent you a message', body.slice(0, 200)));
  ctx.defer(
    noticeAdmins(ctx, origin(ctx), {
      kind: 'academy_message',
      title: `New question from ${me.name}`,
      body: body.slice(0, 200),
      href: `/academy/ask/${me.id}`,
    }),
  );
  return (ctx.req.headers.get('accept') ?? '').includes('application/json')
    ? json({ ok: true })
    : redirect('/learn/ask');
}

async function askAttach(ctx: AuthedCtx) {
  const me = ctx.session.user;
  const r = await readAttachment(ctx, `academy/ask/${me.id}`);
  if (r.error) return r.error;
  await insertAsk(ctx, me.id, 'student', '', r.file);
  ctx.defer(
    noticeAdmins(ctx, origin(ctx), {
      kind: 'academy_message',
      title: `${me.name} sent you a file`,
      href: `/academy/ask/${me.id}`,
    }),
  );
  return json({ ok: true });
}

async function askPoll(ctx: AuthedCtx) {
  const me = ctx.session.user;
  await ctx.db.run(
    `UPDATE academy_messages SET read_at = ? WHERE student_id = ? AND sender_role = 'admin' AND read_at IS NULL`,
    now(),
    me.id,
  );
  const version = await askVersion(ctx, me.id);
  if (version === (ctx.url.searchParams.get('v') ?? '')) return new Response(null, { status: 204 });
  return page(askThread(await loadAsk(ctx, me.id), 'student', '/learn/ask', version));
}

async function askFile(ctx: AuthedCtx) {
  const m = await ctx.db.first<AMsg>(
    'SELECT * FROM academy_messages WHERE id = ? AND student_id = ?',
    ctx.params.mid ?? '',
    ctx.session.user.id,
  );
  if (!m?.storage_key) return notFound();
  return serveStored(ctx, m.storage_key, m.content_type ?? 'application/octet-stream', m.file_name ?? 'file');
}

// ── Profile ───────────────────────────────────────────────────────────────────
function profile(ctx: AuthedCtx) {
  const body = html`
    <div class="page-head"><p class="eyebrow">Your account</p>${signOutButton(ctx, 'head')}</div>
    <h1 class="page-title">My profile</h1>
    ${avatarEditor(ctx)}
    <section class="card"><p class="muted">Signed in as ${ctx.session.user.email}.</p></section>
    ${signOutButton(ctx)}`;
  return learnPage(ctx, 'My profile', 'l-profile', body);
}

export function registerLearn(r: Router) {
  r.student('GET', '/learn', home);
  r.student('GET', '/learn/m/:id', moduleView);
  r.student('POST', '/learn/m/:id/finish', toggleFinish);
  r.student('POST', '/learn/m/:id/discuss', discuss);
  r.student('POST', '/learn/discussion/:pid/delete', deleteOwnPost);
  r.student('GET', '/learn/media/:id/:what', (ctx) => serveMedia(ctx, true));
  r.student('POST', '/learn/events', events);
  r.student('GET', '/learn/todo', todo);
  r.student('POST', '/learn/todo/:tid', todoToggle);
  r.student('GET', '/learn/checkins', checkins);
  r.student('GET', '/learn/checkins/new', checkinNew);
  r.student('POST', '/learn/checkins', checkinSubmit);
  r.student('GET', '/learn/checkins/:cid', checkinView);
  r.student('GET', '/learn/ask', ask);
  r.student('POST', '/learn/ask', askSend);
  r.student('POST', '/learn/ask/attach', askAttach);
  r.student('GET', '/learn/ask/poll', askPoll);
  r.student('GET', '/learn/ask/file/:mid', askFile);
  r.student('GET', '/learn/profile', profile);
}

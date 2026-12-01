// Leti Silva Academy — Leti's side (/academy): dashboard, People (the Academy CRM),
// inbox (check-ins, private questions, discussion), and learning analytics.
// Admin-only; nothing here reads or writes bridal data.
import {
  DEFAULT_TEMPLATES,
  ensurePerson,
  getPerson,
  type Person,
  STAGE_LABEL,
  STAGES,
  type Stage,
  sendTemplate,
  setStage,
  summaryLine,
  timeline,
} from '../academy/crm';
import { type Item, KIND_LABEL, listItems, noticeTo } from '../academy/model';
import { randomToken, sha256Hex } from '../crypto';
import { newId, now, stmt } from '../db';
import { firstName, longDate, shortStamp } from '../format';
import { html } from '../html';
import { type AuthedCtx, field, isEmail, json, notFound, page, type Router, redirect } from '../http';
import { chip, csrfField, empty } from '../layout';
import { registerAcademyContent, studioPage } from './academy-content';
import {
  type AMsg,
  askComposer,
  askThread,
  askVersion,
  type Checkin,
  checkinBody,
  insertAsk,
  loadAsk,
  readAttachment,
} from './academy-learn';
import { serveStored } from './records';

const origin = (ctx: AuthedCtx) => ctx.env.PUBLIC_ORIGIN || ctx.url.origin;
const pctClass = (n: number) => `ac-w-${Math.round(Math.max(0, Math.min(100, n)) / 5) * 5}`;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const bar = (n: number) => html`<span class="ac-bar"><i class="${pctClass(n)}"></i></span>`;
const stageTone = (s: Stage) =>
  s === 'active' ? 'ok' : s === 'checkout' ? 'warn' : s === 'lead' ? '' : 'muted';
const dateOf = (iso: string | null | undefined) => (iso ? longDate(iso.slice(0, 10)) : '—');
const monthStart = () => `${now().slice(0, 7)}-01`;
const daysAgo = (d: number) => new Date(Date.now() - d * 86400_000).toISOString();

// ── Dashboard ─────────────────────────────────────────────────────────────────
async function dashboard(ctx: AuthedCtx) {
  const ms = monthStart();
  const [counts, recent, nums] = await Promise.all([
    ctx.db.all<{ stage: Stage; n: number }>('SELECT stage, COUNT(*) AS n FROM academy_people GROUP BY stage'),
    ctx.db.all<Person>(
      'SELECT * FROM academy_people ORDER BY COALESCE(last_activity_at, created_at) DESC LIMIT 6',
    ),
    ctx.db.first<{
      fresh: number;
      churn: number;
      active_week: number;
      awaiting: number;
      unread: number;
      views: number;
      done: number;
      downloads: number;
    }>(
      `SELECT
         (SELECT COUNT(*) FROM academy_people WHERE created_at >= ?1) AS fresh,
         (SELECT COUNT(DISTINCT person_id) FROM academy_timeline WHERE kind = 'stage' AND at >= ?1
            AND (title LIKE '%→ Inactive' OR title LIKE '%→ Opted out')) AS churn,
         (SELECT COUNT(*) FROM students WHERE status = 'active' AND last_active_at >= ?2) AS active_week,
         (SELECT COUNT(*) FROM academy_checkins WHERE reply = '') AS awaiting,
         (SELECT COUNT(*) FROM academy_messages WHERE sender_role = 'student' AND read_at IS NULL) AS unread,
         (SELECT COUNT(*) FROM academy_events WHERE kind = 'view' AND at >= ?3) AS views,
         (SELECT COUNT(*) FROM academy_events WHERE kind = 'complete' AND at >= ?3) AS done,
         (SELECT COUNT(*) FROM academy_events WHERE kind = 'download' AND at >= ?3) AS downloads`,
      ms,
      daysAgo(7),
      daysAgo(30),
    ),
  ]);
  const fresh = { n: nums?.fresh ?? 0 };
  const churn = { n: nums?.churn ?? 0 };
  const activeWeek = { n: nums?.active_week ?? 0 };
  const awaiting = { n: nums?.awaiting ?? 0 };
  const unread = { n: nums?.unread ?? 0 };
  const learning = { views: nums?.views ?? 0, done: nums?.done ?? 0, downloads: nums?.downloads ?? 0 };
  const c = (s: Stage) => counts.find((x) => x.stage === s)?.n ?? 0;
  const stat = (label: string, n: number, href: string, sub = '') =>
    html`<a class="card stat" href="${href}"><span class="stat-label">${label}</span><span class="stat-num">${n}</span>${sub ? html`<span class="stat-sub">${sub}</span>` : ''}</a>`;
  const base = c('active') + c('inactive');
  const body = html`
    <p class="eyebrow">Leti Silva Academy</p>
    <h1 class="page-title">Hello, ${firstName(ctx.session.user.name)}</h1>
    <div class="stats ac-stats">
      ${stat('Active subscribers', c('active'), '/academy/people?stage=active', `${activeWeek?.n ?? 0} learning this week`)}
      ${stat('Leads', c('lead') + c('checkout'), '/academy/people?stage=lead', `${c('checkout')} started checkout`)}
      ${stat('Inactive', c('inactive'), '/academy/people?stage=inactive')}
      ${stat('Opted out', c('optout'), '/academy/people?stage=optout')}
      ${stat('New this month', fresh?.n ?? 0, '/academy/people')}
      ${stat('Churn this month', churn?.n ?? 0, '/academy/people?stage=inactive', base ? `${pct(churn?.n ?? 0, base)}% of subscribers` : '')}
    </div>
    <div class="grid-2">
      <section class="card">
        <div class="card-head"><h2 class="section-title">Waiting on you</h2><a class="text-link" href="/academy/inbox">Inbox →</a></div>
        <ul class="rows">
          <li class="row"><a href="/academy/inbox#checkins">Check-ins to reply to</a><b>${awaiting?.n ?? 0}</b></li>
          <li class="row"><a href="/academy/inbox#questions">Unread questions</a><b>${unread?.n ?? 0}</b></li>
        </ul>
      </section>
      <section class="card">
        <div class="card-head"><h2 class="section-title">Last 30 days</h2><a class="text-link" href="/academy/analytics">Analytics →</a></div>
        <ul class="rows">
          <li class="row"><span>Module views</span><b>${learning?.views ?? 0}</b></li>
          <li class="row"><span>Modules finished</span><b>${learning?.done ?? 0}</b></li>
          <li class="row"><span>Downloads</span><b>${learning?.downloads ?? 0}</b></li>
        </ul>
      </section>
    </div>
    <section class="ac-sec">
      <div class="card-head"><h2 class="section-title">Recent people</h2><a class="text-link" href="/academy/people">Everyone →</a></div>
      ${recent.length ? personRows(recent) : empty('No one yet', 'People appear here when they inquire, start checkout or are invited.')}
    </section>
    <p class="btn-row"><a class="btn btn-line btn-sm" href="/academy/content">Courses &amp; resources</a><a class="btn btn-line btn-sm" href="/academy/setup">Setup &amp; emails</a></p>`;
  return studioPage(ctx, 'Academy', 'a-dashboard', body);
}

// ── People ────────────────────────────────────────────────────────────────────
const personRows = (people: Person[]) =>
  html`<ul class="rows card ac-people">${people.map(
    (p) => html`<li class="row"><a href="/academy/people/${p.id}"><b>${p.name || p.email}</b>
      <span class="sub muted">${p.email}${p.phone ? ` · ${p.phone}` : ''}</span>
      <span class="sub">${summaryLine(p)}</span></a>${chip(STAGE_LABEL[p.stage], stageTone(p.stage))}</li>`,
  )}</ul>`;

async function people(ctx: AuthedCtx) {
  const q = (ctx.url.searchParams.get('q') ?? '').trim().slice(0, 80);
  const stageParam = ctx.url.searchParams.get('stage') ?? '';
  const stage = STAGES.includes(stageParam as Stage) ? (stageParam as Stage) : null;
  const where: string[] = [];
  const params: unknown[] = [];
  if (stage === 'lead') where.push(`stage IN ('lead', 'checkout')`);
  else if (stage) {
    where.push('stage = ?');
    params.push(stage);
  }
  if (q) {
    where.push('(name LIKE ? OR email LIKE ? OR phone LIKE ?)');
    const like = `%${q.replace(/[%_]/g, '')}%`;
    params.push(like, like, like);
  }
  const rows = await ctx.db.all<Person>(
    `SELECT * FROM academy_people ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY COALESCE(last_activity_at, created_at) DESC LIMIT 300`,
    ...params,
  );
  const chips: [string, string][] = [
    ['', 'Everyone'],
    ['active', 'Active'],
    ['lead', 'Leads'],
    ['checkout', 'Checkout started'],
    ['inactive', 'Inactive'],
    ['optout', 'Opted out'],
  ];
  const body = html`
    <div class="page-head"><p class="eyebrow">Academy</p><a class="btn btn-ink btn-sm" href="/academy/people/new">Add a person</a></div>
    <h1 class="page-title">People</h1>
    <form method="get" action="/academy/people" class="stack">
      <label class="searchbar"><span class="vh">Search people</span><input type="search" name="q" value="${q}" placeholder="Search name, email or phone" /></label>
      ${stage ? html`<input type="hidden" name="stage" value="${stage}" />` : ''}
    </form>
    <nav class="chip-row" aria-label="Filter by stage">${chips.map(
      ([k, label]) =>
        html`<a class="fchip-link ${(stage ?? '') === k ? 'on' : ''}" href="/academy/people?${new URLSearchParams({ ...(k ? { stage: k } : {}), ...(q ? { q } : {}) }).toString()}">${label}</a>`,
    )}</nav>
    ${rows.length ? personRows(rows) : empty('No one matches', 'Try another search or stage.')}`;
  return studioPage(ctx, 'People', 'a-people', body);
}

function newPersonForm(ctx: AuthedCtx) {
  const body = html`
    <a class="text-link" href="/academy/people">← People</a>
    <h1 class="page-title gap">Add a person</h1>
    <form method="post" action="/academy/people/new" class="card stack">${csrfField(ctx)}
      <label class="field"><span>Name</span><input name="name" required maxlength="120" /></label>
      <label class="field"><span>Email</span><input name="email" type="email" required maxlength="160" /></label>
      <label class="field"><span>Phone</span><input name="phone" type="tel" maxlength="40" /></label>
      <label class="field"><span>Interested in</span><input name="interest" maxlength="200" /></label>
      <label class="field"><span>Stage</span><select name="stage">${STAGES.filter((s) => s !== 'active' && s !== 'optout').map((s) => html`<option value="${s}">${STAGE_LABEL[s]}</option>`)}</select></label>
      <p class="muted">To give someone access to the Academy, add them and then use “Grant access” on their profile.</p>
      <button class="btn btn-ink">Add</button>
    </form>`;
  return studioPage(ctx, 'Add a person', 'a-people', body);
}

async function createPerson(ctx: AuthedCtx) {
  const email = field(ctx.form, 'email', 160).toLowerCase();
  const name = field(ctx.form, 'name', 120);
  if (!isEmail(email) || name.length < 2) return redirect('/academy/people/new?m=bad-input');
  const admin = await ctx.db.first(`SELECT 1 AS x FROM users WHERE email = ? AND role = 'admin'`, email);
  if (admin) return redirect('/academy/people/new?m=bad-input');
  const s = field(ctx.form, 'stage', 20) as Stage;
  const p = await ensurePerson(ctx.db, {
    email,
    name,
    phone: field(ctx.form, 'phone', 40),
    interest: field(ctx.form, 'interest', 200),
    source: 'Added by Leticia',
    stage: s === 'checkout' || s === 'inactive' ? s : 'lead',
  });
  return redirect(`/academy/people/${p.id}?m=saved`);
}

interface TL {
  kind: string;
  title: string;
  detail: string;
  at: string;
}
const TL_ICON: Record<string, string> = {
  email: '✉︎',
  stage: '◆',
  replied: '↩︎',
  note: '✎',
  meeting: '◷',
  login: '→',
  message: '💬',
  notice: '🔔',
  optout: '✕',
  access: '★',
  inquiry: '✦',
  learning: '▶',
  checkin: '✓',
};

async function profile(ctx: AuthedCtx) {
  const p = await getPerson(ctx.db, ctx.params.id ?? '');
  if (!p) return notFound();
  const uid = p.user_id ?? '';
  // One round trip for the whole profile.
  const r = await ctx.db.batch([
    stmt(
      'SELECT kind, title, detail, at FROM academy_timeline WHERE person_id = ? ORDER BY at DESC, id DESC LIMIT 200',
      p.id,
    ),
    stmt(
      'SELECT id, body, created_at FROM academy_notes WHERE person_id = ? AND deleted_at IS NULL ORDER BY created_at DESC',
      p.id,
    ),
    stmt(
      'SELECT subject, status, automated, created_at, updated_at FROM academy_emails WHERE person_id = ? ORDER BY created_at DESC LIMIT 50',
      p.id,
    ),
    stmt(
      'SELECT id, starts_at, link, note FROM academy_meetings WHERE person_id = ? ORDER BY starts_at DESC',
      p.id,
    ),
    stmt('SELECT status, created_at, last_active_at FROM students WHERE user_id = ?', uid),
    stmt(
      `SELECT e.kind, e.detail, e.at, i.title FROM academy_events e LEFT JOIN academy_items i ON i.id = e.item_id WHERE e.user_id = ? ORDER BY e.at DESC LIMIT 100`,
      uid,
    ),
    stmt('SELECT item_id, max_position, duration, finished_at FROM academy_progress WHERE user_id = ?', uid),
    stmt('SELECT * FROM academy_checkins WHERE user_id = ? ORDER BY created_at DESC LIMIT 20', uid),
    stmt(
      `SELECT * FROM academy_items WHERE deleted_at IS NULL
        ORDER BY CASE kind WHEN 'course' THEN 0 WHEN 'mini' THEN 1 ELSE 2 END, position, created_at`,
    ),
    stmt('SELECT id, title FROM academy_todo_items ORDER BY position, rowid'),
    stmt('SELECT todo_id FROM academy_todo_done WHERE user_id = ?', uid),
    stmt('SELECT COUNT(*) AS n FROM academy_messages WHERE student_id = ?', uid),
    stmt('SELECT id, title FROM academy_products WHERE active = 1 ORDER BY created_at'),
    stmt(
      `SELECT created_at FROM student_invitations WHERE email = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1`,
      p.email,
      now(),
    ),
  ]);
  const tl = r[0] as unknown as TL[];
  const notes = r[1] as unknown as { id: string; body: string; created_at: string }[];
  const emails = r[2] as unknown as {
    subject: string;
    status: string;
    automated: number;
    created_at: string;
  }[];
  const meetings = r[3] as unknown as { id: string; starts_at: string; link: string; note: string }[];
  const student = (r[4]?.[0] ?? null) as {
    status: string;
    created_at: string;
    last_active_at: string | null;
  } | null;
  const events = r[5] as unknown as { kind: string; detail: string; at: string; title: string | null }[];
  const progress = r[6] as unknown as {
    item_id: string;
    max_position: number;
    duration: number;
    finished_at: string | null;
  }[];
  const checkins = r[7] as unknown as Checkin[];
  const items = r[8] as unknown as Item[];
  const todoItems = r[9] as unknown as { id: string; title: string }[];
  const doneSet = new Set((r[10] as unknown as { todo_id: string }[]).map((d) => d.todo_id));
  const todos = {
    total: todoItems.length,
    completed: todoItems.filter((t) => doneSet.has(t.id)).length,
    next: todoItems.find((t) => !doneSet.has(t.id)) ?? null,
  };
  const msgCount = (r[11]?.[0] ?? null) as { n: number } | null;
  const products = r[12] as unknown as { id: string; title: string }[];
  const inviteRow = (r[13]?.[0] ?? null) as { created_at: string } | null;
  const EV: Record<string, string> = {
    view: 'Opened',
    complete: 'Finished',
    download: 'Downloaded from',
    click: 'Clicked',
    play: 'Played',
    ended: 'Watched to the end of',
    q25: 'Watched 25% of',
    q50: 'Watched 50% of',
    q75: 'Watched 75% of',
    q100: 'Watched all of',
  };
  const merged: TL[] = [
    ...tl,
    ...events.map((e) => ({
      kind: 'learning',
      title: `${EV[e.kind] ?? e.kind} ${e.title ?? ''}`.trim(),
      detail: e.detail,
      at: e.at,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const isActive = student?.status === 'active';
  const invite = isActive ? null : inviteRow;
  const prog = new Map(progress.map((x) => [x.item_id, x]));
  const modules = items.filter((i) => i.kind !== 'resource');
  const tplOptions = DEFAULT_TEMPLATES.filter((t) => !t.key.startsWith('task_')).map(
    (t) => html`<option value="${t.key}" ${t.key === 'oneoff' ? html`selected` : ''}>${t.label}</option>`,
  );
  const lastReply = p.last_reply_at ? dateOf(p.last_reply_at) : 'No reply yet';
  const body = html`
    <a class="text-link" href="/academy/people">← People</a>
    <div class="page-head gap"><p class="eyebrow">${STAGE_LABEL[p.stage]}${p.source ? ` · ${p.source}` : ''}</p>${chip(STAGE_LABEL[p.stage], stageTone(p.stage))}</div>
    <h1 class="page-title">${p.name || p.email}</h1>
    <p class="lede">${summaryLine(p)}</p>
    <div class="stats ac-stats">
      <div class="card stat"><span class="stat-label">Last contacted</span><span class="stat-num sm">${dateOf(p.last_contacted_at)}</span></div>
      <div class="card stat"><span class="stat-label">Times reached out</span><span class="stat-num">${p.contact_count}</span></div>
      <div class="card stat"><span class="stat-label">Last reply</span><span class="stat-num sm">${lastReply}</span></div>
      <div class="card stat"><span class="stat-label">Next follow-up</span><span class="stat-num sm">${p.paused || !p.next_followup_at ? (p.paused ? 'Paused' : '—') : dateOf(p.next_followup_at)}</span></div>
    </div>
    <div class="grid-2 grid-wide-left">
      <div class="stack">
        <section class="card stack">
          <p class="eyebrow">Contact</p>
          <form method="post" action="/academy/people/${p.id}/contact" class="form-grid">${csrfField(ctx)}
            <label class="field"><span>Name</span><input name="name" value="${p.name}" maxlength="120" /></label>
            <label class="field"><span>Email</span><input value="${p.email}" readonly /></label>
            <label class="field"><span>Phone</span><input name="phone" value="${p.phone}" type="tel" maxlength="40" /></label>
            <label class="field"><span>Interested in</span><input name="interest" value="${p.interest}" maxlength="200" /></label>
            <button class="btn btn-line btn-sm">Save contact</button>
          </form>
        </section>

        <section class="card stack" id="access">
          <p class="eyebrow">Academy access</p>
          ${
            isActive
              ? html`<p>Has access since ${dateOf(student?.created_at)} · last active ${dateOf(student?.last_active_at)}.</p>
                <div class="btn-row">
                  ${uid ? html`<a class="btn btn-line btn-sm" href="/academy/ask/${uid}">Messages${msgCount?.n ? ` (${msgCount.n})` : ''}</a>` : ''}
                  <form method="post" action="/academy/people/${p.id}/revoke">${csrfField(ctx)}<button class="btn btn-line btn-sm btn-danger" data-confirm="Remove ${p.name || p.email}’s access to the Academy?">Remove access</button></form>
                </div>`
              : html`<form method="post" action="/academy/people/${p.id}/grant" class="stack">${csrfField(ctx)}
                  ${
                    invite
                      ? html`<p>${chip('Invitation sent', 'warn')} ${dateOf(invite.created_at)} — waiting for her to open her welcome email.</p>`
                      : html`<p class="muted">Payments are off for now — granting access here enrols her by hand and emails her the welcome with her portal link.</p>`
                  }
                  ${!invite && products.length ? html`<label class="field"><span>Product</span><select name="product_id">${products.map((x) => html`<option value="${x.id}">${x.title}</option>`)}</select></label>` : ''}
                  <button class="btn ${invite ? 'btn-line' : 'btn-ink'} btn-sm">${invite ? 'Resend the welcome' : html`Grant access &amp; send welcome`}</button></form>`
          }
        </section>

        ${
          isActive
            ? html`<section class="card">
                <p class="eyebrow">Courses</p>
                <ul class="rows">${modules.map((m) => {
                  const g = prog.get(m.id);
                  const watched = g?.duration ? pct(g.max_position, g.duration) : 0;
                  return html`<li class="row"><span>${m.title}<span class="sub muted">${g?.finished_at ? `Finished ${dateOf(g.finished_at)}` : g ? `${watched}% watched` : 'Not started'}</span></span>${bar(g?.finished_at ? 100 : watched)}</li>`;
                })}</ul>
                <p class="eyebrow gap">To-do · ${todos.completed} of ${todos.total} done</p>${bar(pct(todos.completed, todos.total))}
                ${todos.next ? html`<p class="muted">Next: ${todos.next.title}</p>` : ''}
              </section>
              <section class="card">
                <p class="eyebrow">Check-ins</p>
                ${checkins.length ? html`<ul class="rows">${checkins.map((c) => html`<li class="row"><a href="/academy/checkins/${c.id}">${longDate(c.created_at.slice(0, 10))}</a>${c.reply ? chip('Replied', 'ok') : chip('Awaiting reply', 'warn')}</li>`)}</ul>` : html`<p class="muted">No check-ins yet.</p>`}
              </section>`
            : ''
        }

        <section class="card stack" id="timeline">
          <p class="eyebrow">Timeline</p>
          ${
            merged.length
              ? html`<ol class="ac-timeline">${merged.slice(0, 200).map(
                  (
                    t,
                  ) => html`<li class="ac-tl-${t.kind}"><span class="ac-tl-icon" aria-hidden="true">${TL_ICON[t.kind] ?? '·'}</span>
                    <span><b>${t.title}</b>${t.detail ? html`<span class="sub muted">${t.detail}</span>` : ''}<time>${shortStamp(t.at)}</time></span></li>`,
                )}</ol>`
              : html`<p class="muted">Nothing yet.</p>`
          }
        </section>
      </div>

      <div class="stack">
        <section class="card stack">
          <p class="eyebrow">Stage &amp; automation</p>
          <form method="post" action="/academy/people/${p.id}/stage" class="stack">${csrfField(ctx)}
            <label class="field"><span>Stage</span><select name="stage">${STAGES.map((s) => html`<option value="${s}" ${s === p.stage ? html`selected` : ''}>${STAGE_LABEL[s]}</option>`)}</select></label>
            <button class="btn btn-line btn-sm">Change stage</button></form>
          <form method="post" action="/academy/people/${p.id}/pause">${csrfField(ctx)}
            <button class="btn btn-line btn-sm">${p.paused ? 'Resume automated emails' : 'Pause automated emails'}</button></form>
        </section>

        <section class="card stack">
          <p class="eyebrow">Send an email</p>
          <form method="post" action="/academy/people/${p.id}/email" class="stack">${csrfField(ctx)}
            <label class="field"><span>Template</span><select name="template">${tplOptions}</select></label>
            <label class="field"><span>Subject (optional — overrides the template)</span><input name="subject" maxlength="200" /></label>
            <label class="field"><span>Message (optional — overrides the template)</span><textarea name="body" rows="5" maxlength="8000"></textarea></label>
            <button class="btn btn-ink btn-sm" ${p.stage === 'optout' ? html`disabled` : ''}>Send</button>
            ${p.stage === 'optout' ? html`<small class="muted">She unsubscribed — only her welcome and meeting invites can be sent.</small>` : ''}
          </form>
        </section>

        <section class="card stack" id="meetings">
          <p class="eyebrow">Meetings</p>
          ${meetings.length ? html`<ul class="rows">${meetings.map((m) => html`<li class="row"><span>${m.starts_at.replace('T', ' · ')}${m.note ? html`<span class="sub muted">${m.note}</span>` : ''}</span>${m.link ? html`<a class="text-link" href="${m.link}" target="_blank" rel="noopener">Link</a>` : ''}</li>`)}</ul>` : ''}
          <form method="post" action="/academy/people/${p.id}/meeting" class="stack">${csrfField(ctx)}
            <label class="field"><span>Date &amp; time</span><input name="starts_at" type="datetime-local" required /></label>
            <label class="field"><span>Meeting link</span><input name="link" type="url" maxlength="400" placeholder="https://zoom.us/…" /></label>
            <label class="field"><span>Note</span><input name="note" maxlength="300" /></label>
            <button class="btn btn-ink btn-sm">Schedule &amp; invite</button></form>
        </section>

        <section class="card stack" id="notes">
          <p class="eyebrow">Private notes</p>
          <form method="post" action="/academy/people/${p.id}/note" class="stack">${csrfField(ctx)}
            <label class="field"><span class="vh">Note</span><textarea name="body" rows="3" maxlength="4000" required placeholder="Only you can see these."></textarea></label>
            <button class="btn btn-line btn-sm">Add note</button></form>
          ${notes.map(
            (
              n,
            ) => html`<div class="ac-note"><p class="prose">${n.body}</p><small class="muted">${shortStamp(n.created_at)}</small>
              <form method="post" action="/academy/people/${p.id}/note/${n.id}/delete">${csrfField(ctx)}<button class="text-link" data-confirm="Delete this note?">Delete</button></form></div>`,
          )}
        </section>

        <section class="card">
          <p class="eyebrow">Emails</p>
          ${emails.length ? html`<ul class="rows">${emails.map((e) => html`<li class="row"><span>${e.subject}<span class="sub muted">${shortStamp(e.created_at)}${e.automated ? ' · automated' : ''}</span></span>${chip(e.status, e.status === 'bounced' || e.status === 'complained' || e.status === 'failed' ? 'warn' : e.status === 'opened' || e.status === 'clicked' || e.status === 'delivered' ? 'ok' : 'muted')}</li>`)}</ul>` : html`<p class="muted">None yet.</p>`}
        </section>
      </div>
    </div>`;
  return studioPage(ctx, p.name || p.email, 'a-people', body);
}

const back = (p: { id: string }, anchor = '') =>
  redirect(`/academy/people/${p.id}?m=saved${anchor ? `#${anchor}` : ''}`);
async function withPerson(ctx: AuthedCtx, fn: (p: Person) => Promise<Response>) {
  const p = await getPerson(ctx.db, ctx.params.id ?? '');
  return p ? fn(p) : notFound();
}

const saveContact = (ctx: AuthedCtx) =>
  withPerson(ctx, async (p) => {
    await ctx.db.run(
      'UPDATE academy_people SET name = ?, phone = ?, interest = ? WHERE id = ?',
      field(ctx.form, 'name', 120) || p.name,
      field(ctx.form, 'phone', 40),
      field(ctx.form, 'interest', 200),
      p.id,
    );
    return back(p);
  });

const changeStage = (ctx: AuthedCtx) =>
  withPerson(ctx, async (p) => {
    const s = field(ctx.form, 'stage', 20) as Stage;
    if (!STAGES.includes(s)) return redirect(`/academy/people/${p.id}?m=bad-input`);
    await setStage(ctx.db, p, s, 'Changed by Leticia');
    if (s === 'optout') await ctx.db.run('UPDATE academy_people SET paused = 1 WHERE id = ?', p.id);
    return back(p);
  });

const togglePause = (ctx: AuthedCtx) =>
  withPerson(ctx, async (p) => {
    await ctx.db.run('UPDATE academy_people SET paused = ? WHERE id = ?', p.paused ? 0 : 1, p.id);
    await timeline(ctx.db, p.id, 'stage', p.paused ? 'Automated emails resumed' : 'Automated emails paused');
    return back(p);
  });

const grant = (ctx: AuthedCtx) =>
  withPerson(ctx, async (p) => {
    const admin = await ctx.db.first(`SELECT 1 AS x FROM users WHERE email = ? AND role = 'admin'`, p.email);
    if (admin) return redirect(`/academy/people/${p.id}?m=bad-input`);
    const user = await ctx.db.first<{ id: string }>(
      `SELECT id FROM users WHERE email = ? AND role = 'client'`,
      p.email,
    );
    let link = `${origin(ctx)}/login`;
    if (user) {
      await ctx.db.run(
        `INSERT INTO students (user_id, status, created_at, last_active_at) VALUES (?, 'active', ?, NULL)
         ON CONFLICT (user_id) DO UPDATE SET status = 'active'`,
        user.id,
        now(),
      );
      await ctx.db.run('UPDATE academy_people SET user_id = ? WHERE id = ?', user.id, p.id);
    } else {
      const token = randomToken(24);
      await ctx.db.run(
        `UPDATE student_invitations SET revoked_at = ? WHERE email = ? AND accepted_at IS NULL AND revoked_at IS NULL`,
        now(),
        p.email,
      );
      await ctx.db.run(
        `INSERT INTO student_invitations (id, email, name, token_hash, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        newId(),
        p.email,
        p.name || p.email,
        await sha256Hex(token),
        new Date(Date.now() + 30 * 86400_000).toISOString(),
        ctx.session.user.id,
        now(),
      );
      link = `${origin(ctx)}/learn/join/${token}`;
    }
    const productId = field(ctx.form, 'product_id', 40);
    const uid = user?.id;
    if (uid)
      await ctx.db.run(
        `INSERT INTO academy_enrollments (id, user_id, product_id, source, created_at) VALUES (?, ?, ?, 'manual', ?)`,
        newId(),
        uid,
        productId && (await ctx.db.first('SELECT 1 AS x FROM academy_products WHERE id = ?', productId))
          ? productId
          : null,
        now(),
      );
    await setStage(ctx.db, p, 'active', 'Access granted by Leticia');
    await timeline(ctx.db, p.id, 'access', 'Access granted');
    const fresh = (await getPerson(ctx.db, p.id)) as Person;
    await sendTemplate(ctx, origin(ctx), fresh, 'welcome', { portal_link: link });
    return back(p, 'access');
  });

const revoke = (ctx: AuthedCtx) =>
  withPerson(ctx, async (p) => {
    if (p.user_id) {
      await ctx.db.run(`UPDATE students SET status = 'disabled' WHERE user_id = ?`, p.user_id);
      await ctx.db.run(
        'UPDATE academy_enrollments SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
        now(),
        p.user_id,
      );
      // End her open sessions so access stops right away.
      await ctx.db.run(
        `DELETE FROM sessions WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM weddings w WHERE w.client_user_id = ?)`,
        p.user_id,
        p.user_id,
      );
    }
    await ctx.db.run(
      `UPDATE student_invitations SET revoked_at = ? WHERE email = ? AND accepted_at IS NULL AND revoked_at IS NULL`,
      now(),
      p.email,
    );
    await setStage(ctx.db, p, 'inactive', 'Access removed by Leticia');
    await timeline(ctx.db, p.id, 'access', 'Access removed');
    return back(p, 'access');
  });

const oneOff = (ctx: AuthedCtx) =>
  withPerson(ctx, async (p) => {
    const key = field(ctx.form, 'template', 40);
    if (!DEFAULT_TEMPLATES.some((t) => t.key === key)) return redirect(`/academy/people/${p.id}?m=bad-input`);
    const r = await sendTemplate(
      ctx,
      origin(ctx),
      p,
      key,
      {},
      { subject: field(ctx.form, 'subject', 200), body: field(ctx.form, 'body', 8000) },
    );
    return redirect(`/academy/people/${p.id}?m=${r === 'opted-out' ? 'bad-input' : 'sent'}`);
  });

const meeting = (ctx: AuthedCtx) =>
  withPerson(ctx, async (p) => {
    const startsAt = field(ctx.form, 'starts_at', 20);
    const link = field(ctx.form, 'link', 400);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(startsAt) || (link && !/^https:\/\//i.test(link)))
      return redirect(`/academy/people/${p.id}?m=bad-input#meetings`);
    const note = field(ctx.form, 'note', 300);
    await ctx.db.run(
      'INSERT INTO academy_meetings (id, person_id, starts_at, link, note, invited_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      newId(),
      p.id,
      startsAt,
      link,
      note,
      now(),
      now(),
    );
    const when = `${longDate(startsAt.slice(0, 10))} at ${startsAt.slice(11)}`;
    await timeline(ctx.db, p.id, 'meeting', `Meeting scheduled for ${when}`, note);
    await sendTemplate(ctx, origin(ctx), p, 'meeting', {
      meeting_time: when,
      meeting_link: link || '(Leticia will send the link)',
    });
    if (p.user_id) {
      const u = await ctx.db.first<{ id: string; email: string }>(
        'SELECT id, email FROM users WHERE id = ?',
        p.user_id,
      );
      if (u)
        await noticeTo(
          ctx,
          origin(ctx),
          u,
          { kind: 'academy_meeting', title: `Meeting with Leticia · ${when}`, body: note, href: '/learn' },
          false,
        );
    }
    return back(p, 'meetings');
  });

const addNote = (ctx: AuthedCtx) =>
  withPerson(ctx, async (p) => {
    const body = field(ctx.form, 'body', 4000);
    if (body)
      await ctx.db.run(
        'INSERT INTO academy_notes (id, person_id, body, created_at) VALUES (?, ?, ?, ?)',
        newId(),
        p.id,
        body,
        now(),
      );
    return back(p, 'notes');
  });

const deleteNote = (ctx: AuthedCtx) =>
  withPerson(ctx, async (p) => {
    await ctx.db.run(
      'UPDATE academy_notes SET deleted_at = ? WHERE id = ? AND person_id = ?',
      now(),
      ctx.params.nid ?? '',
      p.id,
    );
    return back(p, 'notes');
  });

// ── Inbox ─────────────────────────────────────────────────────────────────────
async function inbox(ctx: AuthedCtx) {
  const [awaiting, replied, convos, posts] = await Promise.all([
    ctx.db.all<{ id: string; created_at: string; name: string }>(
      `SELECT c.id, c.created_at, u.name FROM academy_checkins c JOIN users u ON u.id = c.user_id WHERE c.reply = '' ORDER BY c.created_at`,
    ),
    ctx.db.all<{ id: string; created_at: string; name: string }>(
      `SELECT c.id, c.created_at, u.name FROM academy_checkins c JOIN users u ON u.id = c.user_id WHERE c.reply <> '' ORDER BY c.created_at DESC LIMIT 10`,
    ),
    ctx.db.all<{ student_id: string; name: string; last: string; body: string; unread: number }>(
      `SELECT m.student_id, u.name, MAX(m.created_at) AS last,
              (SELECT body FROM academy_messages x WHERE x.student_id = m.student_id ORDER BY created_at DESC, rowid DESC LIMIT 1) AS body,
              SUM(m.sender_role = 'student' AND m.read_at IS NULL) AS unread
         FROM academy_messages m JOIN users u ON u.id = m.student_id GROUP BY m.student_id ORDER BY last DESC LIMIT 100`,
    ),
    ctx.db.all<{ item_id: string; title: string; name: string; body: string; created_at: string }>(
      `SELECT d.item_id, i.title, u.name, d.body, d.created_at FROM academy_discussion d JOIN academy_items i ON i.id = d.item_id JOIN users u ON u.id = d.user_id
        WHERE d.role = 'student' AND d.deleted_at IS NULL ORDER BY d.created_at DESC LIMIT 15`,
    ),
  ]);
  const students = await ctx.db.all<{ user_id: string; name: string }>(
    `SELECT s.user_id, u.name FROM students s JOIN users u ON u.id = s.user_id WHERE s.status = 'active' ORDER BY u.name`,
  );
  const body = html`
    <p class="eyebrow">Academy</p>
    <h1 class="page-title">Inbox</h1>
    <section class="ac-sec" id="checkins">
      <h2 class="section-title">Check-ins awaiting your reply</h2>
      ${awaiting.length ? html`<ul class="rows card">${awaiting.map((c) => html`<li class="row"><a href="/academy/checkins/${c.id}">${c.name}<span class="sub muted">${longDate(c.created_at.slice(0, 10))}</span></a>${chip('Reply', 'warn')}</li>`)}</ul>` : empty('All caught up', 'New check-ins appear here.')}
      ${replied.length ? html`<details class="card"><summary>Recently replied</summary><ul class="rows">${replied.map((c) => html`<li class="row"><a href="/academy/checkins/${c.id}">${c.name}<span class="sub muted">${longDate(c.created_at.slice(0, 10))}</span></a></li>`)}</ul></details>` : ''}
    </section>
    <section class="ac-sec" id="questions">
      <h2 class="section-title">Private questions</h2>
      ${
        convos.length
          ? html`<ul class="m-list card">${convos.map(
              (
                c,
              ) => html`<li><a href="/academy/ask/${c.student_id}">${c.unread ? html`<i class="m-dot" aria-label="Unread"></i>` : html`<i class="m-dot-space"></i>`}
                <span class="m-meta"><b>${c.name}</b><span class="muted">${c.body || 'Attachment'}</span></span><time>${shortStamp(c.last)}</time></a></li>`,
            )}</ul>`
          : empty('No messages yet', 'When a student asks you something, it appears here.')
      }
      ${students.length ? html`<form method="get" action="/academy/ask" class="btn-row"><label class="field"><span>Start a conversation</span><select name="to">${students.map((s) => html`<option value="${s.user_id}">${s.name}</option>`)}</select></label><button class="btn btn-line btn-sm">Open</button></form>` : ''}
    </section>
    <section class="ac-sec">
      <h2 class="section-title">Latest discussion</h2>
      ${posts.length ? html`<ul class="rows card">${posts.map((d) => html`<li class="row"><a href="/academy/content/${d.item_id}#discussion">${d.name} on ${d.title}<span class="sub muted">${d.body.slice(0, 140)}</span></a><time class="muted">${shortStamp(d.created_at)}</time></li>`)}</ul>` : empty('No posts yet', 'Questions under modules appear here.')}
    </section>`;
  return studioPage(ctx, 'Inbox', 'a-inbox', body);
}

async function checkinView(ctx: AuthedCtx) {
  const c = await ctx.db.first<Checkin & { user_id: string; name: string }>(
    `SELECT c.*, u.name FROM academy_checkins c JOIN users u ON u.id = c.user_id WHERE c.id = ?`,
    ctx.params.cid ?? '',
  );
  if (!c) return notFound();
  const person = await ctx.db.first<{ id: string }>(
    'SELECT id FROM academy_people WHERE user_id = ?',
    c.user_id,
  );
  const body = html`
    <a class="text-link" href="/academy/inbox#checkins">← Inbox</a>
    <p class="eyebrow gap">Check-in · ${longDate(c.created_at.slice(0, 10))}</p>
    <h1 class="page-title">${c.name}</h1>
    ${person ? html`<p><a class="text-link" href="/academy/people/${person.id}">Open her profile →</a></p>` : ''}
    ${checkinBody(c)}
    <form method="post" action="/academy/checkins/${c.id}/reply" class="card stack">${csrfField(ctx)}
      <label class="field"><span>${c.reply ? 'Edit your reply' : 'Your reply'}</span><textarea name="reply" rows="6" maxlength="8000" required>${c.reply}</textarea></label>
      <button class="btn btn-ink btn-sm">${c.reply ? 'Update reply' : 'Send reply'}</button></form>`;
  return studioPage(ctx, 'Check-in', 'a-inbox', body);
}

async function checkinReply(ctx: AuthedCtx) {
  const c = await ctx.db.first<{ id: string; user_id: string; reply: string }>(
    'SELECT id, user_id, reply FROM academy_checkins WHERE id = ?',
    ctx.params.cid ?? '',
  );
  if (!c) return notFound();
  const reply = field(ctx.form, 'reply', 8000);
  if (!reply) return redirect(`/academy/checkins/${c.id}?m=bad-input`);
  await ctx.db.run('UPDATE academy_checkins SET reply = ?, replied_at = ? WHERE id = ?', reply, now(), c.id);
  const u = await ctx.db.first<{ id: string; email: string }>(
    'SELECT id, email FROM users WHERE id = ?',
    c.user_id,
  );
  if (u && !c.reply)
    ctx.defer(
      noticeTo(ctx, origin(ctx), u, {
        kind: 'academy_checkin',
        title: 'Leticia replied to your check-in',
        body: reply.slice(0, 200),
        href: `/learn/checkins/${c.id}`,
      }),
    );
  return redirect(`/academy/checkins/${c.id}?m=saved`);
}

// ── Private conversation with one student ─────────────────────────────────────
async function studentFor(ctx: AuthedCtx, uid: string) {
  return ctx.db.first<{ id: string; name: string; email: string }>(
    `SELECT u.id, u.name, u.email FROM users u JOIN students s ON s.user_id = u.id WHERE u.id = ?`,
    uid,
  );
}

async function askOpen(ctx: AuthedCtx) {
  const to = ctx.url.searchParams.get('to') ?? '';
  return (await studentFor(ctx, to)) ? redirect(`/academy/ask/${to}`) : notFound();
}

async function askView(ctx: AuthedCtx) {
  const s = await studentFor(ctx, ctx.params.uid ?? '');
  if (!s) return notFound();
  await ctx.db.run(
    `UPDATE academy_messages SET read_at = ? WHERE student_id = ? AND sender_role = 'student' AND read_at IS NULL`,
    now(),
    s.id,
  );
  const [msgs, version, person] = await Promise.all([
    loadAsk(ctx, s.id),
    askVersion(ctx, s.id),
    ctx.db.first<{ id: string }>('SELECT id FROM academy_people WHERE user_id = ?', s.id),
  ]);
  const base = `/academy/ask/${s.id}`;
  const body = html`
    <a class="text-link" href="/academy/inbox#questions">← Inbox</a>
    <div class="page-head gap"><h1 class="page-title">${s.name}</h1>${person ? html`<a class="text-link" href="/academy/people/${person.id}">Profile →</a>` : ''}</div>
    <section class="m-screen ac-ask" data-thread-screen data-poll="${base}/poll" data-react-base="${base}/react">
      ${askThread(msgs, 'admin', base, version)}
      ${askComposer(base)}
    </section>`;
  return studioPage(ctx, s.name, 'a-inbox', body);
}

async function askSend(ctx: AuthedCtx) {
  const s = await studentFor(ctx, ctx.params.uid ?? '');
  if (!s) return notFound();
  const body = field(ctx.form, 'body', 4000);
  if (!body) return json({ ok: false }, 400);
  await insertAsk(ctx, s.id, 'admin', body);
  ctx.defer(afterAdminMessage(ctx, s, body));
  return (ctx.req.headers.get('accept') ?? '').includes('application/json')
    ? json({ ok: true })
    : redirect(`/academy/ask/${s.id}`);
}

async function afterAdminMessage(ctx: AuthedCtx, s: { id: string; email: string }, body: string) {
  await noticeTo(ctx, origin(ctx), s, {
    kind: 'academy_message',
    title: 'Leticia replied to you',
    body: body.slice(0, 200),
    href: '/learn/ask',
  });
  const person = await ctx.db.first<{ id: string }>('SELECT id FROM academy_people WHERE user_id = ?', s.id);
  if (person) await timeline(ctx.db, person.id, 'message', 'You sent a message', body.slice(0, 200));
}

async function askAttach(ctx: AuthedCtx) {
  const s = await studentFor(ctx, ctx.params.uid ?? '');
  if (!s) return notFound();
  const r = await readAttachment(ctx, `academy/ask/${s.id}`);
  if (r.error) return r.error;
  await insertAsk(ctx, s.id, 'admin', '', r.file);
  ctx.defer(afterAdminMessage(ctx, s, 'Sent you a file'));
  return json({ ok: true });
}

async function askPoll(ctx: AuthedCtx) {
  const s = await studentFor(ctx, ctx.params.uid ?? '');
  if (!s) return notFound();
  await ctx.db.run(
    `UPDATE academy_messages SET read_at = ? WHERE student_id = ? AND sender_role = 'student' AND read_at IS NULL`,
    now(),
    s.id,
  );
  const version = await askVersion(ctx, s.id);
  if (version === (ctx.url.searchParams.get('v') ?? '')) return new Response(null, { status: 204 });
  return page(askThread(await loadAsk(ctx, s.id), 'admin', `/academy/ask/${s.id}`, version));
}

async function askFile(ctx: AuthedCtx) {
  const m = await ctx.db.first<AMsg>(
    'SELECT * FROM academy_messages WHERE id = ? AND student_id = ?',
    ctx.params.mid ?? '',
    ctx.params.uid ?? '',
  );
  if (!m?.storage_key) return notFound();
  return serveStored(ctx, m.storage_key, m.content_type ?? 'application/octet-stream', m.file_name ?? 'file');
}

// ── Analytics ─────────────────────────────────────────────────────────────────
async function analytics(ctx: AuthedCtx) {
  const [items, per, prog, active, todo, students] = await Promise.all([
    listItems(ctx.db, { publishedOnly: false }),
    ctx.db.all<{ item_id: string; kind: string; n: number; u: number }>(
      `SELECT item_id, kind, COUNT(*) AS n, COUNT(DISTINCT user_id) AS u FROM academy_events WHERE item_id IS NOT NULL GROUP BY item_id, kind`,
    ),
    ctx.db.all<{ item_id: string; avg: number; finished: number; started: number }>(
      `SELECT item_id, AVG(CASE WHEN duration > 0 THEN MIN(1.0, max_position * 1.0 / duration) END) * 100 AS avg,
              SUM(finished_at IS NOT NULL) AS finished, COUNT(*) AS started FROM academy_progress GROUP BY item_id`,
    ),
    ctx.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM students WHERE status = 'active'`),
    ctx.db.first<{ done: number; total: number }>(
      `SELECT (SELECT COUNT(*) FROM academy_todo_done d JOIN students s ON s.user_id = d.user_id AND s.status = 'active') AS done,
              (SELECT COUNT(*) FROM academy_todo_items) * (SELECT COUNT(*) FROM students WHERE status = 'active') AS total`,
    ),
    ctx.db.all<{
      user_id: string;
      name: string;
      last_active_at: string | null;
      finished: number;
      done: number;
      person_id: string | null;
    }>(
      `SELECT s.user_id, u.name, s.last_active_at,
              (SELECT COUNT(*) FROM academy_progress g WHERE g.user_id = s.user_id AND g.finished_at IS NOT NULL) AS finished,
              (SELECT COUNT(*) FROM academy_todo_done d WHERE d.user_id = s.user_id) AS done,
              (SELECT id FROM academy_people p WHERE p.user_id = s.user_id) AS person_id
         FROM students s JOIN users u ON u.id = s.user_id WHERE s.status = 'active' ORDER BY s.last_active_at DESC`,
    ),
  ]);
  const ev = (id: string, kind: string) => per.find((x) => x.item_id === id && x.kind === kind);
  const totalTodos =
    (await ctx.db.first<{ n: number }>('SELECT COUNT(*) AS n FROM academy_todo_items'))?.n ?? 0;
  const modules = items.filter((i) => i.kind !== 'resource');
  const resources = items.filter((i) => i.kind === 'resource');
  const body = html`
    <p class="eyebrow">Academy</p>
    <h1 class="page-title">Analytics</h1>
    <div class="stats ac-stats">
      <div class="card stat"><span class="stat-label">Active students</span><span class="stat-num">${active?.n ?? 0}</span></div>
      <div class="card stat"><span class="stat-label">To-do completion</span><span class="stat-num">${pct(todo?.done ?? 0, todo?.total ?? 0)}%</span></div>
    </div>
    <section class="ac-sec">
      <h2 class="section-title">Modules</h2>
      <div class="table-wrap card"><table class="ac-table">
        <thead><tr><th>Module</th><th>Views</th><th>Viewers</th><th>Avg watched</th><th>Finished</th><th>25%</th><th>50%</th><th>75%</th><th>100%</th><th>Downloads</th><th>Clicks</th></tr></thead>
        <tbody>${modules.map((i) => {
          const g = prog.find((x) => x.item_id === i.id);
          const viewers = ev(i.id, 'view')?.u ?? 0;
          const q = (k: string) => `${pct(ev(i.id, k)?.u ?? 0, viewers)}%`;
          return html`<tr><th scope="row"><a href="/academy/content/${i.id}">${i.title}</a><span class="sub muted">${KIND_LABEL[i.kind]}</span></th>
            <td>${ev(i.id, 'view')?.n ?? 0}</td><td>${viewers}</td><td>${Math.round(g?.avg ?? 0)}% ${bar(g?.avg ?? 0)}</td>
            <td>${g?.finished ?? 0}${viewers ? ` (${pct(g?.finished ?? 0, viewers)}%)` : ''}</td>
            <td>${q('q25')}</td><td>${q('q50')}</td><td>${q('q75')}</td><td>${q('q100')}</td>
            <td>${ev(i.id, 'download')?.n ?? 0}</td><td>${ev(i.id, 'click')?.n ?? 0}</td></tr>`;
        })}</tbody></table></div>
    </section>
    <section class="ac-sec">
      <h2 class="section-title">Resources</h2>
      <ul class="rows card">${resources.map((i) => html`<li class="row"><span>${i.title}</span><span>${ev(i.id, 'download')?.n ?? 0} downloads · ${ev(i.id, 'download')?.u ?? 0} people</span></li>`)}</ul>
    </section>
    <section class="ac-sec">
      <h2 class="section-title">Students</h2>
      ${
        students.length
          ? html`<div class="table-wrap card"><table class="ac-table">
              <thead><tr><th>Student</th><th>Last active</th><th>Modules finished</th><th>To-do</th></tr></thead>
              <tbody>${students.map(
                (
                  s,
                ) => html`<tr><th scope="row">${s.person_id ? html`<a href="/academy/people/${s.person_id}#timeline">${s.name}</a>` : s.name}</th>
                <td>${dateOf(s.last_active_at)}</td><td>${s.finished} of ${modules.length}</td><td>${s.done} of ${totalTodos} ${bar(pct(s.done, totalTodos))}</td></tr>`,
              )}</tbody></table></div>`
          : empty('No students yet', 'Grant someone access from People.')
      }
    </section>`;
  return studioPage(ctx, 'Analytics', 'a-analytics', body);
}

export function registerAcademyAdmin(r: Router) {
  r.admin('GET', '/academy', dashboard);
  r.admin('GET', '/academy/people', people);
  r.admin('GET', '/academy/people/new', newPersonForm);
  r.admin('POST', '/academy/people/new', createPerson);
  r.admin('GET', '/academy/people/:id', profile);
  r.admin('POST', '/academy/people/:id/contact', saveContact);
  r.admin('POST', '/academy/people/:id/stage', changeStage);
  r.admin('POST', '/academy/people/:id/pause', togglePause);
  r.admin('POST', '/academy/people/:id/grant', grant);
  r.admin('POST', '/academy/people/:id/revoke', revoke);
  r.admin('POST', '/academy/people/:id/email', oneOff);
  r.admin('POST', '/academy/people/:id/meeting', meeting);
  r.admin('POST', '/academy/people/:id/note', addNote);
  r.admin('POST', '/academy/people/:id/note/:nid/delete', deleteNote);
  r.admin('GET', '/academy/inbox', inbox);
  r.admin('GET', '/academy/checkins/:cid', checkinView);
  r.admin('POST', '/academy/checkins/:cid/reply', checkinReply);
  r.admin('GET', '/academy/ask', askOpen);
  r.admin('GET', '/academy/ask/:uid', askView);
  r.admin('POST', '/academy/ask/:uid', askSend);
  r.admin('POST', '/academy/ask/:uid/attach', askAttach);
  r.admin('GET', '/academy/ask/:uid/poll', askPoll);
  r.admin('GET', '/academy/ask/:uid/file/:mid', askFile);
  r.admin('GET', '/academy/analytics', analytics);
  registerAcademyContent(r);
}

// Inquiries — Leti's bridal inbox inside the portal. Admin-only, plus two public doors:
// the website's server-to-server copy (/intake/inquiry, shared secret) and the bride's
// one-tap "local or destination?" answer (/choose/:token/:category).
import { rateLimit, sendInvitation } from '../auth';
import { safeEqual, sha256Hex } from '../crypto';
import { newId, now, stmt } from '../db';
import { sendMail } from '../email';
import { isIsoDate, longDate, shortStamp } from '../format';
import { html, type SafeHtml } from '../html';
import {
  type AuthedCtx,
  type Ctx,
  field,
  isEmail,
  json,
  messagePage,
  notFound,
  page,
  plainDocument,
  type Router,
  redirect,
} from '../http';
import {
  automationSettings,
  autoRespond,
  createInquiry,
  DECLINE_REASONS,
  declineText,
  getInquiry,
  INQUIRY_STATUS_LABEL,
  INQUIRY_STATUSES,
  type Inquiry,
  type InquiryEvent,
  type InquiryStatus,
  isHttpsUrl,
  logEvent,
  sendChoice,
  sendPricing,
  stopAutomation,
} from '../inquiries';
import { chip, csrfField, details, empty, icon, shell } from '../layout';
import { audit, type Category, isCategory } from '../model';
import { notifyAdmins } from '../notify';
import { filterControls, pickOption, searchBar } from '../views';

const STATUS_TONE: Record<InquiryStatus, '' | 'solid' | 'ok' | 'warn' | 'muted'> = {
  new: 'solid',
  pending: '',
  booked: 'ok',
  declined: 'muted',
  completed: 'muted',
};
const statusChip = (s: InquiryStatus) => chip(INQUIRY_STATUS_LABEL[s], STATUS_TONE[s]);
const categoryChip = (c: Category | null) =>
  c ? chip(c === 'local' ? 'Local' : 'Destination') : chip('Local or destination?', 'warn');

export function matchesInquiry(i: Inquiry, q: string): boolean {
  const hay = [
    i.bride_name,
    i.email,
    i.phone,
    i.venue,
    i.city,
    i.region,
    i.wedding_date,
    longDate(i.wedding_date),
    i.scope,
  ]
    .join('\n')
    .toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((t) => hay.includes(t));
}

// ── List ─────────────────────────────────────────────────────────────────────
async function list(ctx: AuthedCtx) {
  const tab = ctx.url.searchParams.get('status') ?? 'open';
  const q = (ctx.url.searchParams.get('q') ?? '').trim().slice(0, 100);
  const all = await ctx.db.all<Inquiry>('SELECT * FROM inquiries ORDER BY received_at DESC');
  const counts = Object.fromEntries(
    INQUIRY_STATUSES.map((s) => [s, all.filter((i) => i.status === s).length]),
  ) as Record<InquiryStatus, number>;
  const tabs: [string, string, number][] = [
    ['open', 'New & pending', counts.new + counts.pending],
    ['new', 'New', counts.new],
    ['pending', 'Pending', counts.pending],
    ['booked', 'Booked', counts.booked],
    ['declined', 'Declined', counts.declined],
    ['completed', 'Completed', counts.completed],
    ['all', 'All', all.length],
  ];
  const inTab = (i: Inquiry) =>
    tab === 'all' ? true : tab === 'open' ? i.status === 'new' || i.status === 'pending' : i.status === tab;
  // Search looks across every status, so nothing is ever lost behind a tab.
  const SORTS: [string, string][] = [
    ['new', 'Newest received'],
    ['old', 'Oldest received'],
    ['date', 'Wedding date · soonest'],
    ['name', 'Name A–Z'],
  ];
  const TYPES: [string, string][] = [
    ['', 'All'],
    ['local', 'Local'],
    ['destination', 'Destination'],
    ['unknown', 'Not sure'],
  ];
  const sort = pickOption(ctx.url, 'sort', SORTS);
  const type = pickOption(ctx.url, 'type', TYPES);
  const sorters: Record<string, (a: Inquiry, b: Inquiry) => number> = {
    new: (a, b) => b.received_at.localeCompare(a.received_at),
    old: (a, b) => a.received_at.localeCompare(b.received_at),
    date: (a, b) =>
      (isIsoDate(a.wedding_date) ? a.wedding_date : '9999').localeCompare(
        isIsoDate(b.wedding_date) ? b.wedding_date : '9999',
      ),
    name: (a, b) => a.bride_name.localeCompare(b.bride_name, 'en', { sensitivity: 'base' }),
  };
  const ofType = (i: Inquiry) => !type || (type === 'unknown' ? !i.category : i.category === type);
  const shown = (q ? all.filter((i) => matchesInquiry(i, q)) : all.filter(inTab))
    .filter(ofType)
    .sort(sorters[sort] ?? sorters.new);
  const s = await automationSettings(ctx.db);
  const setupNeeded =
    s.autoReply && (!isHttpsUrl(s.pricingUrl.local) || !isHttpsUrl(s.pricingUrl.destination));

  const results = html`<div id="results" aria-live="polite">
    ${
      shown.length === 0
        ? q
          ? empty(
              'No match',
              `No inquiry matches “${q}”. Search covers name, email, phone, date, venue and location across every status.`,
            )
          : empty(
              'Nothing here',
              tab === 'open'
                ? 'New inquiries from your website will appear here automatically.'
                : 'No inquiries with this status.',
            )
        : html`<ul class="rows card inq-list">
            ${shown.map(
              (i) => html`<li class="row">
                <a href="/admin/inquiries/${i.id}"
                  >${i.bride_name}<span class="sub"
                    >${[isIsoDate(i.wedding_date) ? longDate(i.wedding_date) : i.wedding_date, i.venue || [i.city, i.region].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || i.email} · received ${shortStamp(i.received_at)}</span
                  ></a
                >
                <span class="row-end">${categoryChip(i.category)}${statusChip(i.status)}</span>
              </li>`,
            )}
          </ul>`
    }
  </div>`;
  if (ctx.url.searchParams.get('partial') === '1') return page(results);

  const body = html`
    <div class="page-head">
      <p class="eyebrow">Inquiries</p>
      <a class="btn btn-ink btn-sm" href="/admin/inquiries/new">+ Add inquiry</a>
    </div>
    <p class="eyebrow eyebrow-ink">Bridal inquiries</p>
    <h1 class="page-title">Inquiries</h1>
    <p class="lede">Every bridal inquiry from your website lands here, as well as in your email. Accept and create a bride’s profile, keep the conversation pending, or decline with a reason.</p>
    ${setupNeeded ? html`<p class="notice">Automatic replies are switched on but not set up yet. Add your pricing guide links in <a class="text-link" href="/admin/settings#inquiries">Settings</a> so new inquiries receive your welcome email with your pricing guide and consultation booking link automatically.</p>` : ''}
    <nav class="tabs" aria-label="Inquiry status">
      ${tabs.map(
        ([key, label, n]) =>
          html`<a href="/admin/inquiries?status=${key}${sort !== 'new' ? `&sort=${sort}` : ''}${type ? `&type=${type}` : ''}" class="${!q && key === tab ? 'on' : ''}" ${!q && key === tab ? html`aria-current="page"` : ''}>${label} (${n})</a>`,
      )}
    </nav>
    <form class="finder" method="get" action="/admin/inquiries" data-live-search>
      <input type="hidden" name="status" value="${tab}" />
      ${searchBar('Search inquiries', q, 'Search name, email, phone, date, venue…')}
      ${filterControls([
        { name: 'type', label: 'Type', current: type, options: TYPES, chips: true },
        { name: 'sort', label: 'Sort', current: sort, options: SORTS },
      ])}
      <button class="btn btn-line finder-go">Search</button>
    </form>
    <p class="loading" data-loading hidden>Searching…</p>
    ${results}`;
  return page(shell(ctx, { title: 'Inquiries', active: 'inquiries', body }));
}

// ── Add manually (Instagram, phone, referrals) ───────────────────────────────
async function addManual(ctx: AuthedCtx) {
  let error = '';
  if (ctx.req.method === 'POST') {
    const name = field(ctx.form, 'fullName', 120);
    const email = field(ctx.form, 'email', 160).toLowerCase();
    const date = field(ctx.form, 'eventDate', 10);
    const category = field(ctx.form, 'category', 20);
    if (name.length < 2 || !isEmail(email)) error = 'Enter her name and a valid email address.';
    else if (date && !isIsoDate(date)) error = 'Use a valid wedding date.';
    else {
      const payload: Record<string, string> = {};
      for (const k of [
        'fullName',
        'email',
        'phone',
        'eventDate',
        'venue',
        'city',
        'region',
        'partySize',
        'notes',
      ])
        payload[k] = field(ctx.form, k, 2000);
      if (isCategory(category)) payload.category = category;
      const { inquiry } = await createInquiry(ctx.db, payload, 'manual', null);
      await audit(ctx, 'inquiry.add', { targetId: inquiry.id });
      return redirect(`/admin/inquiries/${inquiry.id}?m=inquiry-added`);
    }
  }
  const v = (k: string) => field(ctx.form, k, 2000);
  const body = html`
    <div class="page-head"><a class="text-link" href="/admin/inquiries">← Back to inquiries</a></div>
    <p class="eyebrow">New inquiry</p>
    <h1 class="page-title">Add an inquiry</h1>
    <p class="lede">For brides who reach you by Instagram, phone or a referral. Adding one does not email anyone.</p>
    ${error ? html`<p class="flash flash-bad" role="alert">${error}</p>` : ''}
    <form method="post" action="/admin/inquiries/new" class="card form">
      ${csrfField(ctx)}
      <div class="form-grid">
        <label class="field"><span>Bride’s name</span><input name="fullName" value="${v('fullName')}" required /></label>
        <label class="field"><span>Email</span><input type="email" name="email" value="${v('email')}" required /></label>
        <label class="field"><span>Phone</span><input type="tel" name="phone" value="${v('phone')}" /></label>
        <label class="field"><span>Wedding date</span><input type="date" name="eventDate" value="${v('eventDate')}" /></label>
        <label class="field"><span>Venue</span><input name="venue" value="${v('venue')}" /></label>
        <label class="field"><span>City</span><input name="city" value="${v('city')}" /></label>
        <label class="field"><span>State / country</span><input name="region" value="${v('region')}" /></label>
        <label class="field"><span>Party size</span><input name="partySize" value="${v('partySize')}" placeholder="e.g. Bride + 4" /></label>
        <label class="field"><span>Wedding type</span>
          <select name="category"><option value="">Not sure yet</option><option value="local">Local</option><option value="destination">Destination</option></select>
        </label>
      </div>
      <label class="field"><span>Notes</span><textarea name="notes" rows="3">${v('notes')}</textarea></label>
      <div class="form-actions"><button class="btn btn-ink">Add inquiry</button><a class="btn btn-line" href="/admin/inquiries">Cancel</a></div>
    </form>`;
  return page(shell(ctx, { title: 'Add inquiry', active: 'inquiries', body }), error ? 422 : 200);
}

// ── Detail ───────────────────────────────────────────────────────────────────
const EVENT_ACTOR: Record<InquiryEvent['actor'], string> = {
  leti: 'You',
  system: 'Automatic',
  bride: 'Bride',
};

async function detail(ctx: AuthedCtx) {
  const i = await getInquiry(ctx.db, ctx.params.id ?? '');
  if (!i) return notFound();
  const [events, s] = await Promise.all([
    ctx.db.all<InquiryEvent>(
      'SELECT * FROM inquiry_events WHERE inquiry_id = ? ORDER BY at DESC, rowid DESC',
      i.id,
    ),
    automationSettings(ctx.db),
  ]);
  const post = (action: string, label: string, cls = 'btn-line', extra: SafeHtml | '' = '', confirm = '') =>
    html`<form method="post" action="/admin/inquiries/${i.id}/${action}">${csrfField(ctx)}${extra}<button class="btn ${cls} btn-sm" ${confirm ? html`data-confirm="${confirm}"` : ''}>${label}</button></form>`;
  const open = i.status === 'new' || i.status === 'pending';
  const pricingReady = (c: Category) => isHttpsUrl(s.pricingUrl[c]);
  const catRadio = (name: string) => html`<div class="choice">
    <label class="check"><input type="radio" name="${name}" value="local" ${i.category !== 'destination' ? html`checked` : ''} required /><span>Local</span></label>
    <label class="check"><input type="radio" name="${name}" value="destination" ${i.category === 'destination' ? html`checked` : ''} /><span>Destination</span></label>
  </div>`;

  let followupLine: SafeHtml | string = '';
  if (i.status === 'pending' && i.pricing_sent_at) {
    followupLine = i.followups_paused
      ? html`<p class="muted">Automatic follow-ups are paused for this bride.</p>`
      : i.next_followup_at
        ? html`<p class="muted">Next automatic follow-up: ${shortStamp(i.next_followup_at)} (${i.followups_sent} of ${s.followupDays.length} sent).</p>`
        : html`<p class="muted">All ${i.followups_sent} automatic follow-ups have been sent.</p>`;
  }

  const actions = html`
    ${
      open
        ? html`<section class="card">
            <p class="eyebrow">Ready to book</p>
            <h2>Accept &amp; create her profile</h2>
            <p class="muted">Creates her bride profile with these details filled in, under Local or Destination Brides.</p>
            <form method="post" action="/admin/inquiries/${i.id}/accept" class="stack">
              ${csrfField(ctx)} ${catRadio('category')}
              <label class="check"><input type="checkbox" name="invite" value="1" checked /><span>Email her the portal invitation now<small>Her private portal, where she will sign her agreement.</small></span></label>
              <button class="btn btn-ink">Accept &amp; create profile</button>
            </form>
          </section>
          <section class="card">
            <p class="eyebrow">Still talking</p>
            <h2>Pricing &amp; follow-ups</h2>
            ${i.pricing_sent_at ? html`<p class="muted">Pricing sent ${shortStamp(i.pricing_sent_at)}.</p>` : html`<p class="muted">Pricing has not been sent yet.</p>`}
            ${followupLine}
            <form method="post" action="/admin/inquiries/${i.id}/pricing" class="stack">
              ${csrfField(ctx)} ${catRadio('category')}
              <button class="btn btn-line btn-sm" ${pricingReady('local') || pricingReady('destination') ? '' : html`disabled`}>${i.pricing_sent_at ? 'Send pricing again' : 'Send pricing guide'}</button>
              ${pricingReady('local') && pricingReady('destination') ? '' : html`<p class="muted">Add your pricing guide links in <a class="text-link" href="/admin/settings#inquiries">Settings</a> first.</p>`}
            </form>
            <div class="btn-row">
              ${!i.category ? post('ask', 'Ask her: local or destination?') : ''}
              ${i.status === 'new' ? post('status', 'Mark as pending', 'btn-line', html`<input type="hidden" name="to" value="pending" />`) : ''}
              ${
                i.status === 'pending' && i.pricing_sent_at
                  ? i.followups_paused
                    ? post(
                        'followups',
                        'Resume follow-ups',
                        'btn-line',
                        html`<input type="hidden" name="to" value="on" />`,
                      )
                    : post(
                        'followups',
                        'Pause follow-ups',
                        'btn-line',
                        html`<input type="hidden" name="to" value="off" />`,
                      )
                  : ''
              }
            </div>
          </section>
          <section class="card">
            <p class="eyebrow">Not the right fit</p>
            <h2>Decline</h2>
            <form method="post" action="/admin/inquiries/${i.id}/decline" class="stack">
              ${csrfField(ctx)}
              <label class="field"><span>Reason</span>
                <select name="preset" data-fill-target="decline-reason">
                  <option value="">Choose a reason, or write your own below</option>
                  ${DECLINE_REASONS.map((r) => html`<option value="${r}">${r}</option>`)}
                </select>
              </label>
              <label class="field"><span>Message to the bride</span><textarea id="decline-reason" name="reason" rows="3" maxlength="1000"></textarea><small>Added to a short, kind email from bridal@letisilvabeauty.com. It is sent when you press Decline.</small></label>
              <button class="btn btn-line" data-confirm="Decline this inquiry and email the bride?">Decline &amp; email her</button>
            </form>
          </section>`
        : html`<section class="card">
            <p class="eyebrow">Status</p>
            <h2>${INQUIRY_STATUS_LABEL[i.status]}</h2>
            ${i.status === 'booked' && i.wedding_id ? html`<p><a class="btn btn-ink btn-sm" href="/admin/weddings/${i.wedding_id}/wedding">Open her bride profile ${icon('arrow')}</a></p>` : ''}
            ${i.status === 'declined' && i.decline_reason ? html`<p class="muted">Reason sent: ${i.decline_reason}</p>` : ''}
            <div class="btn-row">
              ${i.status === 'booked' ? post('status', 'Mark completed', 'btn-line', html`<input type="hidden" name="to" value="completed" />`) : ''}
              ${i.status !== 'booked' ? post('status', 'Reopen as pending', 'btn-line', html`<input type="hidden" name="to" value="pending" />`) : ''}
            </div>
          </section>`
    }
    <section class="card">
      <p class="eyebrow">Private notes</p>
      <h2>Add a note</h2>
      <form method="post" action="/admin/inquiries/${i.id}/note" class="stack">
        ${csrfField(ctx)}
        <label class="field"><span>Note (only you see this)</span><textarea name="text" rows="3" required maxlength="2000"></textarea></label>
        <button class="btn btn-line btn-sm">Save note</button>
      </form>
    </section>`;

  const body = html`
    <div class="page-head">
      <a class="text-link" href="/admin/inquiries">← Back to inquiries</a>
      <span class="row-end">${categoryChip(i.category)}${statusChip(i.status)}</span>
    </div>
    <p class="eyebrow">${i.source === 'website' ? 'Website inquiry' : 'Added by you'} · ${shortStamp(i.received_at)}</p>
    <h1 class="page-title">${i.bride_name}</h1>
    <div class="grid-2 grid-wide-left">
      <div class="stack">
        <section class="card">
          <p class="eyebrow">Her inquiry</p>
          <h2>Wedding details</h2>
          ${details([
            ['Wedding date', isIsoDate(i.wedding_date) ? longDate(i.wedding_date) : i.wedding_date],
            ['Venue', i.venue],
            ['Location', [i.city, i.region].filter(Boolean).join(', ')],
            ['Services', i.scope],
            ['Party size', i.party_size],
            ['Ready by', i.ready_by],
            ['Getting ready', i.getting_ready],
            ['Travel needed', i.travel],
            ['Email', html`<a class="text-link" href="mailto:${i.email}">${i.email}</a>`],
            ['Phone', i.phone ? html`<a class="text-link" href="tel:${i.phone}">${i.phone}</a>` : ''],
          ])}
          ${i.notes ? html`<p class="eyebrow gap">Her notes</p><p class="prose">${i.notes}</p>` : ''}
        </section>
        <section class="card">
          <p class="eyebrow">History</p>
          <h2>Activity</h2>
          <ul class="rows">
            ${events.map(
              (e) => html`<li class="row row-top">
                <span class="grow">${e.kind === 'note' ? html`<span class="prose">${e.text}</span>` : e.text}<span class="sub">${EVENT_ACTOR[e.actor]} · ${shortStamp(e.at)}</span></span>
              </li>`,
            )}
          </ul>
        </section>
      </div>
      <div class="stack">${actions}</div>
    </div>`;
  return page(shell(ctx, { title: i.bride_name, active: 'inquiries', body }));
}

// ── Actions ──────────────────────────────────────────────────────────────────
const back = (i: Inquiry, m: string) => redirect(`/admin/inquiries/${i.id}?m=${m}`);

async function withInquiry(ctx: AuthedCtx, fn: (i: Inquiry) => Promise<Response>) {
  const i = await getInquiry(ctx.db, ctx.params.id ?? '');
  return i ? fn(i) : notFound();
}

const partySizeNumber = (scope: string, size: string) => {
  if (/bride only/i.test(scope)) return 1;
  const n = Number(/\d+/.exec(size)?.[0] ?? '1');
  return Math.min(99, Math.max(1, n));
};

async function accept(ctx: AuthedCtx) {
  return withInquiry(ctx, async (i) => {
    if (i.status !== 'new' && i.status !== 'pending') return back(i, 'bad-input');
    const category = field(ctx.form, 'category', 20);
    if (!isCategory(category)) return back(i, 'bad-input');
    if (await ctx.db.first(`SELECT 1 AS x FROM users WHERE email = ? AND role = 'admin'`, i.email))
      return back(i, 'bad-input');
    const id = newId();
    const t = now();
    await ctx.db.batch([
      stmt(
        `INSERT INTO weddings (id, category, bride_name, bride_email, phone, wedding_date, venue, location, getting_ready, ready_by,
           party_size, stage, private_notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'proposal', ?, ?, ?)`,
        id,
        category,
        i.bride_name,
        i.email,
        i.phone,
        isIsoDate(i.wedding_date) ? i.wedding_date : null,
        i.venue,
        [i.city, i.region].filter(Boolean).join(', '),
        i.getting_ready,
        i.ready_by,
        partySizeNumber(i.scope, i.party_size),
        [i.scope && `Services asked for: ${i.scope}`, i.party_size && `Party size: ${i.party_size}`, i.notes]
          .filter(Boolean)
          .join('\n'),
        t,
        t,
      ),
      stmt(
        `UPDATE inquiries SET status = 'booked', category = ?, wedding_id = ?, updated_at = ? WHERE id = ?`,
        category,
        id,
        t,
        i.id,
      ),
      stopAutomation(i.id),
    ]);
    await logEvent(
      ctx.db,
      i.id,
      'leti',
      'status',
      `Accepted. ${category === 'local' ? 'Local' : 'Destination'} bride profile created.`,
    );
    await audit(ctx, 'inquiry.accept', { weddingId: id, targetId: i.id });
    let m = 'inquiry-booked';
    if (field(ctx.form, 'invite') === '1') {
      const { result } = await sendInvitation(
        ctx,
        { id, bride_name: i.bride_name, bride_email: i.email },
        ctx.session.user.id,
      );
      await logEvent(
        ctx.db,
        i.id,
        'system',
        'email',
        result === 'sent' || result === 'captured'
          ? 'Portal invitation emailed.'
          : `Portal invitation could not be emailed (${result}).`,
      );
      m = result === 'sent' || result === 'captured' ? 'inquiry-booked-invited' : 'invite-failed';
    }
    return redirect(`/admin/weddings/${id}/wedding?m=${m}`);
  });
}

async function pricing(ctx: AuthedCtx) {
  return withInquiry(ctx, async (i) => {
    const category = field(ctx.form, 'category', 20);
    if (!isCategory(category)) return back(i, 'bad-input');
    const r = await sendPricing(ctx, i, category, 'leti');
    return back(
      i,
      r.ok ? 'inquiry-pricing' : r.reason === 'no-pricing' ? 'inquiry-pricing-missing' : 'email-failed',
    );
  });
}

async function decline(ctx: AuthedCtx) {
  return withInquiry(ctx, async (i) => {
    if (i.status !== 'new' && i.status !== 'pending') return back(i, 'bad-input');
    const reason = field(ctx.form, 'reason', 1000) || field(ctx.form, 'preset', 1000);
    if (reason.length < 5) return back(i, 'bad-input');
    const r = await sendMail(ctx, {
      kind: 'inquiry_decline',
      to: i.email,
      subject: 'About your wedding inquiry — Leti Silva Beauty',
      text: declineText(i, reason),
      dedupeKey: `inquiry-decline:${i.id}`,
    });
    if (r !== 'sent' && r !== 'captured' && r !== 'duplicate') {
      await logEvent(
        ctx.db,
        i.id,
        'system',
        'email',
        `Decline email could not be sent (${r}). The inquiry was not changed.`,
      );
      return back(i, 'email-failed');
    }
    await ctx.db.batch([
      stmt(
        `UPDATE inquiries SET status = 'declined', decline_reason = ?, updated_at = ? WHERE id = ?`,
        reason,
        now(),
        i.id,
      ),
      stopAutomation(i.id),
    ]);
    await logEvent(ctx.db, i.id, 'leti', 'status', `Declined and emailed: ${reason}`);
    await audit(ctx, 'inquiry.decline', { targetId: i.id });
    return back(i, 'inquiry-declined');
  });
}

async function setStatus(ctx: AuthedCtx) {
  return withInquiry(ctx, async (i) => {
    const to = field(ctx.form, 'to', 20) as InquiryStatus;
    const allowed: Record<InquiryStatus, InquiryStatus[]> = {
      new: ['pending'],
      pending: [],
      booked: ['completed'],
      declined: ['pending'],
      completed: ['pending'],
    };
    if (!allowed[i.status].includes(to)) return back(i, 'bad-input');
    await ctx.db.run('UPDATE inquiries SET status = ?, updated_at = ? WHERE id = ?', to, now(), i.id);
    await logEvent(ctx.db, i.id, 'leti', 'status', `Marked ${INQUIRY_STATUS_LABEL[to].toLowerCase()}.`);
    return back(i, 'saved');
  });
}

async function followups(ctx: AuthedCtx) {
  return withInquiry(ctx, async (i) => {
    const on = field(ctx.form, 'to') === 'on';
    await ctx.db.run(
      'UPDATE inquiries SET followups_paused = ?, updated_at = ? WHERE id = ?',
      on ? 0 : 1,
      now(),
      i.id,
    );
    await logEvent(
      ctx.db,
      i.id,
      'leti',
      'status',
      on ? 'Automatic follow-ups resumed.' : 'Automatic follow-ups paused.',
    );
    return back(i, 'saved');
  });
}

async function note(ctx: AuthedCtx) {
  return withInquiry(ctx, async (i) => {
    const text = field(ctx.form, 'text', 2000);
    if (!text) return back(i, 'bad-input');
    await logEvent(ctx.db, i.id, 'leti', 'note', text);
    return back(i, 'saved');
  });
}

// ── Public doors ─────────────────────────────────────────────────────────────
/** Server-to-server copy of a website inquiry. Requires the shared secret. */
async function intake(ctx: Ctx) {
  const secret = ctx.env.INTAKE_SECRET;
  if (!secret || secret.length < 24) return json({ ok: false, reason: 'not_configured' }, 503);
  if (!(await safeEqual(ctx.req.headers.get('x-intake-secret') ?? '', secret)))
    return json({ ok: false, reason: 'forbidden' }, 403);
  if (!(await rateLimit(ctx.db, 'intake', 120, 3600)))
    return json({ ok: false, reason: 'rate_limited' }, 429);
  let body: { id?: unknown; fields?: unknown };
  try {
    body = (await ctx.req.json()) as typeof body;
  } catch {
    return json({ ok: false, reason: 'bad_json' }, 400);
  }
  const fields: Record<string, string> = {};
  if (body.fields && typeof body.fields === 'object') {
    for (const [k, v] of Object.entries(body.fields as Record<string, unknown>))
      if (typeof v === 'string' && k.length <= 40) fields[k] = v.slice(0, 2000);
  }
  const email = (fields.email ?? '').trim().toLowerCase();
  if (!(fields.fullName ?? '').trim() || !isEmail(email))
    return json({ ok: false, reason: 'missing_contact' }, 422);
  const externalId = typeof body.id === 'string' && /^[\w-]{8,64}$/.test(body.id) ? body.id : null;
  const { inquiry, duplicate } = await createInquiry(ctx.db, fields, 'website', externalId);
  // The inquiry is saved before anything else happens. The auto-reply runs inline (not in
  // the background) so its outcome is recorded before we answer; a failure there never
  // loses the inquiry.
  let reply = 'none';
  if (!duplicate) {
    reply = await autoRespond(ctx, inquiry, ctx.env.PUBLIC_ORIGIN || ctx.url.origin).catch((err) => {
      console.error('inquiry auto-reply failed', err);
      return 'failed';
    });
  }
  if (!duplicate)
    ctx.defer(
      notifyAdmins(ctx, ctx.env.PUBLIC_ORIGIN || ctx.url.origin, {
        kind: 'inquiry_new',
        title: `New inquiry from ${inquiry.bride_name}`,
        body: reply === 'pricing' || reply === 'asked' ? 'Your welcome email went out automatically.' : '',
        href: `/admin/inquiries/${inquiry.id}`,
      }),
    );
  return json({ ok: true, id: inquiry.id, duplicate, reply });
}

async function choiceTarget(ctx: Ctx) {
  const category = ctx.params.category ?? '';
  if (!isCategory(category)) return null;
  const i = await ctx.db.first<Inquiry>(
    `SELECT * FROM inquiries WHERE choice_token_hash = ? AND status IN ('new', 'pending')`,
    await sha256Hex(ctx.params.token ?? ''),
  );
  return i ? { i, category } : null;
}

const choiceGone = () =>
  messagePage(
    'Thank you',
    'This link has already been used. Leti will be in touch with you by email, or simply reply to her email.',
    410,
    { href: 'https://letisilvabeauty.com', label: 'Visit letisilvabeauty.com' },
  );

/** Opening the link only shows a button, so email scanners cannot answer for the bride. */
async function choicePage(ctx: Ctx) {
  const t = await choiceTarget(ctx);
  if (!t) return choiceGone();
  return page(
    plainDocument(
      'Your wedding',
      html`<main class="gate-card">
        <p class="brand-name">Leti Silva</p>
        <p class="brand-tag">The Bridal Atelier</p>
        <h1>${t.category === 'local' ? 'A local wedding' : 'A destination wedding'}</h1>
        <p class="gate-copy">Tap below and Leti’s ${t.category === 'local' ? 'bridal' : 'destination bridal'} pricing guide will arrive in your inbox in a moment.</p>
        <form method="post" action="/choose/${ctx.params.token ?? ''}/${t.category}"><button class="btn btn-ink">Send me the pricing</button></form>
      </main>`,
    ),
  );
}

async function choiceSubmit(ctx: Ctx) {
  if (!(await rateLimit(ctx.db, `choice:${ctx.ip}`, 20, 900)))
    return messagePage('Please wait a moment', 'Too many attempts. Please try again shortly.', 429);
  const t = await choiceTarget(ctx);
  if (!t) return choiceGone();
  const claimed = await ctx.db.first(
    `UPDATE inquiries SET choice_token_hash = NULL, category = ?, category_source = 'bride', updated_at = ? WHERE id = ? AND choice_token_hash IS NOT NULL RETURNING id`,
    t.category,
    now(),
    t.i.id,
  );
  if (!claimed) return choiceGone();
  await logEvent(ctx.db, t.i.id, 'bride', 'category', `The bride answered: ${t.category} wedding.`);
  const r = await sendPricing(ctx, { ...t.i, category: t.category }, t.category, 'system');
  return messagePage(
    'Thank you!',
    r.ok
      ? 'Leti’s pricing guide is on its way to your inbox. She can’t wait to hear about your wedding.'
      : 'Thank you. Leti will send your pricing by email shortly.',
    200,
    { href: 'https://letisilvabeauty.com', label: 'Visit letisilvabeauty.com' },
  );
}

/** Re-ask "local or destination?" for an inquiry that still has no answer (admin). */
async function askChoice(ctx: AuthedCtx) {
  return withInquiry(ctx, async (i) => {
    const ok = await sendChoice(ctx, i, ctx.env.PUBLIC_ORIGIN || ctx.url.origin);
    return back(i, ok ? 'saved' : 'email-failed');
  });
}

export function registerInquiries(r: Router) {
  r.admin('GET', '/admin/inquiries', list);
  r.admin('GET', '/admin/inquiries/new', addManual);
  r.admin('POST', '/admin/inquiries/new', addManual);
  r.admin('GET', '/admin/inquiries/:id', detail);
  r.admin('POST', '/admin/inquiries/:id/accept', accept);
  r.admin('POST', '/admin/inquiries/:id/pricing', pricing);
  r.admin('POST', '/admin/inquiries/:id/decline', decline);
  r.admin('POST', '/admin/inquiries/:id/status', setStatus);
  r.admin('POST', '/admin/inquiries/:id/followups', followups);
  r.admin('POST', '/admin/inquiries/:id/note', note);
  r.admin('POST', '/admin/inquiries/:id/ask', askChoice);
  r.post('/intake/inquiry', 'public', intake);
  r.get('/choose/:token/:category', 'public', choicePage);
  r.post('/choose/:token/:category', 'public', choiceSubmit);
}

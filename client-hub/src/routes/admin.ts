// Leti's workspace: Dashboard · Local Brides · Destination Brides · Payments ·
// Analytics · Settings, plus each bride's profile. Every route here is registered with
// router.admin(), so the dispatcher refuses anyone who is not a signed-in admin before
// any of this code runs.
import { ensureBrideAccount, inviteDays, sendInvitation, signInLink } from '../auth';
import { type Db, newId, now, stmt } from '../db';
import { inviteMail, portalLinkMail, sendMail } from '../email';
import {
  fileSize,
  firstName,
  isIsoDate,
  longDate,
  money,
  monthLabel,
  parseMoney,
  shortStamp,
  todayIso,
} from '../format';
import { html, type Part, type SafeHtml } from '../html';
import { type AuthedCtx, field, isEmail, json, notFound, page, type Router, redirect } from '../http';
import { catchUpReplies, normalizeLink, parseFollowupDays } from '../inquiries';
import { chip, csrfField, details, empty, icon, reviewCard, shell, signOutButton } from '../layout';
import {
  audit,
  buildLedger,
  type Category,
  type Charge,
  COLLECTIONS,
  coverFor,
  getSettings,
  getWedding,
  isCategory,
  journeyFor,
  type Receipt,
  STAGE_LABEL,
  STAGES,
  type Stage,
  setSetting,
  type Wedding,
} from '../model';
import { ADMIN_EMAIL_PREFS, notifyBride, prefKey } from '../notify';
import { filterControls, hero, journeyList, partyLabel, pickOption, searchBar, whenWhere } from '../views';
import { avatarEditor, avatarImg } from './account';
import { calendarToken } from './calendar';
import { extrasCards } from './extras';
import { GUIDE_MAX, type GuideRow } from './guides';
import { archivedCard, lifecycleCard } from './lifecycle';

const CATEGORY_LABEL: Record<Category, string> = { local: 'Local Brides', destination: 'Destination Brides' };

// ── Dashboard ─────────────────────────────────────────────────────────────────
async function dashboard(ctx: AuthedCtx) {
  const today = todayIso();
  const [newInquiries, counts, ledgers, pendingSign, uninvited, upcoming] = await Promise.all([
    ctx.db.all<{ id: string; bride_name: string; received_at: string }>(
      `SELECT id, bride_name, received_at FROM inquiries WHERE status = 'new' ORDER BY received_at DESC LIMIT 5`,
    ),

    ctx.db.first<{ local: number; destination: number; reserved: number; reserved_local: number }>(
      `SELECT COALESCE(SUM(category = 'local'), 0) AS local,
              COALESCE(SUM(category = 'destination'), 0) AS destination,
              COALESCE(SUM(date_reserved = 1), 0) AS reserved,
              COALESCE(SUM(date_reserved = 1 AND category = 'local'), 0) AS reserved_local
         FROM weddings WHERE status = 'active'`,
    ),
    loadAllLedgers(ctx.db),
    ctx.db.all<{ id: string; bride_name: string; sent_at: string }>(
      `SELECT w.id, w.bride_name, a.sent_at FROM agreements a JOIN weddings w ON w.id = a.wedding_id
        WHERE a.status = 'sent' AND w.status = 'active' ORDER BY a.sent_at LIMIT 5`,
    ),
    ctx.db.all<{ id: string; bride_name: string }>(
      // Brides with no contract sent yet (their portal opens when it is).
      `SELECT w.id, w.bride_name FROM weddings w
        WHERE w.status = 'active' AND w.client_user_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM agreements a WHERE a.wedding_id = w.id AND a.status <> 'draft')
        ORDER BY w.created_at DESC LIMIT 5`,
    ),
    ctx.db.all<Wedding>(
      `SELECT * FROM weddings WHERE status = 'active' AND wedding_date >= ? ORDER BY wedding_date LIMIT 4`,
      today,
    ),
  ]);
  const c = counts ?? { local: 0, destination: 0, reserved: 0, reserved_local: 0 };
  // Payments count toward the whole balance (see buildLedger), so "overdue" and
  // "retainers recorded" come from each bride's ledger, not from how a payment was linked.
  const retainers = {
    total: ledgers.reduce(
      (n, r) =>
        n +
        r.ledger.charges
          .filter((ch) => ch.kind === 'retainer')
          .reduce((m, ch) => m + ch.paidVerified + ch.paidUnverified, 0),
      0,
    ),
  };
  const overdue = ledgers
    .filter((r) => r.w.status === 'active')
    .flatMap((r) =>
      r.ledger.charges
        .filter((ch) => ch.state === 'overdue')
        .map((ch) => ({
          id: r.w.id,
          bride_name: r.w.bride_name,
          label: ch.label,
          due_date: ch.due_date ?? '',
        })),
    )
    .sort((x, y) => x.due_date.localeCompare(y.due_date))
    .slice(0, 5);
  const two = (n: number) => String(n).padStart(2, '0');

  const actions: SafeHtml[] = [
    ...newInquiries.map(
      (q) =>
        html`<li class="row"><a href="/admin/inquiries/${q.id}">New inquiry from ${q.bride_name}</a>${chip('New', 'solid')}</li>`,
    ),
    ...uninvited.map(
      (w) =>
        html`<li class="row"><a href="/admin/weddings/${w.id}/agreement">Send ${w.bride_name} her contract</a>${chip('No contract yet', 'muted')}</li>`,
    ),
    ...pendingSign.map(
      (a) =>
        html`<li class="row"><a href="/admin/weddings/${a.id}/agreement">${a.bride_name} — agreement awaiting signature</a>${chip(`Sent ${shortStamp(a.sent_at)}`, 'solid')}</li>`,
    ),
    ...overdue.map(
      (o) =>
        html`<li class="row"><a href="/admin/weddings/${o.id}/payments">${o.bride_name} — ${o.label}</a>${chip(`Overdue since ${shortStamp(o.due_date)}`, 'warn')}</li>`,
    ),
  ];

  const body = html`
    <div class="page-head">
      <p class="eyebrow">Welcome back, ${firstName(ctx.session.user.name)} ✦</p>
      <a class="btn btn-line btn-sm" href="/admin/brides/local/new">+ Invite a bride</a>
    </div>
    ${hero({
      eyebrow: 'Your bridal business, beautifully organized',
      title: html`Every bride.<br /><em>Every detail.</em>`,
      sub: 'Your wedding bookings, agreements, inspiration and payment details — in one calm private space.',
      image: '/img/hero-atelier.jpg',
      action: html`<a class="btn btn-cream" href="/admin/brides/local">Explore your weddings ${icon('arrow')}</a>`,
    })}
    <div class="grid-2">
      <a class="card card-link" href="/admin/brides/local">
        <p class="eyebrow eyebrow-ink">Your local weddings</p>
        <p class="card-title">Local Brides →</p>
        <p class="muted">${c.local} wedding${c.local === 1 ? '' : 's'} · Browse and search</p>
      </a>
      <a class="card card-link" href="/admin/brides/destination">
        <p class="eyebrow eyebrow-ink">Your travel weddings</p>
        <p class="card-title">Destination Brides →</p>
        <p class="muted">${c.destination} wedding${c.destination === 1 ? '' : 's'} · Browse and search</p>
      </a>
    </div>
    <div class="kpis">
      <a class="kpi kpi-link" href="/admin/brides/local"><p class="kpi-label">Local brides</p><p class="kpi-value">${two(c.local)}</p><p class="kpi-note">Active weddings →</p></a>
      <a class="kpi kpi-link" href="/admin/brides/destination"><p class="kpi-label">Destination brides</p><p class="kpi-value">${two(c.destination)}</p><p class="kpi-note">Active weddings →</p></a>
      <a class="kpi kpi-link" href="/admin/brides/${c.reserved_local > 0 || c.reserved === 0 ? 'local' : 'destination'}?show=reserved"><p class="kpi-label">Dates reserved</p><p class="kpi-value">${two(c.reserved)}</p><p class="kpi-note">${c.reserved > c.reserved_local && c.reserved_local > 0 ? `${c.reserved_local} local · ${c.reserved - c.reserved_local} destination →` : 'Marked reserved by you →'}</p></a>
      <a class="kpi kpi-link" href="/admin/payments"><p class="kpi-label">Retainers recorded</p><p class="kpi-value">${money(retainers?.total ?? 0)}</p><p class="kpi-note">Verified and unverified →</p></a>
    </div>
    <div class="grid-2">
      <section class="card">
        <p class="eyebrow">Next actions</p>
        <h2>Needs your attention</h2>
        ${actions.length ? html`<ul class="rows">${actions}</ul>` : html`<p class="muted">Nothing is waiting on you right now.</p>`}
      </section>
      <section class="card">
        <p class="eyebrow">Coming up</p>
        <h2>Next weddings</h2>
        ${
          upcoming.length
            ? html`<ul class="rows">
              ${upcoming.map((w) => html`<li class="row"><a href="/admin/weddings/${w.id}/wedding">${w.bride_name}<span class="sub">${whenWhere(w)}</span></a>${chip(w.category === 'local' ? 'Local' : 'Destination')}</li>`)}
            </ul>`
            : html`<p class="muted">No upcoming wedding dates yet.</p>`
        }
      </section>
    </div>`;
  return page(shell(ctx, { title: 'Dashboard', active: 'dashboard', body }));
}

function more(ctx: AuthedCtx) {
  const body = html`
    <div class="page-head"><p class="eyebrow">More</p></div>
    <h1 class="page-title">Studio</h1>
    <ul class="rows card">
      <li class="row"><a href="/admin/payments">${icon('payments')} Payments</a></li>
      <li class="row"><a href="/admin/analytics">${icon('analytics')} Analytics</a></li>
      <li class="row"><a href="/admin/settings">${icon('settings')} Settings</a></li>
    </ul>
    ${reviewCard(ctx)}
    ${signOutButton(ctx)}`;
  return page(shell(ctx, { title: 'More', active: 'more', body }));
}

// ── Local / Destination lists ─────────────────────────────────────────────────
/** Every term must appear somewhere in the bride's name, email, date, venue, location or collection. */
export function matchesSearch(w: Wedding, q: string): boolean {
  const hay = [
    w.bride_name,
    w.bride_email,
    w.wedding_date ?? '',
    longDate(w.wedding_date),
    w.venue,
    w.location,
    w.collection,
  ]
    .join('\n')
    .toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => hay.includes(term));
}

function brideCard(w: Wedding, cover: string | undefined) {
  return html`<a class="bride-card" href="/admin/weddings/${w.id}/wedding">
    <div class="bride-photo">${cover ? html`<img src="/admin/files/${cover}" alt="" loading="lazy" />` : html`<span class="monogram">${w.bride_name.slice(0, 1)}</span>`}</div>
    <div class="bride-body">
      ${chip(w.collection || 'Collection to be decided')}${w.status === 'cancelled' ? chip('Cancelled', 'warn') : ''}${w.status === 'archived' ? chip('Archived', 'muted') : ''}
      <p class="bride-name">${w.bride_name}</p>
      <p class="muted">${[longDate(w.wedding_date), w.location || w.venue].filter(Boolean).join(' · ')}</p>
      <span class="text-link">Open profile →</span>
    </div>
  </a>`;
}

async function brideList(ctx: AuthedCtx) {
  const category = ctx.params.category ?? '';
  if (!isCategory(category)) return notFound();
  const q = (ctx.url.searchParams.get('q') ?? '').trim().slice(0, 100);
  const SORTS: [string, string][] = [
    ['date', 'Soonest date'],
    ['date-desc', 'Latest date'],
    ['new', 'Newest added'],
    ['old', 'Oldest added'],
    ['name', 'Name A–Z'],
  ];
  const SHOWS: [string, string][] = [
    ['active', 'Active'],
    ['upcoming', 'Upcoming'],
    ['past', 'Past'],
    ['reserved', 'Date reserved'],
    ['archived', 'Archived'],
    ['all', 'All'],
  ];
  const STAGE_OPTS: [string, string][] = [
    ['', 'Any stage'],
    ...STAGES.map((st) => [st, STAGE_LABEL[st]] as [string, string]),
  ];
  const sort = pickOption(ctx.url, 'sort', SORTS);
  const show = ctx.url.searchParams.get('archived') === '1' ? 'all' : pickOption(ctx.url, 'show', SHOWS);
  const stage = pickOption(ctx.url, 'stage', STAGE_OPTS);
  const today = todayIso();
  // The category is part of the SQL itself: a search can only ever see one section.
  const all = await ctx.db.all<Wedding>(
    `SELECT * FROM weddings WHERE category = ?
      ORDER BY wedding_date IS NULL, wedding_date, bride_name COLLATE NOCASE`,
    category,
  );
  const shown: Record<string, (w: Wedding) => boolean> = {
    active: (w) => w.status !== 'archived',
    upcoming: (w) => w.status === 'active' && !!w.wedding_date && w.wedding_date >= today,
    past: (w) => w.status !== 'archived' && !!w.wedding_date && w.wedding_date < today,
    reserved: (w) => w.status === 'active' && w.date_reserved === 1,
    archived: (w) => w.status === 'archived',
    all: () => true,
  };
  const byDate = (a: Wedding, b: Wedding) =>
    (a.wedding_date ?? '9999').localeCompare(b.wedding_date ?? '9999');
  const sorters: Record<string, (a: Wedding, b: Wedding) => number> = {
    date: byDate,
    'date-desc': (a, b) => (b.wedding_date ?? '').localeCompare(a.wedding_date ?? ''),
    new: (a, b) => b.created_at.localeCompare(a.created_at),
    old: (a, b) => a.created_at.localeCompare(b.created_at),
    name: (a, b) => a.bride_name.localeCompare(b.bride_name, 'en', { sensitivity: 'base' }),
  };
  const scoped = all.filter((w) => w.status !== 'archived');
  const filtered = all
    .filter(shown[show] ?? ((w: Wedding) => w.status !== 'archived'))
    .filter((w) => !stage || w.stage === stage)
    .sort(sorters[sort] ?? byDate);
  const found = q ? filtered.filter((w) => matchesSearch(w, q)) : filtered;
  const covers = await coverFor(
    ctx.db,
    found.map((w) => w.id),
  );
  const noun = category === 'local' ? 'local' : 'destination';

  const results = html`<div id="results" aria-live="polite">
    ${
      scoped.length === 0
        ? empty(
            `No ${noun} weddings yet`,
            'Create the wedding first; her portal opens when you send her contract.',
            html`<a class="btn btn-ink" href="/admin/brides/${category}/new">+ Invite a bride</a>`,
          )
        : found.length === 0
          ? empty(
              'No match',
              `No ${noun} wedding matches “${q}”. Search looks at name, email, date, venue, location and collection — in this section only.`,
              html`<a class="btn btn-line" href="/admin/brides/${category}">Clear search</a>`,
            )
          : html`<div class="bride-grid">${found.map((w) => brideCard(w, covers.get(w.id)))}</div>
            <p class="muted count">${found.length} ${noun} wedding${found.length === 1 ? '' : 's'}${q ? ' found' : ''}</p>`
    }
  </div>`;

  if (ctx.url.searchParams.get('partial') === '1') return page(results);

  const body = html`
    <div class="page-head">
      <p class="eyebrow">${CATEGORY_LABEL[category]}</p>
      <a class="btn btn-ink btn-sm" href="/admin/brides/${category}/new">+ Invite a bride</a>
    </div>
    <p class="eyebrow eyebrow-ink">Private wedding files</p>
    <h1 class="page-title">${CATEGORY_LABEL[category]}</h1>
    <p class="lede">
      ${
        category === 'local'
          ? 'Weddings close to home. Search stays within this section. Each bride has one private profile with her wedding, inspiration, agreement and payments.'
          : 'Travel weddings and special destinations. Search stays within this section. Each bride has one private profile with her wedding, inspiration, agreement and payments.'
      }
    </p>
    <form class="finder" method="get" action="/admin/brides/${category}" data-live-search>
      ${searchBar(`Search ${noun} brides`, q, 'Search name, date, venue, email…')}
      ${filterControls(
        [
          { name: 'show', label: 'Show', current: show, options: SHOWS, chips: true },
          { name: 'sort', label: 'Sort', current: sort, options: SORTS },
          { name: 'stage', label: 'Stage', current: stage, options: STAGE_OPTS },
        ],
        html`<label class="pill-select pill-jump">
          <span>Open</span>
          <select data-open-bride aria-label="Open a bride">
            <option value="">Select bride…</option>
            ${scoped.map((w) => html`<option value="/admin/weddings/${w.id}/wedding">${w.bride_name}</option>`)}
          </select>
        </label>`,
      )}
      <button class="btn btn-line finder-go">Search</button>
    </form>
    <p class="loading" data-loading hidden>Searching…</p>
    ${results}

    <p class="notice">Brides never see this list. An invitation must be sent by you after the booking is reviewed.</p>`;
  return page(shell(ctx, { title: CATEGORY_LABEL[category], active: category, body }));
}

// ── Create / edit a wedding ───────────────────────────────────────────────────
interface WeddingInput {
  category: string;
  bride_name: string;
  bride_email: string;
  phone: string;
  wedding_date: string;
  timezone: string;
  ready_by: string;
  venue: string;
  location: string;
  getting_ready: string;
  party_size: string;
  collection: string;
  quote: string;
  stage: string;
  status: string;
  date_reserved: string;
  travel_notes: string;
  client_notes: string;
  private_notes: string;
}

const TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Puerto_Rico',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Lisbon',
  'Europe/Paris',
  'Europe/Rome',
  'Europe/Athens',
  'Atlantic/Azores',
  'Pacific/Honolulu',
];

function readWeddingForm(ctx: AuthedCtx): WeddingInput {
  const f = (n: string, max = 200) => field(ctx.form, n, max);
  return {
    category: f('category'),
    bride_name: f('bride_name', 120),
    bride_email: f('bride_email', 160).toLowerCase(),
    phone: f('phone', 40),
    wedding_date: f('wedding_date', 10),
    timezone: f('timezone', 60),
    ready_by: f('ready_by', 60),
    venue: f('venue', 160),
    location: f('location', 160),
    getting_ready: f('getting_ready', 160),
    party_size: f('party_size', 3),
    collection: f('collection', 80),
    quote: f('quote', 20),
    stage: f('stage', 20),
    status: f('status', 20),
    date_reserved: f('date_reserved', 2),
    travel_notes: f('travel_notes', 2000),
    client_notes: f('client_notes', 2000),
    private_notes: f('private_notes', 4000),
  };
}

function validateWedding(v: WeddingInput): Record<string, string> {
  const e: Record<string, string> = {};
  if (!isCategory(v.category)) e.category = 'Choose Local or Destination.';
  if (v.bride_name.length < 2) e.bride_name = 'Enter the bride’s name.';
  if (!isEmail(v.bride_email)) e.bride_email = 'Enter a valid email address.';
  if (v.wedding_date && !isIsoDate(v.wedding_date)) e.wedding_date = 'Use a valid date.';
  const size = Number(v.party_size || '1');
  if (!Number.isInteger(size) || size < 1 || size > 99) e.party_size = 'Enter a number from 1 to 99.';
  if (v.quote && (parseMoney(v.quote) === null || (parseMoney(v.quote) ?? 0) < 0))
    e.quote = 'Enter an amount such as 1350 or 1,350.00.';
  if (v.stage && !STAGES.includes(v.stage as Stage)) e.stage = 'Choose a stage.';
  if (v.status && !['active', 'cancelled', 'archived'].includes(v.status)) e.status = 'Choose a status.';
  if (v.timezone && !TIMEZONES.includes(v.timezone)) e.timezone = 'Choose a time zone.';
  return e;
}

function weddingForm(
  ctx: AuthedCtx,
  v: WeddingInput,
  errors: Record<string, string>,
  mode: 'new' | 'edit',
  action: string,
  cancel: string,
) {
  const err = (k: string) => (errors[k] ? html`<span class="field-error">${errors[k]}</span>` : '');
  const input = (name: keyof WeddingInput, label: string, attrs: SafeHtml | '' = '', hint = '') =>
    html`<label class="field ${errors[name] ? 'bad' : ''}"><span>${label}</span><input name="${name}" value="${v[name]}" ${attrs} />${hint ? html`<small>${hint}</small>` : ''}${err(name)}</label>`;
  const area = (name: keyof WeddingInput, label: string, hint: string) =>
    html`<label class="field"><span>${label}</span><textarea name="${name}" rows="3">${v[name]}</textarea><small>${hint}</small></label>`;
  const opt = (value: string, label: string, current: string) =>
    html`<option value="${value}" ${value === current ? html`selected` : ''}>${label}</option>`;
  return html`<form method="post" action="${action}" class="card form" novalidate>
    ${csrfField(ctx)}
    <fieldset>
      <legend>The bride</legend>
      <div class="form-grid">
        ${input('bride_name', 'Bride’s name', html`required autocomplete="off"`)}
        ${input('bride_email', 'Email', html`type="email" required autocomplete="off"`, 'Her invitation and sign-in links go only to this address.')}
        ${input('phone', 'Phone', html`type="tel" autocomplete="off"`)}
        <label class="field ${errors.category ? 'bad' : ''}"><span>Wedding type</span>
          <select name="category">${opt('local', 'Local', v.category)}${opt('destination', 'Destination', v.category)}</select>
          <small>You can change this later; nothing is lost.</small>${err('category')}
        </label>
      </div>
    </fieldset>
    <fieldset>
      <legend>The wedding</legend>
      <div class="form-grid">
        ${input('wedding_date', 'Wedding date', html`type="date"`)}
        <label class="field"><span>Time zone of the wedding</span>
          <select name="timezone">${TIMEZONES.map((z) => opt(z, z.replace('_', ' '), v.timezone || 'America/New_York'))}</select>
        </label>
        ${input('venue', 'Venue')} ${input('location', 'Location', '', 'City and state, or country.')}
        ${input('getting_ready', 'Getting-ready location')} ${input('ready_by', 'Ready-by time', '', 'For example 11:30 AM.')}
        ${input('party_size', 'People receiving makeup', html`type="number" min="1" max="99" inputmode="numeric"`, 'Including the bride.')}
        <label class="field"><span>Collection</span>
          <input name="collection" value="${v.collection}" list="collections" />
          <datalist id="collections">${COLLECTIONS.map((c) => html`<option value="${c}"></option>`)}</datalist>
          <small>For reference. It never sets the price or approves a booking.</small>
        </label>
        ${input('quote', 'Your reviewed quote (USD)', html`inputmode="decimal" placeholder="e.g. 1,350"`, 'Leave blank until you have reviewed the wedding.')}
      </div>
      ${area('travel_notes', 'Travel notes', 'Distance, travel fees, accommodation. Shown to the bride.')}
    </fieldset>
    ${
      mode === 'edit'
        ? html`<fieldset>
          <legend>Progress</legend>
          <div class="form-grid">
            <label class="field"><span>Journey stage</span><select name="stage">${STAGES.map((s) => opt(s, STAGE_LABEL[s], v.stage))}</select></label>
            <label class="field"><span>Status</span>
              <select name="status">${opt('active', 'Active', v.status)}${opt('cancelled', 'Cancelled', v.status)}${opt('archived', 'Archived (hidden from lists)', v.status)}</select>
            </label>
            <label class="check"><input type="checkbox" name="date_reserved" value="1" ${v.date_reserved === '1' ? html`checked` : ''} /><span>Date reserved<small>Tick once the signed agreement and retainer are in place.</small></span></label>
          </div>
        </fieldset>`
        : ''
    }
    <fieldset>
      <legend>Notes</legend>
      ${area('client_notes', 'What comes next — shown to the bride', 'A short, friendly note about her next step.')}
      ${area('private_notes', 'Private notes — only you', 'Never shown to the bride.')}
    </fieldset>
    <div class="form-actions">
      <button class="btn btn-ink">${mode === 'new' ? 'Create wedding' : 'Save changes'}</button>
      <a class="btn btn-line" href="${cancel}">Cancel</a>
    </div>
    ${mode === 'new' ? html`<p class="muted">Creating a wedding does not email anyone. You review and send the invitation as a separate step.</p>` : ''}
  </form>`;
}

async function emailBelongsToAdmin(db: Db, email: string) {
  return Boolean(await db.first(`SELECT 1 AS x FROM users WHERE email = ? AND role = 'admin'`, email));
}

async function newWedding(ctx: AuthedCtx) {
  const category = ctx.params.category ?? '';
  if (!isCategory(category)) return notFound();
  const blank: WeddingInput = {
    category,
    bride_name: '',
    bride_email: '',
    phone: '',
    wedding_date: '',
    timezone: 'America/New_York',
    ready_by: '',
    venue: '',
    location: '',
    getting_ready: '',
    party_size: '1',
    collection: '',
    quote: '',
    stage: 'inquiry',
    status: 'active',
    date_reserved: '',
    travel_notes: '',
    client_notes: '',
    private_notes: '',
  };
  let v = blank;
  let errors: Record<string, string> = {};
  if (ctx.req.method === 'POST') {
    v = readWeddingForm(ctx);
    errors = validateWedding(v);
    if (!errors.bride_email && (await emailBelongsToAdmin(ctx.db, v.bride_email)))
      errors.bride_email = 'That address is the studio’s own sign-in.';
    if (Object.keys(errors).length === 0) {
      const id = newId();
      const t = now();
      await ctx.db.run(
        `INSERT INTO weddings (id, category, bride_name, bride_email, phone, wedding_date, timezone, ready_by, venue, location, getting_ready,
           party_size, collection, quote_cents, travel_notes, client_notes, private_notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        v.category,
        v.bride_name,
        v.bride_email,
        v.phone,
        v.wedding_date || null,
        v.timezone || 'America/New_York',
        v.ready_by,
        v.venue,
        v.location,
        v.getting_ready,
        Number(v.party_size || '1'),
        v.collection,
        v.quote ? parseMoney(v.quote) : null,
        v.travel_notes,
        v.client_notes,
        v.private_notes,
        t,
        t,
      );
      await audit(ctx, 'wedding.create', { weddingId: id });
      return redirect(`/admin/weddings/${id}/wedding?m=created`);
    }
  }
  const body = html`
    <div class="page-head"><a class="text-link" href="/admin/brides/${category}">← Back to ${CATEGORY_LABEL[category]}</a></div>
    <p class="eyebrow">New wedding</p>
    <h1 class="page-title">Invite a bride</h1>
    <p class="lede">Start with her wedding details. Nothing is sent until you send her contract.</p>
    ${weddingForm(ctx, v, errors, 'new', `/admin/brides/${category}/new`, `/admin/brides/${category}`)}`;
  return page(
    shell(ctx, { title: 'Invite a bride', active: category, body }),
    Object.keys(errors).length ? 422 : 200,
  );
}

async function editWedding(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  let v: WeddingInput = {
    ...w,
    wedding_date: w.wedding_date ?? '',
    party_size: String(w.party_size),
    quote: w.quote_cents === null ? '' : (w.quote_cents / 100).toFixed(2),
    date_reserved: String(w.date_reserved),
  };
  let errors: Record<string, string> = {};
  if (ctx.req.method === 'POST') {
    v = readWeddingForm(ctx);
    errors = validateWedding(v);
    if (!errors.bride_email && v.bride_email !== w.bride_email) {
      const taken = await ctx.db.first(
        'SELECT 1 AS x FROM users WHERE email = ? AND id <> ?',
        v.bride_email,
        w.client_user_id ?? '',
      );
      if (taken) errors.bride_email = 'That address already belongs to another portal account.';
    }
    if (Object.keys(errors).length === 0) {
      const t = now();
      const batch = [
        stmt(
          `UPDATE weddings SET category = ?, bride_name = ?, bride_email = ?, phone = ?, wedding_date = ?, timezone = ?, ready_by = ?, venue = ?,
             location = ?, getting_ready = ?, party_size = ?, collection = ?, quote_cents = ?, stage = ?, status = ?, date_reserved = ?,
             travel_notes = ?, client_notes = ?, private_notes = ?, updated_at = ? WHERE id = ?`,
          v.category,
          v.bride_name,
          v.bride_email,
          v.phone,
          v.wedding_date || null,
          v.timezone || w.timezone,
          v.ready_by,
          v.venue,
          v.location,
          v.getting_ready,
          Number(v.party_size || '1'),
          v.collection,
          v.quote ? parseMoney(v.quote) : null,
          v.stage || w.stage,
          v.status || w.status,
          v.date_reserved === '1' ? 1 : 0,
          v.travel_notes,
          v.client_notes,
          v.private_notes,
          t,
          w.id,
        ),
      ];
      if (v.bride_email !== w.bride_email) {
        // A changed address must not leave working links or sessions behind for the old one.
        batch.push(
          stmt(
            'UPDATE invitations SET revoked_at = ? WHERE wedding_id = ? AND accepted_at IS NULL AND revoked_at IS NULL',
            t,
            w.id,
          ),
        );
        if (w.client_user_id) {
          batch.push(stmt('UPDATE users SET email = ? WHERE id = ?', v.bride_email, w.client_user_id));
          batch.push(stmt('DELETE FROM sessions WHERE user_id = ?', w.client_user_id));
          batch.push(stmt('DELETE FROM login_tokens WHERE user_id = ?', w.client_user_id));
        }
      }
      if (w.client_user_id && v.bride_name !== w.bride_name)
        batch.push(stmt('UPDATE users SET name = ? WHERE id = ?', v.bride_name, w.client_user_id));
      await ctx.db.batch(batch);
      await audit(ctx, 'wedding.update', {
        weddingId: w.id,
        detail: v.category !== w.category ? `category ${w.category} → ${v.category}` : '',
      });
      return redirect(`/admin/weddings/${w.id}/wedding?m=saved`);
    }
  }
  const body = html`
    <div class="page-head"><a class="text-link" href="/admin/weddings/${w.id}/wedding">← Back to ${w.bride_name}</a></div>
    <p class="eyebrow">Edit wedding</p>
    <h1 class="page-title">${w.bride_name}</h1>
    ${weddingForm(ctx, v, errors, 'edit', `/admin/weddings/${w.id}/edit`, `/admin/weddings/${w.id}/wedding`)}`;
  return page(
    shell(ctx, { title: `Edit ${w.bride_name}`, active: w.category, body }),
    Object.keys(errors).length ? 422 : 200,
  );
}

// ── Bride profile frame (banner + four tabs) ──────────────────────────────────
export const PROFILE_TABS = ['wedding', 'inspiration', 'agreement', 'payments', 'timeline'] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];
const TAB_LABEL: Record<ProfileTab, string> = {
  wedding: 'Wedding',
  inspiration: 'Photos & Files',
  agreement: 'Agreement',
  payments: 'Payments',
  timeline: 'Timeline',
};

export function profilePage(ctx: AuthedCtx, w: Wedding, tab: ProfileTab, content: Part) {
  const body = html`
    <div class="page-head">
      <a class="text-link" href="/admin/brides/${w.category}">← Back to ${CATEGORY_LABEL[w.category]}</a>
      <p class="eyebrow">Client record</p>
    </div>
    ${hero({
      compact: true,
      eyebrow: w.collection || (w.category === 'local' ? 'Local wedding' : 'Destination wedding'),
      title: w.bride_name,
      sub: html`${whenWhere(w)}<br />${chip(STAGE_LABEL[w.stage], 'light')}${w.status !== 'active' ? chip(w.status, 'light') : ''}`,
      image: '/img/hero-atelier.jpg',
    })}
    <nav class="tabs" aria-label="Bride profile">
      ${PROFILE_TABS.map((t) => html`<a href="/admin/weddings/${w.id}/${t}" class="${t === tab ? 'on' : ''}" ${t === tab ? html`aria-current="page"` : ''}>${TAB_LABEL[t]}</a>`)}
    </nav>
    ${content}`;
  return page(shell(ctx, { title: w.bride_name, active: w.category, body }));
}

/** Bridal preview (trial): Leti enters it once it's booked; the journey, the bride's
 *  portal and the iPhone calendar follow. */
function previewCard(ctx: AuthedCtx, w: Wedding) {
  return html`<section class="card" id="preview">
    <p class="eyebrow">Bridal preview</p>
    <h2>${w.preview_date ? `${longDate(w.preview_date)}${w.preview_time ? ` · ${w.preview_time}` : ''}` : 'Not scheduled yet'}</h2>
    <form method="post" action="/admin/weddings/${w.id}/preview" class="stack">
      ${csrfField(ctx)}
      <div class="form-grid">
        <label class="field"><span>Date</span><input type="date" name="preview_date" value="${w.preview_date ?? ''}" /></label>
        <label class="field"><span>Time</span><input name="preview_time" value="${w.preview_time}" maxlength="40" placeholder="10:00 AM" /></label>
      </div>
      <div class="btn-row">
        <button class="btn btn-ink btn-sm">${w.preview_date ? 'Save changes' : 'Save preview'}</button>
        ${w.preview_date ? html`<button class="btn btn-line btn-sm" name="clear" value="1" formnovalidate>Remove</button>` : ''}
      </div>
      <p class="muted small-note">She sees it in her portal and gets an email; it also appears on your iPhone calendar.</p>
    </form>
  </section>`;
}

async function previewSave(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  const clear = field(ctx.form, 'clear') === '1';
  const date = clear ? '' : field(ctx.form, 'preview_date', 10);
  const time = clear ? '' : field(ctx.form, 'preview_time', 40);
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))
    return redirect(`/admin/weddings/${w.id}/wedding?m=bad-input#preview`);
  await ctx.db.run(
    'UPDATE weddings SET preview_date = ?, preview_time = ?, updated_at = ? WHERE id = ?',
    date || null,
    time,
    now(),
    w.id,
  );
  await audit(ctx, 'wedding.preview', { weddingId: w.id, detail: date ? `${date} ${time}` : 'removed' });
  if (date && (date !== w.preview_date || time !== w.preview_time))
    ctx.defer(
      notifyBride(ctx, ctx.env.PUBLIC_ORIGIN || ctx.url.origin, w.id, {
        kind: 'preview_scheduled',
        title: `Your bridal preview is booked: ${longDate(date)}${time ? ` at ${time}` : ''}`,
        body: 'It’s on your journey in your portal. See you then!',
        href: '/my',
      }),
    );
  return redirect(`/admin/weddings/${w.id}/wedding?m=saved#preview`);
}

/** Sets up her portal if needed and emails her personal link (never expires). */
export async function sendPortalLink(ctx: AuthedCtx, w: Wedding): Promise<boolean> {
  const uid = await ensureBrideAccount(ctx.db, w);
  if (!uid) return false;
  const link = await signInLink(ctx, uid, 'lasting', '/my');
  await sendMail(ctx, portalLinkMail(w.bride_email, firstName(w.bride_name), link, w.id));
  await audit(ctx, 'portal.link_sent', { weddingId: w.id });
  return true;
}

async function accessCard(ctx: AuthedCtx, w: Wedding) {
  const [user] = await Promise.all([
    w.client_user_id
      ? ctx.db.first<{
          id: string;
          name: string;
          status: string;
          last_login_at: string | null;
          avatar_updated_at: string | null;
        }>(
          'SELECT id, name, status, last_login_at, avatar_updated_at FROM users WHERE id = ?',
          w.client_user_id,
        )
      : null,
  ]);
  const post = (action: string, label: string, cls = 'btn-line', extra: SafeHtml | '' = '') =>
    html`<form method="post" action="/admin/weddings/${w.id}/${action}">${csrfField(ctx)}${extra}<button class="btn ${cls} btn-sm">${label}</button></form>`;
  let state: SafeHtml;
  let actions: Part;
  if (user) {
    const on = user.status === 'active';
    state = html`<div class="who">${avatarImg({ id: user.id, name: user.name, avatarAt: user.avatar_updated_at }, 'avatar avatar-md')}${on ? chip('Portal active', 'ok') : chip('Access switched off', 'warn')}</div>
      <p class="muted">${user.last_login_at ? `Last signed in ${shortStamp(user.last_login_at)}.` : 'Has not signed in yet.'} She signs in with the links emailed to ${w.bride_email} — they never expire.</p>`;
    actions = on
      ? html`${post('send-link', 'Send her portal link', 'btn-ink')}${post('access', 'Switch off access', 'btn-line', html`<input type="hidden" name="to" value="off" />`)}`
      : post('access', 'Restore access', 'btn-ink', html`<input type="hidden" name="to" value="on" />`);
  } else {
    // No separate invitation: her portal opens when you send her contract.
    state = html`${chip('Opens with her contract', 'muted')}
      <p class="muted">She can’t see anything yet. When you send her contract, her portal is set up and her email’s link opens it straight to the contract — the link never expires.</p>`;
    actions = html`<a class="btn btn-ink btn-sm" href="/admin/weddings/${w.id}/agreement">Prepare &amp; send her contract</a>${post('send-link', 'Send her portal link now', 'btn-line')}`;
  }
  return html`<section class="card">
    <p class="eyebrow">Portal access</p>
    <h2>Her private login</h2>
    ${state}
    <div class="btn-row">${actions}</div>
  </section>`;
}

async function weddingTab(ctx: AuthedCtx, w: Wedding) {
  const content = html`
    <div class="grid-2 grid-wide-left">
      <section class="card">
        <div class="card-head">
          <div><p class="eyebrow">Wedding profile</p><h2>Her special day</h2></div>
          <a class="btn btn-line btn-sm" href="/admin/weddings/${w.id}/edit">Edit details</a>
        </div>
        ${details([
          ['Wedding type', w.category === 'local' ? 'Local' : 'Destination'],
          ['Wedding date', longDate(w.wedding_date)],
          ['Venue', w.venue],
          ['Location', w.location],
          ['Getting ready', w.getting_ready],
          ['Ready-by time', w.ready_by ? `${w.ready_by} (${w.timezone.replace('_', ' ')})` : ''],
          ['Makeup party', partyLabel(w.party_size)],
          ['Collection', w.collection],
          ['Reviewed quote', w.quote_cents === null ? 'Not yet set' : money(w.quote_cents)],
          ['Date reserved', w.date_reserved ? 'Yes' : 'Not yet'],
          ['Email', w.bride_email],
          ['Phone', w.phone],
        ])}
        ${w.travel_notes ? html`<p class="eyebrow gap">Travel notes</p><p class="prose">${w.travel_notes}</p>` : ''}
        ${w.client_notes ? html`<p class="eyebrow gap">What comes next · shown to the bride</p><p class="prose">${w.client_notes}</p>` : ''}
        ${w.private_notes ? html`<p class="eyebrow gap">Private notes · only you</p><p class="prose">${w.private_notes}</p>` : ''}
      </section>
      <div class="stack">
        <section class="card"><p class="eyebrow">Bridal process</p><h2>The journey</h2>${journeyList(await journeyFor(ctx.db, w))}</section>
        ${previewCard(ctx, w)}
        ${await accessCard(ctx, w)}
        ${await extrasCards(ctx, w.id)}
        ${await lifecycleCard(ctx, w)}
        <section class="card">
          <p class="eyebrow">Records</p>
          <h2>Export</h2>
          <p class="muted">Download everything recorded for this bride.</p>
          <a class="btn btn-line btn-sm" href="/admin/weddings/${w.id}/export">Download record (JSON)</a>
        </section>
      </div>
    </div>`;
  return profilePage(ctx, w, 'wedding', content);
}

// ── Invitations ───────────────────────────────────────────────────────────────
async function inviteReview(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  const days = inviteDays((await getSettings(ctx.db)).invite_expiry_days);
  const preview = inviteMail(
    w.bride_email,
    firstName(w.bride_name),
    `${ctx.url.origin}/invite/…`,
    days,
    w.id,
  );
  const body = html`
    <div class="page-head"><a class="text-link" href="/admin/weddings/${w.id}/wedding">← Back to ${w.bride_name}</a></div>
    <p class="eyebrow">Invitation</p>
    <h1 class="page-title">Review before sending</h1>
    <p class="lede">This is exactly what ${firstName(w.bride_name)} will receive. Sending it replaces any earlier invitation, so only the newest link works.</p>
    <section class="card">
      ${details([
        ['To', w.bride_email],
        ['Subject', preview.subject],
        [
          'Link expires',
          days === 0
            ? 'Never · single use, until you revoke or resend it'
            : `${days} day${days === 1 ? '' : 's'} after sending · single use`,
        ],
      ])}
      <pre class="mail">${preview.text.replace('{link}', preview.link ?? '')}</pre>
      ${ctx.cfg.emailMode === 'capture' ? html`<p class="notice">Email sending is switched off in this environment. The invitation will be recorded in Settings → Email log, and nothing will leave the portal.</p>` : ''}
      <form method="post" action="/admin/weddings/${w.id}/invite" class="form-actions">
        ${csrfField(ctx)}
        <button class="btn btn-ink">Send invitation</button>
        <a class="btn btn-line" href="/admin/weddings/${w.id}/wedding">Cancel</a>
      </form>
    </section>`;
  return page(shell(ctx, { title: 'Invitation', active: w.category, body }));
}

async function inviteSend(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  if (w.status !== 'active') return redirect(`/admin/weddings/${w.id}/wedding?m=bad-input`);
  const { result } = await sendInvitation(ctx, w, ctx.session.user.id);
  await audit(ctx, 'invite.send', { weddingId: w.id, detail: result });
  const m = result === 'sent' ? 'invited' : result === 'captured' ? 'invited-captured' : 'invite-failed';
  return redirect(`/admin/weddings/${w.id}/wedding?m=${m}`);
}

async function inviteRevoke(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  await ctx.db.run(
    'UPDATE invitations SET revoked_at = ? WHERE wedding_id = ? AND accepted_at IS NULL AND revoked_at IS NULL',
    now(),
    w.id,
  );
  await audit(ctx, 'invite.revoke', { weddingId: w.id });
  return redirect(`/admin/weddings/${w.id}/wedding?m=revoked`);
}

async function accessToggle(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w?.client_user_id) return notFound();
  const off = field(ctx.form, 'to') === 'off';
  await ctx.db.batch([
    stmt(
      `UPDATE users SET status = ? WHERE id = ? AND role = 'client'`,
      off ? 'disabled' : 'active',
      w.client_user_id,
    ),
    ...(off
      ? [
          stmt('DELETE FROM sessions WHERE user_id = ?', w.client_user_id),
          stmt('DELETE FROM login_tokens WHERE user_id = ?', w.client_user_id),
        ]
      : []),
  ]);
  await audit(ctx, off ? 'access.disable' : 'access.enable', { weddingId: w.id });
  return redirect(`/admin/weddings/${w.id}/wedding?m=${off ? 'access-off' : 'access-on'}`);
}

// ── Payments across both categories ───────────────────────────────────────────
async function loadAllLedgers(db: Db) {
  // One round trip for all three reads.
  const [w, c, r] = await db.batch([
    stmt(`SELECT * FROM weddings WHERE status <> 'archived' ORDER BY wedding_date IS NULL, wedding_date`),
    stmt('SELECT * FROM charges'),
    stmt('SELECT * FROM receipts'),
  ]);
  const weddings = (w ?? []) as unknown as Wedding[];
  const charges = (c ?? []) as unknown as Charge[];
  const receipts = (r ?? []) as unknown as Receipt[];
  return weddings.map((w) => ({
    w,
    ledger: buildLedger(
      charges.filter((c) => c.wedding_id === w.id),
      receipts.filter((r) => r.wedding_id === w.id),
    ),
  }));
}

async function payments(ctx: AuthedCtx) {
  const rows = await loadAllLedgers(ctx.db);
  const sum = (pick: (l: ReturnType<typeof buildLedger>) => number) =>
    rows.reduce((s, r) => s + pick(r.ledger), 0);
  const recent = await ctx.db.all<Receipt & { bride_name: string }>(
    `SELECT r.*, w.bride_name FROM receipts r JOIN weddings w ON w.id = r.wedding_id
      WHERE r.voided_at IS NULL ORDER BY r.received_on DESC, r.created_at DESC LIMIT 8`,
  );
  const body = html`
    <div class="page-head"><p class="eyebrow">Payments</p></div>
    <p class="eyebrow eyebrow-ink">Balances and receipts</p>
    <h1 class="page-title">Payments</h1>
    <p class="lede">Every bride, local and destination. A payment is “verified” only when a trusted card settlement confirms it; anything you enter by hand stays marked unverified.</p>
    <div class="kpis">
      <div class="kpi"><p class="kpi-label">Scheduled</p><p class="kpi-value">${money(sum((l) => l.due))}</p><p class="kpi-note">Retainers and balances</p></div>
      <div class="kpi"><p class="kpi-label">Paid · verified</p><p class="kpi-value">${money(sum((l) => l.verified))}</p><p class="kpi-note">Confirmed card payments</p></div>
      <div class="kpi"><p class="kpi-label">Recorded · unverified</p><p class="kpi-value">${money(sum((l) => l.unverified))}</p><p class="kpi-note">Entered by hand</p></div>
      <div class="kpi"><p class="kpi-label">Outstanding</p><p class="kpi-value">${money(sum((l) => l.outstanding))}</p><p class="kpi-note">Not yet received</p></div>
    </div>
    <section class="card">
      <p class="eyebrow">By bride</p>
      <h2>Balances</h2>
      ${
        rows.length === 0
          ? html`<p class="muted">No weddings yet.</p>`
          : html`<table class="table">
            <thead><tr><th>Bride</th><th>Wedding</th><th class="num">Quote</th><th class="num">Scheduled</th><th class="num">Received</th><th class="num">Outstanding</th></tr></thead>
            <tbody>
              ${rows.map(
                ({ w, ledger }) =>
                  html`<tr>
                    <td data-label="Bride"><a class="text-link" href="/admin/weddings/${w.id}/payments">${w.bride_name}</a><span class="sub">${w.category === 'local' ? 'Local' : 'Destination'}</span></td>
                    <td data-label="Wedding">${longDate(w.wedding_date)}</td>
                    <td data-label="Quote" class="num">${money(w.quote_cents)}</td>
                    <td data-label="Scheduled" class="num">${money(ledger.due)}</td>
                    <td data-label="Received" class="num">${money(ledger.verified + ledger.unverified)}${ledger.unverified > 0 ? html`<span class="sub">${money(ledger.unverified)} unverified</span>` : ''}</td>
                    <td data-label="Outstanding" class="num">${money(ledger.outstanding)}</td>
                  </tr>`,
              )}
            </tbody>
          </table>`
      }
    </section>
    <section class="card">
      <p class="eyebrow">Latest</p>
      <h2>Recent receipts</h2>
      ${
        recent.length === 0
          ? html`<p class="muted">No payments have been recorded yet.</p>`
          : html`<ul class="rows">
            ${recent.map(
              (r) =>
                html`<li class="row"><a href="/admin/weddings/${r.wedding_id}/payments">${r.bride_name}<span class="sub">${longDate(r.received_on)} · ${r.source === 'stripe' ? 'Card (Stripe)' : r.method || 'Recorded by hand'}</span></a
                  ><span class="row-end">${money(r.amount_cents)} ${r.verified === 1 ? chip('Verified', 'ok') : chip('Unverified', 'solid')}</span></li>`,
            )}
          </ul>`
      }
    </section>
    <p class="notice">Online card payments are ${ctx.cfg.stripeMode === 'disabled' ? 'not connected yet. No card details are collected anywhere in this portal.' : `connected in ${ctx.cfg.stripeMode} mode.`}</p>`;
  return page(shell(ctx, { title: 'Payments', active: 'payments', body }));
}

// ── Analytics ─────────────────────────────────────────────────────────────────
/** One measure, one hue: label · bar · value. The number is always printed, never colour-only. */
function bars(rows: [string, number][], format: (n: number) => string = String) {
  const max = Math.max(1, ...rows.map(([, n]) => n));
  if (rows.length === 0) return html`<p class="muted">Nothing to show yet.</p>`;
  return html`<ul class="bars">
    ${rows.map(
      ([label, n]) =>
        html`<li title="${label}: ${format(n)}"><span class="bar-label">${label}</span><progress class="bar" max="${max}" value="${Math.max(0, n)}" aria-hidden="true"></progress><span class="bar-value">${format(n)}</span></li>`,
    )}
  </ul>`;
}

async function analytics(ctx: AuthedCtx) {
  const [rows, agreements] = await Promise.all([
    loadAllLedgers(ctx.db),
    ctx.db.all<{ status: string; n: number }>(
      `SELECT a.status, COUNT(*) AS n FROM agreements a JOIN weddings w ON w.id = a.wedding_id WHERE w.status <> 'archived' GROUP BY a.status`,
    ),
  ]);
  const active = rows.filter((r) => r.w.status === 'active');
  const count = <K extends string>(key: (w: Wedding) => K) => {
    const m = new Map<K, number>();
    for (const { w } of active) m.set(key(w), (m.get(key(w)) ?? 0) + 1);
    return m;
  };
  const byMonth = [...count((w) => (w.wedding_date ? w.wedding_date.slice(0, 7) : ''))]
    .filter(([k]) => k)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, 12);
  const byStage = count((w) => w.stage);
  const byCollection = [...count((w) => w.collection || 'Not decided')].sort((a, b) => b[1] - a[1]);
  const byCategory = count((w) => w.category);
  const ag = (s: string) => agreements.find((a) => a.status === s)?.n ?? 0;
  const quoted = active.reduce((s, r) => s + (r.w.quote_cents ?? 0), 0);
  const sum = (pick: (l: ReturnType<typeof buildLedger>) => number) =>
    active.reduce((s, r) => s + pick(r.ledger), 0);

  const body = html`
    <div class="page-head"><p class="eyebrow">Analytics</p></div>
    <p class="eyebrow eyebrow-ink">Bookings, agreements, revenue status</p>
    <h1 class="page-title">Analytics</h1>
    <p class="lede">A quiet read of where your bridal business stands, drawn live from the records in this portal.</p>
    <div class="kpis">
      <div class="kpi"><p class="kpi-label">Active weddings</p><p class="kpi-value">${active.length}</p><p class="kpi-note">${byCategory.get('local') ?? 0} local · ${byCategory.get('destination') ?? 0} destination</p></div>
      <div class="kpi"><p class="kpi-label">Dates reserved</p><p class="kpi-value">${active.filter((r) => r.w.date_reserved).length}</p><p class="kpi-note">Marked reserved by you</p></div>
      <div class="kpi"><p class="kpi-label">Agreements signed</p><p class="kpi-value">${ag('signed')}</p><p class="kpi-note">${ag('sent')} awaiting signature · ${ag('draft')} draft</p></div>
      <div class="kpi"><p class="kpi-label">Quoted</p><p class="kpi-value">${money(quoted)}</p><p class="kpi-note">Reviewed quotes, active weddings</p></div>
    </div>
    <div class="grid-2">
      <section class="card"><p class="eyebrow">Bookings</p><h2>Weddings by month</h2>${bars(byMonth.map(([k, n]) => [monthLabel(k), n]))}</section>
      <section class="card"><p class="eyebrow">Pipeline</p><h2>Where each bride is</h2>${bars(STAGES.map((s) => [STAGE_LABEL[s], byStage.get(s) ?? 0]))}</section>
      <section class="card"><p class="eyebrow">Collections</p><h2>What brides choose</h2>${bars(byCollection)}</section>
      <section class="card">
        <p class="eyebrow">Revenue status</p>
        <h2>Scheduled vs received</h2>
        ${bars(
          [
            ['Scheduled', sum((l) => l.due)],
            ['Paid · verified', sum((l) => l.verified)],
            ['Recorded · unverified', sum((l) => l.unverified)],
            ['Outstanding', sum((l) => l.outstanding)],
          ],
          money,
        )}
        <p class="muted">Unverified amounts were entered by hand and are not confirmed by a payment provider.</p>
      </section>
    </div>`;
  return page(shell(ctx, { title: 'Analytics', active: 'analytics', body }));
}

// ── Settings ──────────────────────────────────────────────────────────────────
async function settings(ctx: AuthedCtx) {
  if (ctx.req.method === 'POST') {
    const contact = field(ctx.form, 'contact_email', 160).toLowerCase();
    const days = Number(field(ctx.form, 'invite_expiry_days', 3) || '0');
    const name = field(ctx.form, 'display_name', 80);
    if (!isEmail(contact) || !Number.isInteger(days) || days < 0 || days > 365 || name.length < 2)
      return redirect('/admin/settings?m=bad-input');
    await setSetting(ctx.db, 'contact_email', contact);
    await setSetting(ctx.db, 'contact_phone', field(ctx.form, 'contact_phone', 40));
    await setSetting(ctx.db, 'studio_address', field(ctx.form, 'studio_address', 200));
    await setSetting(ctx.db, 'invite_expiry_days', String(days));
    await setSetting(
      ctx.db,
      'agreement_reminder',
      field(ctx.form, 'agreement_reminder') === 'on' ? 'on' : 'off',
    );
    await ctx.db.run('UPDATE users SET name = ? WHERE id = ?', name, ctx.session.user.id);
    await audit(ctx, 'settings.update');
    return redirect('/admin/settings?m=saved');
  }
  const guides = await ctx.db.all<GuideRow>('SELECT * FROM guides');
  const calUrl = `${ctx.env.PUBLIC_ORIGIN || ctx.url.origin}/calendar/${await calendarToken(ctx.db)}.ics`;
  const [s, outbox, studioDocs, sessions] = await Promise.all([
    getSettings(ctx.db),
    ctx.db.all<{
      id: string;
      kind: string;
      to_email: string;
      subject: string;
      status: string;
      body_text: string;
      created_at: string;
    }>(
      'SELECT id, kind, to_email, subject, status, body_text, created_at FROM email_outbox ORDER BY created_at DESC LIMIT 15',
    ),
    ctx.db.all<{ id: string; title: string; client_visible: number; size_bytes: number }>(
      `SELECT id, title, client_visible, size_bytes FROM files WHERE wedding_id IS NULL AND deleted_at IS NULL ORDER BY created_at DESC`,
    ),
    ctx.db.first<{ n: number }>(
      'SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND id <> ?',
      ctx.session.user.id,
      ctx.session.id,
    ),
  ]);
  const { cfg } = ctx;
  const storageLabel = {
    r2: 'Private R2 bucket',
    interim: 'Interim private storage (R2 not yet activated)',
    none: 'Not switched on — uploads unavailable',
  }[cfg.fileBackend];
  const signingLabel = {
    disabled: 'Off — awaiting legal review',
    demo: 'Demonstration only — not legally binding',
    live: 'Live',
  }[cfg.signingMode];
  const body = html`
    <div class="page-head"><p class="eyebrow">Settings</p>${signOutButton(ctx, 'head')}</div>
    <p class="eyebrow eyebrow-ink">Brand contacts, invitations, preferences</p>
    <h1 class="page-title">Settings</h1>
    ${avatarEditor(ctx)}
    <form method="post" action="/admin/settings" class="card form">
      ${csrfField(ctx)}
      <fieldset>
        <legend>Studio contact shown to brides</legend>
        <div class="form-grid">
          <label class="field"><span>Bridal email</span><input type="email" name="contact_email" value="${s.contact_email}" required /></label>
          <label class="field"><span>Phone</span><input type="tel" name="contact_phone" value="${s.contact_phone}" /></label>
          <label class="field grow"><span>Studio address</span><input name="studio_address" value="${s.studio_address}" /></label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Invitations and reminders</legend>
        <div class="form-grid">
          <label class="field"><span>Invitation link expires after (days)</span><input type="number" name="invite_expiry_days" min="0" max="365" value="${s.invite_expiry_days}" required /><small>0 = never. An invitation always works only once, and you can revoke or resend it.</small></label>
          <label class="check"><input type="checkbox" name="agreement_reminder" value="on" ${s.agreement_reminder === 'on' ? html`checked` : ''} /><span>Send one gentle reminder<small>Once, three days after an agreement is sent and still unsigned. Never repeated.</small></span></label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Your profile</legend>
        <div class="form-grid">
          <label class="field"><span>Display name</span><input name="display_name" value="${ctx.session.user.name}" required /></label>
          <label class="field"><span>Sign-in email</span><input value="${ctx.session.user.email}" disabled /><small>Changing the admin sign-in address is a deployment step (see the runbook).</small></label>
        </div>
      </fieldset>
      <div class="form-actions"><button class="btn btn-ink">Save settings</button></div>
    </form>

    <form method="post" action="/admin/settings/notifications" class="card form" id="notifications">
      ${csrfField(ctx)}
      <p class="eyebrow">Notifications</p>
      <h2>What reaches you</h2>
      <p class="muted">Everything always appears under the bell at the top of the portal. Choose which ones also send you an email. Brides always get an email with a link to their portal for new messages and anything they need to sign.</p>
      ${ADMIN_EMAIL_PREFS.map(
        (p) =>
          html`<label class="check"><input type="checkbox" name="${prefKey(p.kind)}" value="on" ${(s[prefKey(p.kind)] ?? (p.kind === 'inquiry_new' ? 'off' : 'on')) !== 'off' ? html`checked` : ''} /><span>Email me when ${p.label.charAt(0).toLowerCase()}${p.label.slice(1)}</span></label>`,
      )}
      <div class="form-actions"><button class="btn btn-ink">Save notification settings</button></div>
    </form>

    ${await archivedCard(ctx)}

    <section class="card" id="calendar">
      <p class="eyebrow">Calendar</p>
      <h2>Weddings on your iPhone calendar</h2>
      <p class="muted">Every booked wedding appears in your phone’s Calendar app with the venue, getting-ready location and ready-by time, plus a reminder the evening before. Changes you make here show up on your phone automatically (your iPhone checks about once an hour).</p>
      <p><a class="btn btn-ink" href="${calUrl.replace(/^https:/, 'webcal:')}">Add to iPhone Calendar</a></p>
      <p class="muted">On iPhone: tap the button, then <strong>Subscribe</strong> and <strong>Add</strong>. For Google Calendar on a computer: Other calendars → <strong>From URL</strong>, and paste this link:</p>
      <label class="field"><span>Your private calendar link</span><input type="text" readonly value="${calUrl}" /></label>
      <p class="muted">Only first names and last initials are included — never emails, phone numbers, prices or notes. Keep this link to yourself; if it is ever shared by mistake, make a new one and the old link stops working.</p>
      <form method="post" action="/admin/settings/calendar/reset">
        ${csrfField(ctx)}
        <button class="btn btn-line btn-sm" data-confirm="Make a new calendar link? Your phone will stop updating until you add the new link.">Make a new link</button>
      </form>
    </section>

    <section class="card" id="guides">
      <p class="eyebrow">Pricing guides</p>
      <h2>Upload your pricing PDFs</h2>
      <p class="muted">Choose the PDF from your phone or computer. Brides receive it automatically with your reply. No link needed.</p>
      ${(['local', 'destination'] as const).map((kind) => {
        const g = guides.find((x) => x.kind === kind);
        return html`<div class="guide">
          <p class="doc-title">${kind === 'local' ? 'Local pricing guide' : 'Destination pricing guide'}</p>
          ${
            g
              ? html`<p class="muted">${g.filename} · ${fileSize(g.size_bytes)} · uploaded ${shortStamp(g.updated_at)}</p>
                  <div class="btn-row"><a class="btn btn-line btn-xs" href="/guide/${g.token}" target="_blank" rel="noopener">View</a>
                  <form method="post" action="/admin/settings/guides/${kind}/remove">${csrfField(ctx)}<button class="btn btn-line btn-xs" data-confirm="Remove this pricing guide?">Remove</button></form></div>`
              : html`<p class="muted">Not uploaded yet.</p>`
          }
          <form class="uploader" data-upload="/admin/settings/guides/${kind}" data-max="${GUIDE_MAX}">
            <label class="field grow"><span>${g ? 'Replace PDF' : 'Choose PDF'}</span><input type="file" accept="application/pdf" required /></label>
            <button class="btn btn-ink btn-sm">Upload</button>
            <p class="upload-status" role="status"></p>
          </form>
        </div>`;
      })}
    </section>

    <form method="post" action="/admin/settings/inquiries" class="card form" id="inquiries">
      ${csrfField(ctx)}
      <fieldset>
        <legend>Inquiry automation</legend>
        <p class="muted">When a bridal inquiry arrives from your website, the portal can reply for you: your welcome email with the local or destination pricing guide attached and your consultation booking link, then gentle follow-ups if she goes quiet. If the form doesn’t make clear whether the wedding is local or a destination, the bride is asked with two one-tap buttons. Accepting and declining always stay your decision.</p>
        <div class="form-grid">
          <label class="check"><input type="checkbox" name="inquiry_auto_reply" value="on" ${s.inquiry_auto_reply === 'on' ? html`checked` : ''} /><span>Reply to new inquiries automatically<small>Only sends once both pricing links below are filled in.</small></span></label>
          <label class="field"><span>Follow-ups (days after pricing)</span><input name="followup_days" value="${s.followup_days}" placeholder="3,7" /><small>Up to three, e.g. “3,7”. Leave empty for no follow-ups. They stop as soon as you accept, decline or pause.</small></label>
          <label class="field"><span>Local pricing guide (link)</span><input type="text" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" name="pricing_local_url" value="${s.pricing_local_url}" placeholder="https://" /><small>Filled in automatically when you upload the PDF above. Or paste a link instead.</small></label>
          <label class="field"><span>Destination pricing guide (link)</span><input type="text" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" name="pricing_destination_url" value="${s.pricing_destination_url}" placeholder="https://" /></label>
          <label class="field grow"><span>Consultation booking link</span><input type="text" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" name="zoom_url" value="${s.zoom_url}" placeholder="https://" /><small>Goes under “Schedule Your Bridal Consultation” in your welcome email — e.g. your Google Calendar booking page. Without it, brides are asked to reply to book.</small></label>
        </div>
      </fieldset>
      <div class="form-actions"><button class="btn btn-ink">Save inquiry automation</button></div>
    </form>

    <section class="card">
      <p class="eyebrow">Studio documents</p>
      <h2>Shared with every invited bride</h2>
      <p class="muted">For documents that are the same for everyone, such as your bridal services &amp; pricing guide. Only documents marked visible are shown.</p>
      ${
        studioDocs.length
          ? html`<ul class="rows">
            ${studioDocs.map(
              (d) =>
                html`<li class="row">
                  <a href="/admin/files/${d.id}" target="_blank" rel="noopener">${icon('pdf')} ${d.title}</a>
                  <span class="row-end">
                    ${d.client_visible ? chip('Visible to brides', 'ok') : chip('Hidden', 'muted')}
                    <form method="post" action="/admin/files/${d.id}/visibility">${csrfField(ctx)}<input type="hidden" name="back" value="/admin/settings" /><button class="btn btn-line btn-xs">${d.client_visible ? 'Hide' : 'Show'}</button></form>
                    <form method="post" action="/admin/files/${d.id}/delete">${csrfField(ctx)}<input type="hidden" name="back" value="/admin/settings" /><button class="btn btn-line btn-xs" data-confirm="Remove this document?">Remove</button></form>
                  </span>
                </li>`,
            )}
          </ul>`
          : html`<p class="muted">No studio documents yet.</p>`
      }
      ${
        cfg.fileBackend === 'none'
          ? html`<p class="notice">File storage is not switched on yet, so uploads are unavailable.</p>`
          : html`<form class="uploader" data-upload="/admin/studio/files" data-max="${ctx.files.maxBytes}">
            <label class="field grow"><span>Add a PDF</span><input type="file" accept="application/pdf" required /></label>
            <label class="check"><input type="checkbox" name="visible" value="1" checked /><span>Visible to brides</span></label>
            <button class="btn btn-line">Upload</button>
            <p class="upload-status" role="status"></p>
          </form>`
      }
    </section>

    <section class="card">
      <p class="eyebrow">System status</p>
      <h2>What is switched on</h2>
      ${details([
        [
          'Environment',
          cfg.env === 'production'
            ? 'Production'
            : cfg.env === 'preview'
              ? 'Preview (sample data)'
              : 'Development',
        ],
        ['Email', cfg.emailMode === 'live' ? 'Live — messages are sent' : 'Recorded only — nothing is sent'],
        ['Agreement signing', signingLabel],
        [
          'Card payments (Stripe)',
          cfg.stripeMode === 'disabled' ? 'Not connected' : `Connected · ${cfg.stripeMode} mode`,
        ],
        ['File storage', storageLabel],
        ['Version', cfg.commit],
      ])}
    </section>

    <section class="card">
      <p class="eyebrow">Security &amp; records</p>
      <h2>Sessions and export</h2>
      <div class="btn-row">
        <form method="post" action="/admin/settings/sessions">${csrfField(ctx)}<button class="btn btn-line btn-sm">Sign out my other devices (${sessions?.n ?? 0})</button></form>
        <a class="btn btn-line btn-sm" href="/admin/export">Download all records (JSON)</a>
        ${cfg.previewTools ? html`<form method="post" action="/preview/reset">${csrfField(ctx)}<button class="btn btn-line btn-sm" data-confirm="Restore the original sample data? Changes made in this preview will be lost.">Reset sample data</button></form>` : ''}
      </div>
    </section>

    <section class="card">
      <p class="eyebrow">Email log</p>
      <h2>Recent messages</h2>
      ${
        outbox.length
          ? html`<ul class="rows">
            ${outbox.map(
              (m) =>
                html`<li class="row row-top">
                  <details class="grow">
                    <summary>${m.subject}<span class="sub">To ${m.to_email} · ${shortStamp(m.created_at)}</span></summary>
                    <pre class="mail">${m.body_text}</pre>
                  </details>
                  ${chip(m.status === 'captured' ? 'Recorded · not sent' : m.status, m.status === 'sent' ? 'ok' : m.status === 'failed' ? 'warn' : 'muted')}
                </li>`,
            )}
          </ul>`
          : html`<p class="muted">No messages yet.</p>`
      }
    </section>
    ${signOutButton(ctx)}`;
  return page(shell(ctx, { title: 'Settings', active: 'settings', body }));
}

async function saveInquirySettings(ctx: AuthedCtx) {
  // Each link is cleaned up rather than rejected (pasted links often carry spaces, quotes
  // or no "https://"). A link that still isn't a web address is reported by name, and
  // everything else on the form is saved, so nothing she typed is ever thrown away.
  const LINKS: [string, string][] = [
    ['pricing_local_url', 'local pricing guide'],
    ['pricing_destination_url', 'destination pricing guide'],
    ['zoom_url', 'Consultation booking link'],
  ];
  const bad: string[] = [];
  for (const [k, label] of LINKS) {
    const raw = field(ctx.form, k, 2000);
    const link = normalizeLink(raw);
    if (raw && !link) bad.push(label);
    else await setSetting(ctx.db, k, link);
  }
  const rawDays = field(ctx.form, 'followup_days', 40);
  const days = parseFollowupDays(rawDays);
  if (!rawDays || days.length > 0) await setSetting(ctx.db, 'followup_days', days.join(','));
  else bad.push('follow-up days');
  await setSetting(
    ctx.db,
    'inquiry_auto_reply',
    field(ctx.form, 'inquiry_auto_reply') === 'on' ? 'on' : 'off',
  );
  await audit(ctx, 'settings.inquiries');
  ctx.defer(catchUpReplies(ctx, ctx.env.PUBLIC_ORIGIN || ctx.url.origin).then(() => undefined));
  if (bad.length)
    return redirect(`/admin/settings?m=bad-link&what=${encodeURIComponent(bad.join(', '))}#inquiries`);
  return redirect('/admin/settings?m=saved#inquiries');
}

async function signOutOthers(ctx: AuthedCtx) {
  await ctx.db.run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', ctx.session.user.id, ctx.session.id);
  await audit(ctx, 'sessions.revoke-others');
  return redirect('/admin/settings?m=signed-out-all');
}

// ── Export (records only; private notes included because only Leti can reach this) ──
async function exportData(ctx: AuthedCtx) {
  const id = ctx.params.id;
  if (id && !(await getWedding(ctx.db, id))) return notFound();
  const where = id ? 'WHERE wedding_id = ?' : '';
  const args = id ? [id] : [];
  const [weddings, files, agreements, signatures, charges, receipts, invitations, auditLog] =
    await Promise.all([
      id ? ctx.db.all('SELECT * FROM weddings WHERE id = ?', id) : ctx.db.all('SELECT * FROM weddings'),
      ctx.db.all(
        `SELECT id, wedding_id, kind, title, content_type, size_bytes, url, client_visible, created_at, deleted_at FROM files ${where}`,
        ...args,
      ),
      ctx.db.all(
        `SELECT id, wedding_id, version, title, sha256, size_bytes, status, created_at, sent_at FROM agreements ${where}`,
        ...args,
      ),
      ctx.db.all(`SELECT * FROM signatures ${where}`, ...args),
      ctx.db.all(`SELECT * FROM charges ${where}`, ...args),
      ctx.db.all(`SELECT * FROM receipts ${where}`, ...args),
      ctx.db.all(
        `SELECT id, wedding_id, email, expires_at, accepted_at, revoked_at, created_at FROM invitations ${where}`,
        ...args,
      ),
      ctx.db.all(`SELECT * FROM audit_log ${where} ORDER BY at`, ...args),
    ]);
  await audit(ctx, 'export', { weddingId: id ?? null });
  const res = json({
    exported_at: now(),
    scope: id ? 'wedding' : 'all',
    weddings,
    files,
    agreements,
    signatures,
    charges,
    receipts,
    invitations,
    audit_log: auditLog,
  });
  res.headers.set(
    'content-disposition',
    `attachment; filename="bridal-atelier-${id ? 'wedding' : 'all'}-${todayIso()}.json"`,
  );
  return res;
}

export function registerAdmin(
  r: Router,
  tabs: Record<Exclude<ProfileTab, 'wedding'>, (ctx: AuthedCtx, w: Wedding) => Promise<Response>>,
) {
  r.admin('GET', '/admin', dashboard);
  r.admin('GET', '/admin/more', more);
  r.admin('GET', '/admin/payments', payments);
  r.admin('GET', '/admin/analytics', analytics);
  r.admin('GET', '/admin/settings', settings);
  r.admin('POST', '/admin/settings', settings);
  r.admin('POST', '/admin/settings/sessions', signOutOthers);
  r.admin('POST', '/admin/settings/inquiries', saveInquirySettings);
  r.admin('POST', '/admin/settings/notifications', async (ctx) => {
    for (const p of ADMIN_EMAIL_PREFS)
      await setSetting(ctx.db, prefKey(p.kind), field(ctx.form, prefKey(p.kind)) === 'on' ? 'on' : 'off');
    await audit(ctx, 'settings.notifications');
    return redirect('/admin/settings?m=saved#notifications');
  });
  r.admin('GET', '/admin/export', exportData);
  r.admin('GET', '/admin/brides/:category', brideList);
  r.admin('GET', '/admin/brides/:category/new', newWedding);
  r.admin('POST', '/admin/brides/:category/new', newWedding);
  r.admin('GET', '/admin/weddings/:id', (ctx) => redirect(`/admin/weddings/${ctx.params.id}/wedding`));
  r.admin('GET', '/admin/weddings/:id/edit', editWedding);
  r.admin('POST', '/admin/weddings/:id/edit', editWedding);
  r.admin('GET', '/admin/weddings/:id/invite', inviteReview);
  r.admin('POST', '/admin/weddings/:id/invite', inviteSend);
  r.admin('POST', '/admin/weddings/:id/invite/revoke', inviteRevoke);
  r.admin('POST', '/admin/weddings/:id/access', accessToggle);
  r.admin('POST', '/admin/weddings/:id/preview', previewSave);
  r.admin('POST', '/admin/weddings/:id/send-link', async (ctx) => {
    const w = await getWedding(ctx.db, ctx.params.id ?? '');
    if (!w) return notFound();
    const ok = await sendPortalLink(ctx, w);
    return redirect(`/admin/weddings/${w.id}/wedding?m=${ok ? 'link-sent' : 'bride-email-taken'}`);
  });
  r.admin('GET', '/admin/weddings/:id/export', exportData);
  r.admin('GET', '/admin/weddings/:id/:tab', async (ctx) => {
    const tab = ctx.params.tab as ProfileTab;
    if (!PROFILE_TABS.includes(tab)) return notFound();
    const w = await getWedding(ctx.db, ctx.params.id ?? '');
    if (!w) return notFound();
    return tab === 'wedding' ? weddingTab(ctx, w) : tabs[tab](ctx, w);
  });
}

// View pieces shared by Leti's workspace and the bride's portal.
import { balanceDueDate } from './contract';
import { fileSize, longDate, money, shortStamp } from './format';
import { html, type Part, type SafeHtml } from './html';
import { chip, icon } from './layout';
import {
  balanceLeft,
  CHARGE_STATE_LABEL,
  type ChargeView,
  type FileRow,
  type JourneyStep,
  type Ledger,
  type Wedding,
} from './model';

export const whenWhere = (w: Wedding) =>
  [longDate(w.wedding_date), w.venue || w.location].filter(Boolean).join(' · ');

export const partyLabel = (n: number) => (n <= 1 ? 'Bride only' : `Bride + ${n - 1}`);

/** The dark hero block used on the dashboard, a bride's profile and her own portal. */
export function hero(opts: {
  eyebrow: string;
  title: Part;
  sub?: Part;
  image: string;
  action?: SafeHtml;
  compact?: boolean;
}) {
  return html`<section class="hero ${opts.compact ? 'hero-compact' : ''}">
    <div class="hero-text">
      <p class="eyebrow eyebrow-light">${opts.eyebrow}</p>
      <h1>${opts.title}</h1>
      ${opts.sub ? html`<p class="hero-sub">${opts.sub}</p>` : ''} ${opts.action ?? ''}
    </div>
    <div class="hero-img"><img src="${opts.image}" alt="" /></div>
  </section>`;
}

/** The journey as dots (the bride's view). */
export function journeyTrack(steps: JourneyStep[]) {
  return html`<section class="card journey" aria-label="Your bridal journey">
    <p class="eyebrow center">Your bridal journey</p>
    <ol class="track">
      ${steps.map(
        (s) =>
          html`<li class="${s.state === 'pending' ? '' : s.state}">
            <span class="dot" aria-hidden="true"></span><span class="track-label">${s.label}</span>
            ${s.state === 'now' ? html`<span class="track-note">${s.status}${s.note ? html`<br />${s.note}` : ''}</span>` : ''}
            <span class="sr">${s.state === 'done' ? '(complete)' : s.state === 'now' ? '(current step)' : '(coming up)'}</span>
          </li>`,
      )}
    </ol>
  </section>`;
}

/** The same journey as a status list (Leti's view). */
export function journeyList(steps: JourneyStep[]) {
  return html`<ul class="rows">
    ${steps.map(
      (s) =>
        html`<li class="row"><span>${s.label}${s.note ? html`<span class="muted"> · ${s.note}</span>` : ''}</span>${
          s.state === 'done'
            ? chip(s.status, 'ok')
            : s.state === 'now'
              ? chip(s.status, 'solid')
              : chip(s.status, 'muted')
        }</li>`,
    )}
  </ul>`;
}

/** One inspiration item. `base` is where this viewer is allowed to fetch file bytes from. */
export function fileTile(f: FileRow, base: string, controls?: SafeHtml) {
  const href = f.kind === 'link' ? (f.url ?? '#') : `${base}/${f.id}`;
  let media: SafeHtml;
  if (f.kind === 'photo')
    media = html`<a class="tile-media" href="${href}" target="_blank" rel="noopener"><img src="${href}" alt="${f.title}" loading="lazy" /></a>`;
  else if (f.kind === 'video')
    media = html`<div class="tile-media"><video controls preload="metadata" playsinline src="${href}"></video></div>`;
  else
    media = html`<a class="tile-media tile-doc" href="${href}" target="_blank" rel="noopener noreferrer"
      >${icon(f.kind === 'link' ? 'link' : 'pdf')}<span>${f.kind === 'link' ? 'Open link' : 'Open document'}</span></a
    >`;
  const meta =
    f.kind === 'link'
      ? new URL(f.url ?? 'https://invalid').hostname
      : `${f.kind === 'document' ? 'PDF' : f.kind} · ${fileSize(f.size_bytes)}`;
  return html`<figure class="tile">
    ${media}
    <figcaption>
      <span class="tile-title">${f.title}</span>
      <span class="tile-meta">${meta}</span>
      ${controls ?? ''}
    </figcaption>
  </figure>`;
}

const chargeTone = (s: ChargeView['state']) =>
  s === 'verified' || s === 'unverified'
    ? 'ok'
    : s === 'overdue'
      ? 'warn'
      : s === 'partial'
        ? 'solid'
        : 'muted';

export function ledgerSummary(l: Ledger, quoteCents: number | null, weddingDate: string | null = null) {
  const due = balanceDueDate(weddingDate);
  const left = balanceLeft(l, quoteCents);
  const tiles: [string, string, string][] = [
    ['Reviewed quote', money(quoteCents), quoteCents === null ? 'Not yet set' : 'Set by Leti'],
    ['Balance due', due ? longDate(due) : '—', left > 0 ? '5 days before the wedding' : 'Paid in full'],
    ['Paid', money(l.verified + l.unverified), 'Card and recorded payments'],
    ['Remaining balance', money(left), l.due > 0 ? 'Still to pay' : 'Quote minus payments'],
  ];
  return html`<div class="kpis">
    ${tiles.map(([label, value, note]) => html`<div class="kpi"><p class="kpi-label">${label}</p><p class="kpi-value">${value}</p><p class="kpi-note">${note}</p></div>`)}
  </div>`;
}

export function chargeTable(l: Ledger, actions?: (c: ChargeView) => Part) {
  if (l.charges.length === 0) return html`<p class="muted">Nothing has been scheduled yet.</p>`;
  return html`<table class="table">
    <thead>
      <tr><th>Item</th><th>Due</th><th class="num">Amount</th><th>Status</th>${actions ? html`<th><span class="sr">Actions</span></th>` : ''}</tr>
    </thead>
    <tbody>
      ${l.charges.map(
        (c) =>
          html`<tr>
            <td data-label="Item">${c.label}</td>
            <td data-label="Due">${c.due_date ? longDate(c.due_date) : '—'}</td>
            <td data-label="Amount" class="num">${money(c.amount_cents)}</td>
            <td data-label="Status">${chip(CHARGE_STATE_LABEL[c.state], chargeTone(c.state))}</td>
            ${actions ? html`<td class="actions">${actions(c)}</td>` : ''}
          </tr>`,
      )}
    </tbody>
  </table>`;
}

export function receiptTable(l: Ledger, actions?: (r: Ledger['receipts'][number]) => Part) {
  const rows = l.receipts.filter((r) => !r.voided_at);
  if (rows.length === 0) return html`<p class="muted">No payments have been recorded yet.</p>`;
  return html`<table class="table">
    <thead>
      <tr><th>Received</th><th>How</th><th class="num">Amount</th>${actions ? html`<th><span class="sr">Actions</span></th>` : ''}</tr>
    </thead>
    <tbody>
      ${rows.map(
        (r) =>
          html`<tr>
            <td data-label="Received">${longDate(r.received_on)}</td>
            <td data-label="How">${r.source === 'stripe' ? 'Card (Stripe)' : r.method || 'Recorded by Leti'}${r.note ? html`<span class="sub">${r.note}</span>` : ''}</td>
            <td data-label="Amount" class="num">${money(r.amount_cents)}</td>
            ${actions ? html`<td class="actions">${actions(r)}</td>` : ''}
          </tr>`,
      )}
    </tbody>
  </table>`;
}

export const stamp = shortStamp;

// ── Sort & filter controls beside a search bar ──────────────────────────────
export interface FilterControl {
  name: string;
  label: string;
  current: string;
  options: [string, string][];
  /** Show as one-tap chips instead of a picker. */
  chips?: boolean;
}

/** The search bar: one rounded field with a magnifier, the way phone apps do it. */
export function searchBar(label: string, q: string, placeholder: string) {
  return html`<label class="searchbar">
    <span class="vh">${label}</span>
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
    <input type="search" name="q" value="${q}" placeholder="${placeholder}" autocomplete="off" enterkeyhint="search" />
  </label>`;
}

/** Filters under a search bar. `chips` controls are one-tap choices in a row that
 *  scrolls sideways; the rest are compact pills that open the phone's own picker.
 *  All of them refresh the results as soon as they change (and submit as a plain form
 *  without JavaScript). */
export function filterControls(controls: FilterControl[], extra: Part = '') {
  const chips = controls.filter((c) => c.chips);
  const pills = controls.filter((c) => !c.chips);
  return html`<div class="filters">
    ${chips.map(
      (c) => html`<div class="chip-row" role="radiogroup" aria-label="${c.label}">
        ${c.options.map(
          ([v, l]) =>
            html`<label class="fchip"><input type="radio" name="${c.name}" value="${v}" data-filter ${v === c.current ? html`checked` : ''} /><span>${l}</span></label>`,
        )}
      </div>`,
    )}
    <div class="pill-row">
      ${pills.map(
        (c) => html`<label class="pill-select ${c.current !== (c.options[0]?.[0] ?? '') ? 'is-set' : ''}">
          <span>${c.label}</span>
          <select name="${c.name}" data-filter aria-label="${c.label}">
            ${c.options.map(([v, l]) => html`<option value="${v}" ${v === c.current ? html`selected` : ''}>${l}</option>`)}
          </select>
        </label>`,
      )}
      ${extra}
    </div>
  </div>`;
}

/** Picks a known option from the query string, or the first one. */
export const pickOption = (url: URL, name: string, options: [string, string][]) => {
  const v = url.searchParams.get(name) ?? '';
  return options.some(([o]) => o === v) ? v : (options[0]?.[0] ?? '');
};

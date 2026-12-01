// Shared record types and the queries more than one screen needs.
import { type Db, newId, now, stmt } from './db';
import { todayIso } from './format';
import type { Ctx } from './http';

export type Category = 'local' | 'destination';
export const isCategory = (s: string): s is Category => s === 'local' || s === 'destination';

export const STAGES = ['inquiry', 'proposal', 'agreement', 'preview', 'wedding', 'complete'] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  inquiry: 'Inquiry',
  proposal: 'Proposal',
  agreement: 'Agreement',
  preview: 'Preview',
  wedding: 'Wedding',
  complete: 'Complete',
};

// Reference list only. The quote on each wedding is whatever Leti reviewed and entered —
// nothing here sets a price, approves a booking or rejects anyone.
export const COLLECTIONS = ['Signature Bridal', 'Luxe Bride', 'À la carte', 'Custom quote'] as const;

export interface Wedding {
  id: string;
  category: Category;
  bride_name: string;
  bride_email: string;
  phone: string;
  wedding_date: string | null;
  timezone: string;
  ready_by: string;
  venue: string;
  location: string;
  getting_ready: string;
  party_size: number;
  collection: string;
  quote_cents: number | null;
  stage: Stage;
  status: 'active' | 'cancelled' | 'archived';
  date_reserved: number;
  preview_date: string | null;
  preview_time: string;
  ceremony_time: string;
  photos_ready_time: string;
  venue_access_time: string;
  timeline_notes: string;
  timeline: string | null;
  travel_notes: string;
  client_notes: string;
  private_notes: string;
  client_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface FileRow {
  id: string;
  wedding_id: string | null;
  kind: 'photo' | 'video' | 'document' | 'link';
  title: string;
  storage_key: string | null;
  content_type: string | null;
  size_bytes: number;
  url: string | null;
  client_visible: number;
  uploaded_by: string;
  created_at: string;
}

export interface Agreement {
  id: string;
  wedding_id: string;
  version: number;
  title: string;
  storage_key: string;
  sha256: string;
  size_bytes: number;
  status: 'draft' | 'sent' | 'signed' | 'superseded' | 'void';
  created_at: string;
  created_by: string;
  sent_at: string | null;
  reminder_sent_at: string | null;
  /** 'agreement' or 'amendment' (0005). */
  kind: string;
  amends_id: string | null;
  opened_at: string | null;
  deposit_cents: number | null;
  total_cents: number | null;
  balance_due: string | null;
}

export interface Signature {
  id: string;
  agreement_id: string;
  signer_name: string;
  signer_email: string;
  document_sha256: string;
  consent_text: string;
  mode: 'demo' | 'live';
  ip: string;
  user_agent: string;
  signed_at: string;
}

export interface Charge {
  id: string;
  wedding_id: string;
  kind: 'retainer' | 'balance' | 'adjustment' | 'other';
  label: string;
  amount_cents: number;
  due_date: string | null;
  status: 'open' | 'void';
  created_at: string;
  reminded_at?: string | null;
}

export interface Receipt {
  id: string;
  wedding_id: string;
  charge_id: string | null;
  amount_cents: number;
  source: 'manual' | 'stripe';
  verified: number;
  provider_ref: string | null;
  method: string;
  note: string;
  received_on: string;
  created_at: string;
  voided_at: string | null;
}

// ── Settings ──────────────────────────────────────────────────────────────────
export const SETTING_DEFAULTS: Record<string, string> = {
  contact_email: 'bridal@letisilvabeauty.com',
  contact_phone: '',
  studio_address: '76 Otis St, Westborough, MA',
  invite_expiry_days: '0', // 0 = invitations never expire
  agreement_reminder: 'on',
  // Inquiry automation. The auto-reply only sends once both pricing links are set.
  inquiry_auto_reply: 'on',
  pricing_local_url: '',
  pricing_destination_url: '',
  zoom_url: '',
  followup_days: '3,7',
};

export async function getSettings(db: Db): Promise<Record<string, string>> {
  const rows = await db.all<{ key: string; value: string }>('SELECT key, value FROM settings');
  return { ...SETTING_DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
}

export const getSetting = async (db: Db, key: string) => (await getSettings(db))[key] ?? '';

export async function setSetting(db: Db, key: string, value: string) {
  await db.run(
    'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    key,
    value,
    now(),
  );
}

// ── Audit trail ───────────────────────────────────────────────────────────────
export async function audit(
  ctx: Pick<Ctx, 'db' | 'session' | 'ip'>,
  action: string,
  opts: { weddingId?: string | null; targetId?: string | null; detail?: string } = {},
) {
  await ctx.db.run(
    'INSERT INTO audit_log (id, at, actor_id, actor_role, action, wedding_id, target_id, ip, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    newId(),
    now(),
    ctx.session?.user.id ?? null,
    ctx.session?.user.role ?? 'system',
    action,
    opts.weddingId ?? null,
    opts.targetId ?? null,
    ctx.ip,
    (opts.detail ?? '').slice(0, 500),
  );
}

// ── Weddings ──────────────────────────────────────────────────────────────────
// ── The journey ─────────────────────────────────────────────────────────────────
// Each step follows what has actually happened — nobody has to update it by hand:
//   Inquiry reviewed · Proposal (contract prepared) · Agreement (sent → opened → signed)
//   · Deposit (awaiting → paid) · Bridal preview (Leti schedules it) · Wedding day
export interface JourneyStep {
  key: 'inquiry' | 'proposal' | 'agreement' | 'deposit' | 'preview' | 'wedding';
  label: string;
  state: 'done' | 'now' | 'pending';
  /** Short status word for the chip (Done, Sent, In progress, Awaiting payment…). */
  status: string;
  /** Detail line, e.g. a date. */
  note: string;
}

export async function journeyFor(
  db: Db,
  w: Pick<Wedding, 'id' | 'stage' | 'wedding_date' | 'date_reserved' | 'preview_date' | 'preview_time'>,
): Promise<JourneyStep[]> {
  // One round trip for everything the journey needs.
  const a = await db.first<{
    any: number;
    sent_at: string | null;
    opened_at: string | null;
    signed_at: string | null;
    on_file: number;
    deposit: number;
    paid: number;
  }>(
    `SELECT EXISTS (SELECT 1 FROM agreements WHERE wedding_id = ?1 AND kind = 'agreement' AND status <> 'void') AS any,
            (SELECT MAX(sent_at) FROM agreements WHERE wedding_id = ?1 AND kind = 'agreement' AND status IN ('sent', 'signed')) AS sent_at,
            (SELECT MAX(opened_at) FROM agreements WHERE wedding_id = ?1 AND kind = 'agreement' AND status IN ('sent', 'signed')) AS opened_at,
            (SELECT MIN(s.signed_at) FROM signatures s JOIN agreements g ON g.id = s.agreement_id
              WHERE g.wedding_id = ?1 AND g.kind = 'agreement' AND g.status = 'signed') AS signed_at,
            EXISTS (SELECT 1 FROM agreements WHERE wedding_id = ?1 AND kind = 'agreement' AND status = 'signed') AS on_file,
            (SELECT COALESCE(SUM(amount_cents), 0) FROM charges WHERE wedding_id = ?1 AND kind = 'retainer' AND status = 'open' AND amount_cents > 0) AS deposit,
            (SELECT COALESCE(SUM(amount_cents), 0) FROM receipts WHERE wedding_id = ?1 AND voided_at IS NULL) AS paid`,
    w.id,
  );
  const today = todayIso();
  const manual = STAGES.indexOf(w.stage); // Leti can still move it on by hand
  // Payments fill the earliest-due line first, and the deposit is due first.
  const depositPaid =
    Boolean(w.date_reserved) || (Boolean(a?.deposit) && (a?.paid ?? 0) >= (a?.deposit ?? 0));
  const signed = Boolean(a?.signed_at) || Boolean(a?.on_file) || manual >= STAGES.indexOf('preview');
  const steps: JourneyStep[] = [
    { key: 'inquiry', label: 'Inquiry reviewed', state: 'done', status: 'Done', note: '' },
    a?.any || signed
      ? { key: 'proposal', label: 'Proposal prepared', state: 'done', status: 'Done', note: '' }
      : { key: 'proposal', label: 'Proposal prepared', state: 'now', status: 'In progress', note: '' },
    signed
      ? {
          key: 'agreement',
          label: 'Agreement',
          state: 'done',
          status: 'Signed',
          note: a?.signed_at ? shortDay(a.signed_at) : '',
        }
      : a?.opened_at
        ? {
            key: 'agreement',
            label: 'Agreement',
            state: 'now',
            status: 'In progress',
            note: `Opened ${shortDay(a.opened_at)}`,
          }
        : a?.sent_at
          ? {
              key: 'agreement',
              label: 'Agreement',
              state: 'now',
              status: 'Sent',
              note: `Sent ${shortDay(a.sent_at)}`,
            }
          : { key: 'agreement', label: 'Agreement', state: 'pending', status: 'Pending', note: '' },
    depositPaid
      ? { key: 'deposit', label: 'Deposit', state: 'done', status: 'Paid', note: 'Date reserved' }
      : signed
        ? { key: 'deposit', label: 'Deposit', state: 'now', status: 'Awaiting payment', note: '' }
        : { key: 'deposit', label: 'Deposit', state: 'pending', status: 'Pending', note: '' },
    w.preview_date && w.preview_date < today
      ? {
          key: 'preview',
          label: 'Bridal preview',
          state: 'done',
          status: 'Done',
          note: shortDay(w.preview_date),
        }
      : w.preview_date
        ? {
            key: 'preview',
            label: 'Bridal preview',
            state: 'now',
            status: 'Scheduled',
            note: `${shortDay(w.preview_date)}${w.preview_time ? ` · ${w.preview_time}` : ''}`,
          }
        : manual >= STAGES.indexOf('wedding')
          ? { key: 'preview', label: 'Bridal preview', state: 'done', status: 'Done', note: '' }
          : {
              key: 'preview',
              label: 'Bridal preview',
              state: 'pending',
              status: depositPaid ? 'To schedule' : 'Pending',
              note: '',
            },
    w.wedding_date && w.wedding_date < today
      ? {
          key: 'wedding',
          label: 'Wedding day',
          state: 'done',
          status: 'Done',
          note: shortDay(w.wedding_date),
        }
      : w.wedding_date === today
        ? { key: 'wedding', label: 'Wedding day', state: 'now', status: 'Today', note: '' }
        : {
            key: 'wedding',
            label: 'Wedding day',
            state: 'pending',
            status: 'Pending',
            note: w.wedding_date ? shortDay(w.wedding_date) : '',
          },
  ];
  // Only one step is "now": the first one that isn't done (earlier ones show as done).
  const firstOpen = steps.findIndex((x) => x.state !== 'done');
  return steps.map((x, i) =>
    i < firstOpen || firstOpen < 0 || x.state !== 'now' || i === firstOpen ? x : { ...x, state: 'pending' },
  );
}

/** "Nov 30" (or "Nov 30, 2027" outside this year) from an ISO date or timestamp. */
function shortDay(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return '';
  const sameYear = d.getUTCFullYear() === new Date().getUTCFullYear();
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    timeZone: 'America/New_York',
  });
}

export const getWedding = (db: Db, id: string) =>
  db.first<Wedding>('SELECT * FROM weddings WHERE id = ?', id);

/**
 * The ONLY way a client's wedding is ever looked up: by the signed-in user's own id.
 * Client routes never accept a wedding id from the URL or a form.
 */
/**
 * Gives a wedding to a bride's account. One account holds one current wedding: a
 * returning bride's archived profile hands her account over (it stays on record), but an
 * account already on another active wedding is never moved. Returns false if refused.
 */
export async function linkBride(db: Db, weddingId: string, userId: string): Promise<boolean> {
  const busy = await db.first(
    `SELECT 1 AS x FROM weddings WHERE client_user_id = ? AND id <> ? AND status <> 'archived'`,
    userId,
    weddingId,
  );
  if (busy) return false;
  const [, linked] = await db.batch([
    stmt(
      `UPDATE weddings SET client_user_id = NULL WHERE client_user_id = ? AND id <> ? AND status = 'archived'`,
      userId,
      weddingId,
    ),
    stmt(
      `UPDATE weddings SET client_user_id = ?, updated_at = ? WHERE id = ? AND (client_user_id IS NULL OR client_user_id = ?) RETURNING id`,
      userId,
      now(),
      weddingId,
      userId,
    ),
  ]);
  return Boolean(linked?.length);
}

export async function weddingForClient(db: Db, userId: string): Promise<Wedding | null> {
  const own = await db.first<Wedding>(
    `SELECT * FROM weddings WHERE client_user_id = ? AND status <> 'archived'`,
    userId,
  );
  if (own) return own;
  // She signed in with a link sent to her own address, so she owns that address: a new,
  // unclaimed wedding Leti created for it becomes hers (e.g. a returning bride, or one
  // who tapped a sign-in link instead of her invitation). Never one claimed by someone else.
  const open = await db.first<{ id: string; bride_name: string }>(
    `SELECT w.id, w.bride_name FROM weddings w JOIN users u ON u.id = ?
      WHERE w.client_user_id IS NULL AND w.status <> 'archived'
        AND lower(w.bride_email) = lower(u.email) AND u.role = 'client' AND u.status = 'active'
      ORDER BY w.created_at DESC LIMIT 1`,
    userId,
  );
  if (!open || !(await linkBride(db, open.id, userId))) return null;
  await db.run('UPDATE users SET name = ? WHERE id = ?', open.bride_name, userId);
  return db.first<Wedding>('SELECT * FROM weddings WHERE id = ?', open.id);
}

/** Files a client may see: marked visible, not deleted, and hers (or a studio-wide document). */
export const filesForClient = (db: Db, weddingId: string) =>
  db.all<FileRow>(
    `SELECT * FROM files
      WHERE deleted_at IS NULL AND client_visible = 1 AND (wedding_id = ? OR wedding_id IS NULL)
      ORDER BY created_at DESC`,
    weddingId,
  );

export const coverFor = async (db: Db, weddingIds: string[]): Promise<Map<string, string>> => {
  const out = new Map<string, string>();
  if (weddingIds.length === 0) return out;
  const rows = await db.all<{ id: string; wedding_id: string }>(
    `SELECT id, wedding_id FROM files
      WHERE kind = 'photo' AND deleted_at IS NULL AND wedding_id IN (${weddingIds.map(() => '?').join(',')})
      ORDER BY created_at ASC`,
    ...weddingIds,
  );
  for (const r of rows) if (!out.has(r.wedding_id)) out.set(r.wedding_id, r.id);
  return out;
};

// ── Money ─────────────────────────────────────────────────────────────────────
export interface ChargeView extends Charge {
  paidVerified: number;
  paidUnverified: number;
  state: 'verified' | 'unverified' | 'partial' | 'overdue' | 'due' | 'scheduled' | 'adjustment';
}

export interface Ledger {
  charges: ChargeView[];
  receipts: Receipt[];
  /** Sum of open charges (adjustments included). */
  due: number;
  /** Confirmed by a trusted Stripe settlement. */
  verified: number;
  /** Entered by hand — recorded, but not independently confirmed. */
  unverified: number;
  outstanding: number;
}

/** Every payment counts toward what she owes, whenever it was paid and whether or not it
 *  was linked to a particular line. A payment linked to a line pays that line first; the
 *  rest (unlinked payments and any overpayment) pays the remaining lines in due-date order,
 *  earliest first. Confirmed (verified) money is applied before money entered by hand. */
export function buildLedger(charges: Charge[], receipts: Receipt[]): Ledger {
  const today = todayIso();
  const live = receipts.filter((r) => !r.voided_at);
  const open = charges.filter((c) => c.status === 'open');
  const payable = open
    .filter((c) => c.amount_cents > 0)
    .sort(
      (x, y) =>
        (x.due_date ?? '9999').localeCompare(y.due_date ?? '9999') ||
        x.created_at.localeCompare(y.created_at),
    );
  const paid = new Map<string, { v: number; u: number }>(payable.map((c) => [c.id, { v: 0, u: 0 }]));
  const room = (c: Charge) => {
    const p = paid.get(c.id) as { v: number; u: number };
    return c.amount_cents - p.v - p.u;
  };
  const apply = (c: Charge, amount: number, verified: boolean) => {
    const take = Math.max(0, Math.min(amount, room(c)));
    const p = paid.get(c.id) as { v: number; u: number };
    if (verified) p.v += take;
    else p.u += take;
    return amount - take;
  };
  let poolV = 0;
  let poolU = 0;
  for (const verified of [true, false]) {
    for (const r of live.filter((x) => (x.verified === 1) === verified)) {
      const linked = payable.find((c) => c.id === r.charge_id);
      const left = linked ? apply(linked, r.amount_cents, verified) : r.amount_cents;
      if (verified) poolV += left;
      else poolU += left;
    }
  }
  for (const c of payable) poolV = apply(c, poolV, true);
  for (const c of payable) poolU = apply(c, poolU, false);

  const views = open.map((c): ChargeView => {
    const p = paid.get(c.id) ?? { v: 0, u: 0 };
    const paidVerified = p.v;
    const paidUnverified = p.u;
    let state: ChargeView['state'];
    if (c.amount_cents <= 0) state = 'adjustment';
    else if (paidVerified >= c.amount_cents) state = 'verified';
    else if (paidVerified + paidUnverified >= c.amount_cents) state = 'unverified';
    else if (paidVerified + paidUnverified > 0)
      state = c.due_date && c.due_date < today ? 'overdue' : 'partial';
    else if (c.due_date && c.due_date < today) state = 'overdue';
    else if (c.due_date) state = 'due';
    else state = 'scheduled';
    return { ...c, paidVerified, paidUnverified, state };
  });
  const due = open.reduce((s, c) => s + c.amount_cents, 0);
  const verified = live.filter((r) => r.verified === 1).reduce((s, r) => s + r.amount_cents, 0);
  const unverified = live.filter((r) => r.verified !== 1).reduce((s, r) => s + r.amount_cents, 0);
  return {
    charges: views,
    receipts,
    due,
    verified,
    unverified,
    outstanding: Math.max(0, due - verified - unverified),
  };
}

/** What she still owes: the quote (or the schedule, if larger) — minus every
 *  payment recorded (card or by hand; all count the same). */
export function balanceLeft(l: Ledger, quoteCents: number | null): number {
  // The quote is the total she owes; scheduled lines only count when they add up to more
  // (e.g. extras). A line for "the rest" never makes a payment count twice.
  const owed = Math.max(quoteCents ?? 0, l.due);
  return Math.max(0, owed - l.verified - l.unverified);
}

export async function ledgerFor(db: Db, weddingId: string): Promise<Ledger> {
  const [charges, receipts] = await Promise.all([
    db.all<Charge>(
      'SELECT * FROM charges WHERE wedding_id = ? ORDER BY COALESCE(due_date, created_at), created_at',
      weddingId,
    ),
    db.all<Receipt>(
      'SELECT * FROM receipts WHERE wedding_id = ? ORDER BY received_on DESC, created_at DESC',
      weddingId,
    ),
  ]);
  return buildLedger(charges, receipts);
}

export const CHARGE_STATE_LABEL: Record<ChargeView['state'], string> = {
  verified: 'Paid',
  unverified: 'Paid',
  partial: 'Partly paid',
  overdue: 'Overdue',
  due: 'Due',
  scheduled: 'Scheduled',
  adjustment: 'Adjustment',
};

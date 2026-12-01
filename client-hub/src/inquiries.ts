// Inquiries: the front door of the bridal workflow.
//
//   website form ──► email to Leti (unchanged) ──► copy into the portal (/intake/inquiry)
//                                                   │
//              auto-reply (if switched on and set up)┘
//                ├─ local or destination known → pricing guide + Google Meet link → "pending"
//                └─ not clear yet → "Is your wedding local or a destination?" (two buttons)
//              follow-ups for pending inquiries (default: 3 and 7 days later, then stop)
//
// Leti decides everything else on the inquiry: accept & create a bride profile, keep it
// pending, decline with a reason (emailed to the bride), or mark it completed.
import { randomToken, sha256Hex } from './crypto';
import { type Db, newId, now, stmt } from './db';
import { type MailResult, sendMail } from './email';
import type { Config, Env } from './env';
import { firstName, isIsoDate, longDate } from './format';
import { type Category, getSettings, isCategory } from './model';

export const INQUIRY_STATUSES = ['new', 'pending', 'booked', 'declined', 'completed'] as const;
export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];
export const INQUIRY_STATUS_LABEL: Record<InquiryStatus, string> = {
  new: 'New',
  pending: 'Pending',
  booked: 'Booked',
  declined: 'Declined',
  completed: 'Completed',
};

export interface Inquiry {
  id: string;
  source: 'website' | 'manual';
  external_id: string | null;
  status: InquiryStatus;
  bride_name: string;
  email: string;
  phone: string;
  wedding_date: string;
  venue: string;
  city: string;
  region: string;
  scope: string;
  party_size: string;
  ready_by: string;
  getting_ready: string;
  travel: string;
  notes: string;
  details_json: string;
  category: Category | null;
  category_source: 'auto' | 'bride' | 'leti' | null;
  pricing_sent_at: string | null;
  followups_sent: number;
  next_followup_at: string | null;
  followups_paused: number;
  decline_reason: string;
  wedding_id: string | null;
  received_at: string;
  updated_at: string;
}

export interface InquiryEvent {
  id: string;
  at: string;
  actor: 'leti' | 'system' | 'bride';
  kind: string;
  text: string;
}

/** Reasons Leti can pick when declining. She can always edit the text before sending. */
export const DECLINE_REASONS = [
  'My calendar is already fully booked on your wedding date.',
  'Your wedding is outside the area I am able to travel to.',
  'I am not able to accommodate the size of your bridal party on that date.',
  'The services you are looking for are not ones I currently offer.',
];

// ── Classification: local or destination ──────────────────────────────────────
const LOCAL_STATES = /^(ma|mass\.?|massachusetts)$/i;
/** Close enough that only Leti can tell (distance from Westborough matters). */
const NEARBY_STATES = /^(ri|rhode island|ct|conn\.?|connecticut|nh|new hampshire)$/i;

/**
 * Only answers when the form makes it clear. Anything uncertain returns null, and the
 * bride is asked rather than guessed about. This sets which pricing guide she receives;
 * it never accepts or rejects anyone.
 */
export function classify(i: Pick<Inquiry, 'scope' | 'region' | 'travel' | 'city'>): Category | null {
  if (/destination/i.test(i.scope)) return 'destination';
  const region = i.region.trim();
  if (region) {
    if (LOCAL_STATES.test(region)) return 'local';
    if (NEARBY_STATES.test(region)) return null;
    return 'destination';
  }
  // No state given: someone coming to the studio, with no travel, is local.
  if (/^no$/i.test(i.travel.trim()) && !i.city.trim()) return 'local';
  return null;
}

// ── Settings ─────────────────────────────────────────────────────────────────
export interface AutomationSettings {
  autoReply: boolean;
  pricingUrl: Record<Category, string>;
  zoomUrl: string;
  followupDays: number[];
}

export function parseFollowupDays(s: string): number[] {
  const days = s
    .split(/[,\s]+/)
    .map((d) => Number(d))
    .filter((d) => Number.isInteger(d) && d > 0 && d <= 60);
  return [...new Set(days)].sort((a, b) => a - b).slice(0, 3);
}

export async function automationSettings(db: Db): Promise<AutomationSettings> {
  const s = await getSettings(db);
  return {
    autoReply: s.inquiry_auto_reply === 'on',
    pricingUrl: { local: s.pricing_local_url ?? '', destination: s.pricing_destination_url ?? '' },
    zoomUrl: s.zoom_url ?? '',
    followupDays: parseFollowupDays(s.followup_days ?? ''),
  };
}

/**
 * Turns whatever was pasted into a clean https link, or '' if it isn't a web address.
 * Forgiving on purpose: copied links often arrive with spaces, quotes, angle brackets,
 * a trailing full stop, no "https://", or as "http://".
 */
export function normalizeLink(input: string): string {
  let s = input.trim().replace(/^[\s"'<([]+|[\s"'>)\].,;]+$/g, '');
  if (!s) return '';
  if (/^http:\/\//i.test(s)) s = `https://${s.slice(7)}`;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s.replace(/^\/+/, '')}`;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' || !u.hostname.includes('.') || /\s/.test(s)) return '';
    return u.toString();
  } catch {
    return '';
  }
}

export const isHttpsUrl = (s: string) => {
  try {
    return new URL(s).protocol === 'https:';
  } catch {
    return false;
  }
};

// ── Records ──────────────────────────────────────────────────────────────────
export const getInquiry = (db: Db, id: string) =>
  db.first<Inquiry>('SELECT * FROM inquiries WHERE id = ?', id);

export async function logEvent(
  db: Db,
  inquiryId: string,
  actor: InquiryEvent['actor'],
  kind: string,
  text = '',
) {
  await db.run(
    'INSERT INTO inquiry_events (id, inquiry_id, at, actor, kind, text) VALUES (?, ?, ?, ?, ?, ?)',
    newId(),
    inquiryId,
    now(),
    actor,
    kind,
    text.slice(0, 4000),
  );
}

/** What the website form sends (already trimmed and capped by the website). */
export type IntakePayload = Record<string, string>;

const pick = (p: IntakePayload, k: string, max: number) =>
  typeof p[k] === 'string' ? p[k].trim().slice(0, max) : '';

export async function createInquiry(
  db: Db,
  p: IntakePayload,
  source: 'website' | 'manual',
  externalId: string | null,
): Promise<{ inquiry: Inquiry; duplicate: boolean }> {
  if (externalId) {
    const existing = await db.first<Inquiry>('SELECT * FROM inquiries WHERE external_id = ?', externalId);
    if (existing) return { inquiry: existing, duplicate: true };
  }
  const notes = [
    ['Style', pick(p, 'styleNotes', 2000)],
    ['Skin', pick(p, 'skinNotes', 2000)],
    ['Social media', pick(p, 'inspoLinks', 500)],
    ['Heard about Leti', pick(p, 'heardAbout', 80)],
    ['Notes', pick(p, 'notes', 2000)],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  const base = {
    scope: pick(p, 'bridalScope', 80),
    region: pick(p, 'region', 40),
    travel: pick(p, 'travel', 40),
    city: pick(p, 'city', 80),
  };
  const category = isCategory(p.category ?? '') ? (p.category as Category) : classify(base);
  const id = newId();
  const t = now();
  const date = pick(p, 'eventDate', 40);
  await db.run(
    `INSERT INTO inquiries (id, source, external_id, bride_name, email, phone, wedding_date, venue, city, region, scope,
       party_size, ready_by, getting_ready, travel, notes, details_json, category, category_source, received_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    source,
    externalId,
    pick(p, 'fullName', 120),
    pick(p, 'email', 160).toLowerCase(),
    pick(p, 'phone', 40),
    date,
    pick(p, 'venue', 160),
    base.city,
    base.region,
    base.scope,
    pick(p, 'partySize', 80),
    pick(p, 'readyBy', 60),
    pick(p, 'gettingReady', 160),
    base.travel,
    notes,
    JSON.stringify(p).slice(0, 20_000),
    category,
    category ? (isCategory(p.category ?? '') ? 'leti' : 'auto') : null,
    t,
    t,
  );
  await logEvent(
    db,
    id,
    source === 'website' ? 'bride' : 'leti',
    'received',
    source === 'website' ? 'Inquiry received from the website form.' : 'Inquiry added by Leti.',
  );
  if (category)
    await logEvent(db, id, 'system', 'category', `Classified as ${category} from the form answers.`);
  return { inquiry: (await getInquiry(db, id)) as Inquiry, duplicate: false };
}

// ── Emails ───────────────────────────────────────────────────────────────────
interface MailCtx {
  env: Env;
  cfg: Config;
  db: Db;
}

const sign = '\n\nWith love,\nLeti\nLeti Silva Beauty · bridal@letisilvabeauty.com';
const onDate = (i: Inquiry) => (isIsoDate(i.wedding_date) ? ` on ${longDate(i.wedding_date)}` : '');
const zoomLine = (s: AutomationSettings) =>
  s.zoomUrl
    ? `\n\nIf it feels like a fit, I would love to meet you on a quick Google Meet video call. You can pick a time or join here:\n${s.zoomUrl}`
    : '';

/** Leticia's own words (owner-supplied 27 Nov 2026). The guide is attached when it was
 *  uploaded in Settings; a pricing link set by hand is written into the message instead. */
export function pricingText(
  _i: Inquiry,
  category: Category,
  s: AutomationSettings,
  attached = false,
): string {
  const guide = attached
    ? "I've attached my Bridal Services & Pricing Guide for you to explore, which includes information about my bridal collections, services, and investment."
    : `You can explore my Bridal Services & Pricing Guide here, which includes information about my bridal collections, services, and investment:\n${s.pricingUrl[category]}`;
  const consult = s.zoomUrl
    ? `I'll be personally reviewing your inquiry and will be in touch to confirm availability. In the meantime, if my artistry and bridal offerings align with what you're envisioning and you're interested in moving forward, I would love to invite you to schedule a complimentary bridal consultation via video call.\n\nThis is an opportunity for us to get to know one another, discuss your wedding vision, answer any questions you may have, and go over the next steps to officially secure your wedding date.\n\nSchedule Your Bridal Consultation:\n${s.zoomUrl}`
    : `I'll be personally reviewing your inquiry and will be in touch to confirm availability. In the meantime, if my artistry and bridal offerings align with what you're envisioning and you're interested in moving forward, I would love to schedule a complimentary bridal consultation via video call, an opportunity for us to get to know one another, discuss your wedding vision, answer any questions you may have, and go over the next steps to officially secure your wedding date. Simply reply to this email.`;
  const name = firstName(_i.bride_name);
  return `Hi ${name || 'there'},\n\nCongratulations on your upcoming wedding, and thank you so much for considering Leti Silva Beauty to be part of such a special chapter in your life!\n\nMy approach to bridal makeup is centered around enhancing your natural beauty and creating a timeless, elevated look that allows you to feel confident, radiant, and most importantly, like yourself.\n\n${guide}\n\n${consult}\n\nI know how much thought and intention goes into choosing your wedding vendors, and I'm truly grateful to be considered. It would be an honor to be part of such a meaningful day.\n\nI look forward to connecting with you!\n\nWarmly,\nLeticia Silva\nLeti Silva Beauty`;
}

/** The uploaded pricing guide PDF for a category, if its link is the uploaded one. */
async function guideAttachment(db: MailCtx['db'], category: Category, url: string) {
  const g = await db.first<{ filename: string; token: string }>(
    'SELECT filename, token FROM guides WHERE kind = ?',
    category,
  );
  if (!g || !url.endsWith(`/guide/${g.token}`)) return null;
  const parts = await db.all<{ data: ArrayBuffer | number[] }>(
    'SELECT data FROM guide_chunks WHERE kind = ? ORDER BY idx',
    category,
  );
  const chunks = parts.map((p) => new Uint8Array(p.data as ArrayBuffer));
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  const name = g.filename.toLowerCase().endsWith('.pdf') ? g.filename : 'Bridal Services & Pricing Guide.pdf';
  return { filename: name, content: out };
}

export function followupText(i: Inquiry, s: AutomationSettings, last: boolean): string {
  const category = i.category ?? 'local';
  return last
    ? `Hello ${firstName(i.bride_name)},\n\nI wanted to follow up one last time about your wedding${onDate(i)}. If you'd still like to work together, just reply here and I'll take care of the rest. Your pricing guide is here whenever you need it:\n${s.pricingUrl[category]}${zoomLine(s)}\n\nIf you've chosen another direction, no reply is needed. I won't follow up again. Wishing you a beautiful wedding!${sign}`
    : `Hello ${firstName(i.bride_name)},\n\nJust checking in to see whether you had a chance to look over my pricing guide for your wedding${onDate(i)}:\n${s.pricingUrl[category]}${zoomLine(s)}\n\nI'd be glad to answer any questions. Simply reply to this email.${sign}`;
}

/** Leticia's own words (owner-supplied 28 Nov 2026). The reason she picks is added only
 *  when it says more than "not available": a fully booked date needs no explanation. */
export function declineText(i: Inquiry, reason: string): string {
  const when = isIsoDate(i.wedding_date) ? longDate(i.wedding_date) : 'your wedding day';
  const r = reason.trim();
  const extra = r && r !== DECLINE_REASONS[0] ? ` ${r}` : '';
  return `Hi ${firstName(i.bride_name)},\n\nThank you so much for considering Leti Silva Beauty to be a part of such a special and meaningful day in your life. It truly means so much to be considered for your wedding.\n\nUnfortunately, I'm unable to accommodate your bridal makeup booking for ${when}.${extra} While I wish I could be a part of every bride's special day, I'm so grateful that you thought of me.\n\nI wish you the most beautiful wedding day, a joyful planning experience, and a lifetime of love and happiness in this next chapter.\n\nWith love,\nLeticia Silva\nLeti Silva Beauty\nbridal@letisilvabeauty.com`;
}

async function mail(
  ctx: MailCtx,
  i: Inquiry,
  kind: 'inquiry_pricing' | 'inquiry_choice' | 'inquiry_followup' | 'inquiry_decline',
  subject: string,
  text: string,
  dedupeKey: string,
  attachments?: { filename: string; content: Uint8Array }[],
): Promise<MailResult> {
  return sendMail(ctx, { kind, to: i.email, subject, text, dedupeKey, attachments });
}

const delivered = (r: MailResult) => r === 'sent' || r === 'captured';

/** Sends the pricing guide for a category and moves the inquiry to "pending". */
export async function sendPricing(
  ctx: MailCtx,
  i: Inquiry,
  category: Category,
  actor: InquiryEvent['actor'],
) {
  const s = await automationSettings(ctx.db);
  if (!isHttpsUrl(s.pricingUrl[category])) return { ok: false as const, reason: 'no-pricing' as const };
  const pdf = await guideAttachment(ctx.db, category, s.pricingUrl[category]);
  const r = await mail(
    ctx,
    i,
    'inquiry_pricing',
    'Bridal Services & Pricing Guide — Leti Silva Beauty',
    pricingText(i, category, s, Boolean(pdf)),
    `inquiry-pricing:${i.id}:${category}:${Date.now()}`,
    pdf ? [pdf] : undefined,
  );
  if (!delivered(r)) {
    await logEvent(ctx.db, i.id, 'system', 'email', `Pricing email could not be sent (${r}).`);
    return { ok: false as const, reason: 'email-failed' as const };
  }
  const t = now();
  const first = s.followupDays[0];
  await ctx.db.run(
    `UPDATE inquiries SET pricing_sent_at = ?, category = ?, category_source = COALESCE(category_source, ?),
       status = CASE WHEN status = 'new' THEN 'pending' ELSE status END,
       followups_sent = 0, next_followup_at = ?, updated_at = ? WHERE id = ?`,
    t,
    category,
    actor === 'leti' ? 'leti' : 'auto',
    first ? new Date(Date.now() + first * 86400_000).toISOString() : null,
    t,
    i.id,
  );
  await logEvent(
    ctx.db,
    i.id,
    actor,
    'email',
    `${category === 'local' ? 'Local' : 'Destination'} pricing guide sent${pdf ? ' (PDF attached)' : ''}${s.zoomUrl ? ' with the consultation link' : ''}.`,
  );
  return { ok: true as const };
}

/** Asks the bride which pricing applies, with two one-tap answers. */
export async function sendChoice(ctx: MailCtx, i: Inquiry, origin: string) {
  const token = randomToken();
  await ctx.db.run(
    'UPDATE inquiries SET choice_token_hash = ?, updated_at = ? WHERE id = ?',
    await sha256Hex(token),
    now(),
    i.id,
  );
  const text = `Hello ${firstName(i.bride_name)},\n\nThank you so much for reaching out about your wedding${onDate(i)}! So I can send you the right pricing, is your wedding local to Massachusetts, or a destination wedding?\n\nLocal wedding:\n${origin}/choose/${token}/local\n\nDestination wedding:\n${origin}/choose/${token}/destination\n\nOr simply reply to this email and tell me a little more.${sign}`;
  const r = await mail(
    ctx,
    i,
    'inquiry_choice',
    'A quick question about your wedding — Leti Silva Beauty',
    text,
    `inquiry-choice:${i.id}`,
  );
  await logEvent(
    ctx.db,
    i.id,
    'system',
    'email',
    delivered(r)
      ? 'Asked the bride whether her wedding is local or a destination.'
      : `Question email could not be sent (${r}).`,
  );
  return delivered(r);
}

/** Runs right after a website inquiry arrives, if Leti has switched the auto-reply on. */
export async function autoRespond(ctx: MailCtx, i: Inquiry, origin: string): Promise<string> {
  const s = await automationSettings(ctx.db);
  if (!s.autoReply) return 'off';
  if (!isHttpsUrl(s.pricingUrl.local) || !isHttpsUrl(s.pricingUrl.destination)) {
    await logEvent(
      ctx.db,
      i.id,
      'system',
      'note',
      'Auto-reply is on, but the pricing guide links are not set in Settings, so nothing was sent.',
    );
    return 'not-set-up';
  }
  if (i.category) return (await sendPricing(ctx, i, i.category, 'system')).ok ? 'pricing' : 'failed';
  return (await sendChoice(ctx, i, origin)) ? 'asked' : 'failed';
}

/** Catch-up: inquiries that arrived while automatic replies weren't fully set up (a
 *  guide missing, say) get their first email as soon as everything is in place, so no
 *  one ever has to press "Send pricing" by hand. Only recent, untouched inquiries
 *  qualify: still "new", no email sent or question asked, under 14 days old. */
export async function catchUpReplies(ctx: MailCtx, origin: string): Promise<number> {
  const s = await automationSettings(ctx.db);
  if (!s.autoReply || !isHttpsUrl(s.pricingUrl.local) || !isHttpsUrl(s.pricingUrl.destination)) return 0;
  const waiting = await ctx.db.all<Inquiry>(
    `SELECT * FROM inquiries
      WHERE status = 'new' AND pricing_sent_at IS NULL AND choice_token_hash IS NULL
        AND received_at >= ? AND id NOT LIKE 'test-%'
      ORDER BY received_at LIMIT 25`,
    new Date(Date.now() - 14 * 86400_000).toISOString(),
  );
  let sent = 0;
  for (const i of waiting) {
    const r = await autoRespond(ctx, i, origin).catch(() => 'failed');
    if (r === 'pricing' || r === 'asked') sent++;
  }
  return sent;
}

/** Daily: gentle follow-ups for pending inquiries, never more than the configured number. */
export async function runFollowups(ctx: MailCtx): Promise<number> {
  const s = await automationSettings(ctx.db);
  if (!s.autoReply || s.followupDays.length === 0) return 0;
  const due = await ctx.db.all<Inquiry>(
    `SELECT * FROM inquiries
      WHERE status = 'pending' AND followups_paused = 0 AND pricing_sent_at IS NOT NULL
        AND next_followup_at IS NOT NULL AND next_followup_at <= ? AND category IS NOT NULL
      LIMIT 25`,
    now(),
  );
  let sent = 0;
  for (const i of due) {
    if (!isHttpsUrl(s.pricingUrl[i.category as Category])) continue;
    const n = i.followups_sent + 1;
    const nextDays = s.followupDays[n];
    const after = s.followupDays[n - 1] ?? 0;
    // Claim first, so two overlapping runs can never send the same follow-up twice.
    const claimed = await ctx.db.first(
      `UPDATE inquiries SET followups_sent = ?, next_followup_at = ?, updated_at = ?
        WHERE id = ? AND followups_sent = ? AND status = 'pending' AND followups_paused = 0 RETURNING id`,
      n,
      nextDays
        ? new Date(Date.parse(i.pricing_sent_at as string) + nextDays * 86400_000).toISOString()
        : null,
      now(),
      i.id,
      i.followups_sent,
    );
    if (!claimed) continue;
    const last = n >= s.followupDays.length;
    const r = await mail(
      ctx,
      i,
      'inquiry_followup',
      last
        ? 'One last note about your wedding — Leti Silva Beauty'
        : 'Following up on your wedding — Leti Silva Beauty',
      followupText(i, s, last),
      `inquiry-followup:${i.id}:${n}`,
    );
    await logEvent(
      ctx.db,
      i.id,
      'system',
      'email',
      delivered(r)
        ? `Follow-up ${n} sent (${after} days after pricing).`
        : `Follow-up ${n} could not be sent (${r}).`,
    );
    if (delivered(r)) sent++;
  }
  return sent;
}

/** Statuses that can no longer receive automatic emails. */
export const stopAutomation = (inquiryId: string) =>
  stmt('UPDATE inquiries SET next_followup_at = NULL, choice_token_hash = NULL WHERE id = ?', inquiryId);

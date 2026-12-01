// The Academy CRM: one profile per person (lead → checkout → active → inactive → opted-out),
// personalised templated email, automated sequences, delivery tracking and a full timeline.
//
// Sequences run from the daily cron, are de-duplicated (a step is recorded before it is
// sent, and every email carries a unique key), stop on reply/enrolment/opt-out, and can be
// paused per person. Automated email always carries an unsubscribe link.
import { randomToken, safeEqual } from '../crypto';
import { type Db, newId, now } from '../db';
import { type MailResult, sendMail } from '../email';
import type { Config, Env } from '../env';
import { firstName, longDate } from '../format';
import { getSetting } from '../model';

export type Stage = 'lead' | 'checkout' | 'active' | 'inactive' | 'optout';
export const STAGES: Stage[] = ['lead', 'checkout', 'active', 'inactive', 'optout'];
export const STAGE_LABEL: Record<Stage, string> = {
  lead: 'Lead',
  checkout: 'Checkout started',
  active: 'Subscriber · active',
  inactive: 'Inactive',
  optout: 'Opted out',
};

export interface Person {
  id: string;
  email: string;
  name: string;
  phone: string;
  user_id: string | null;
  stage: Stage;
  source: string;
  interest: string;
  paused: number;
  unsub_token: string;
  seq_step: number;
  stage_at: string;
  next_followup_at: string | null;
  last_contacted_at: string | null;
  contact_count: number;
  last_reply_at: string | null;
  last_activity_at: string | null;
  created_at: string;
}

interface Ctx {
  env: Env;
  cfg: Config;
  db: Db;
}

// ── Templates (editable in Academy → Setup → Emails) ─────────────────────────
export interface Template {
  key: string;
  label: string;
  subject: string;
  body: string;
}
export const DEFAULT_TEMPLATES: Template[] = [
  {
    key: 'inquiry',
    label: 'Inquiry received',
    subject: 'Thank you for your interest, {first_name}',
    body: 'Hi {first_name},\n\nThank you for reaching out about the Leti Silva Academy. I will be in touch personally with everything you need to know about {course}.\n\nWith love,\nLeticia',
  },
  {
    key: 'checkout',
    label: 'Checkout started (not finished)',
    subject: 'Your spot in {course}',
    body: 'Hi {first_name},\n\nI saw you started joining {course}. If anything held you back, just reply to this email — I read every one.\n\nWith love,\nLeticia',
  },
  {
    key: 'welcome',
    label: 'Welcome / enrolment',
    subject: 'Welcome to the Leti Silva Academy, {first_name}',
    body: 'Hi {first_name},\n\nWelcome! Your private student portal is ready. Start with the first module and your to-do list — it is all waiting for you here:\n{portal_link}\n\nWith love,\nLeticia',
  },
  {
    key: 'task_due',
    label: 'To-do due tomorrow',
    subject: 'Tomorrow: {task}',
    body: 'Hi {first_name},\n\nA gentle reminder that "{task}" is due {due_date}. You can tick it off in your portal:\n{portal_link}\n\nWith love,\nLeticia',
  },
  {
    key: 'task_overdue',
    label: 'To-do overdue nudge',
    subject: 'Still on your list: {task}',
    body: 'Hi {first_name},\n\n"{task}" was due {due_date}. No pressure — pick it up when you can, and tell me if you are stuck:\n{portal_link}\n\nWith love,\nLeticia',
  },
  {
    key: 'meeting',
    label: 'Meeting invite',
    subject: 'Our call — {meeting_time}',
    body: 'Hi {first_name},\n\nI have booked time for us on {meeting_time}.\n\nJoin here: {meeting_link}\n\nSee you then!\nLeticia',
  },
  {
    key: 'nurture_1',
    label: 'Lead follow-up · about 1 week',
    subject: 'Still thinking about it, {first_name}?',
    body: 'Hi {first_name},\n\nJust checking in — do you have any questions about {course}? Reply anytime.\n\nWith love,\nLeticia',
  },
  {
    key: 'nurture_2',
    label: 'Lead follow-up · about 1–2 months',
    subject: 'A little inspiration for you',
    body: 'Hi {first_name},\n\nI wanted to share what my students have been working on lately. If {course} is still on your mind, I would love to have you.\n\nWith love,\nLeticia',
  },
  {
    key: 'nurture_3',
    label: 'Lead follow-up · later',
    subject: 'The door is open whenever you are ready',
    body: 'Hi {first_name},\n\nOne last note from me — whenever the timing is right, the Academy is here for you.\n\nWith love,\nLeticia',
  },
  {
    key: 'winback_1',
    label: 'Inactive · about 2 weeks',
    subject: 'How are you doing, {first_name}?',
    body: 'Hi {first_name},\n\nIt has been a little while — how are things going? I would love to hear about your wins.\n\nWith love,\nLeticia',
  },
  {
    key: 'winback_2',
    label: 'Inactive · about 2 months',
    subject: 'Something new you might like',
    body: 'Hi {first_name},\n\nI have added new trainings since we last worked together. Interested in {course}? Just reply.\n\nWith love,\nLeticia',
  },
  {
    key: 'winback_3',
    label: 'Inactive · about 6 months',
    subject: 'Thinking of you, {first_name}',
    body: 'Hi {first_name},\n\nSix months already! If you ever want to pick things back up, I am here.\n\nWith love,\nLeticia',
  },
  {
    key: 'oneoff',
    label: 'One-off message',
    subject: 'A note from Leticia',
    body: 'Hi {first_name},\n\n\n\nWith love,\nLeticia',
  },
];
export const TEMPLATE_VARS = [
  '{first_name}',
  '{name}',
  '{course}',
  '{task}',
  '{due_date}',
  '{meeting_time}',
  '{meeting_link}',
  '{portal_link}',
];

export async function getTemplate(db: Db, key: string): Promise<Template> {
  const base = DEFAULT_TEMPLATES.find((t) => t.key === key) ?? (DEFAULT_TEMPLATES.at(-1) as Template);
  const row = await db.first<{ subject: string; body: string }>(
    'SELECT subject, body FROM academy_templates WHERE key = ?',
    key,
  );
  return row ? { ...base, subject: row.subject, body: row.body } : base;
}

export const fill = (s: string, vars: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? (vars[k] ?? '') : m));

/** Academy sender: contact@ by default (bridal mail keeps its own address). */
export async function academySender(db: Db) {
  return {
    from: (await getSetting(db, 'academy_email_from')) || 'Leti Silva Academy <contact@letisilvabeauty.com>',
    replyTo: (await getSetting(db, 'academy_reply_to')) || 'contact@letisilvabeauty.com',
  };
}

// ── People ────────────────────────────────────────────────────────────────────
export const getPerson = (db: Db, id: string) =>
  db.first<Person>('SELECT * FROM academy_people WHERE id = ?', id);
export const personByEmail = (db: Db, email: string) =>
  db.first<Person>('SELECT * FROM academy_people WHERE email = ?', email.trim().toLowerCase());
export const personByUser = (db: Db, userId: string) =>
  db.first<Person>('SELECT * FROM academy_people WHERE user_id = ?', userId);

export const timeline = (db: Db, personId: string, kind: string, title: string, detail = '') =>
  db.run(
    'INSERT INTO academy_timeline (person_id, kind, title, detail, at) VALUES (?, ?, ?, ?, ?)',
    personId,
    kind,
    title.slice(0, 200),
    detail.slice(0, 1000),
    now(),
  );

/** Creates a profile, or updates the name/phone of an existing one. Never downgrades a stage. */
export async function ensurePerson(
  db: Db,
  p: {
    email: string;
    name?: string;
    phone?: string;
    userId?: string | null;
    source?: string;
    interest?: string;
    stage?: Stage;
  },
): Promise<Person> {
  const email = p.email.trim().toLowerCase();
  const found = await personByEmail(db, email);
  if (found) {
    await db.run(
      `UPDATE academy_people SET name = CASE WHEN ? <> '' THEN ? ELSE name END, phone = CASE WHEN ? <> '' THEN ? ELSE phone END,
         user_id = COALESCE(user_id, ?), interest = CASE WHEN ? <> '' THEN ? ELSE interest END WHERE id = ?`,
      p.name ?? '',
      p.name ?? '',
      p.phone ?? '',
      p.phone ?? '',
      p.userId ?? null,
      p.interest ?? '',
      p.interest ?? '',
      found.id,
    );
    return (await getPerson(db, found.id)) as Person;
  }
  const id = newId();
  const t = now();
  const stage = p.stage ?? 'lead';
  await db.run(
    `INSERT INTO academy_people (id, email, name, phone, user_id, stage, source, interest, unsub_token, stage_at, next_followup_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    email,
    p.name ?? '',
    p.phone ?? '',
    p.userId ?? null,
    stage,
    p.source ?? '',
    p.interest ?? '',
    randomToken(24),
    t,
    nextFollowup(stage, t, 0),
    t,
  );
  await timeline(db, id, 'stage', `Profile created · ${STAGE_LABEL[stage]}`, p.source ?? '');
  return (await getPerson(db, id)) as Person;
}

// Automated sequences: days after the stage began.
const NURTURE_DAYS = [7, 45, 120];
const WINBACK_DAYS = [14, 60, 180];
export function nextFollowup(stage: Stage, stageAt: string, step: number): string | null {
  const days =
    stage === 'lead' || stage === 'checkout' ? NURTURE_DAYS : stage === 'inactive' ? WINBACK_DAYS : [];
  const d = days[step];
  return d === undefined ? null : new Date(Date.parse(stageAt) + d * 86400_000).toISOString();
}

export async function setStage(db: Db, person: Person, stage: Stage, why = '') {
  if (person.stage === stage) return;
  const t = now();
  await db.run(
    'UPDATE academy_people SET stage = ?, stage_at = ?, seq_step = 0, next_followup_at = ? WHERE id = ?',
    stage,
    t,
    stage === 'optout' ? null : nextFollowup(stage, t, 0),
    person.id,
  );
  await timeline(db, person.id, 'stage', `Stage: ${STAGE_LABEL[person.stage]} → ${STAGE_LABEL[stage]}`, why);
}

// ── Sending ───────────────────────────────────────────────────────────────────
const MARKETING = new Set([
  'nurture_1',
  'nurture_2',
  'nurture_3',
  'winback_1',
  'winback_2',
  'winback_3',
  'checkout',
]);

export async function sendTemplate(
  ctx: Ctx,
  origin: string,
  person: Person,
  key: string,
  vars: Record<string, string> = {},
  opts: { automated?: boolean; dedupeKey?: string; subject?: string; body?: string } = {},
): Promise<MailResult | 'opted-out'> {
  if (person.stage === 'optout' && key !== 'welcome' && key !== 'meeting') return 'opted-out';
  const tpl = await getTemplate(ctx.db, key);
  const all = {
    first_name: firstName(person.name || person.email.split('@')[0] || 'there'),
    name: person.name,
    course: (await getSetting(ctx.db, 'academy_course_name')) || 'the Academy',
    portal_link: `${origin}/learn`,
    ...vars,
  };
  const subject = fill(opts.subject || tpl.subject, all);
  let text = fill(opts.body || tpl.body, all);
  const unsub = `${origin}/u/${person.unsub_token}`;
  if (opts.automated || MARKETING.has(key)) text += `\n\n—\nNo longer want these emails? ${unsub}`;
  const id = newId();
  const t = now();
  await ctx.db.run(
    `INSERT INTO academy_emails (id, person_id, template, subject, to_email, automated, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    person.id,
    key,
    subject,
    person.email,
    opts.automated ? 1 : 0,
    t,
    t,
  );
  const dedupe = opts.dedupeKey ?? `academy:${id}`;
  const sender = await academySender(ctx.db);
  const result = await sendMail(ctx, {
    kind: 'academy',
    to: person.email,
    subject,
    text,
    dedupeKey: dedupe,
    ...sender,
    headers: { 'List-Unsubscribe': `<${unsub}>` },
  });
  const out = await ctx.db.first<{ provider_id: string | null; status: string }>(
    'SELECT provider_id, status FROM email_outbox WHERE dedupe_key = ?',
    dedupe,
  );
  const status = result === 'duplicate' ? 'duplicate' : (out?.status ?? result);
  await ctx.db.run(
    'UPDATE academy_emails SET provider_id = ?, status = ?, updated_at = ? WHERE id = ?',
    out?.provider_id ?? null,
    status,
    now(),
    id,
  );
  if (result === 'duplicate') {
    await ctx.db.run('DELETE FROM academy_emails WHERE id = ?', id);
    return result;
  }
  await ctx.db.run(
    'UPDATE academy_people SET last_contacted_at = ?, contact_count = contact_count + 1 WHERE id = ?',
    now(),
    person.id,
  );
  await timeline(
    ctx.db,
    person.id,
    'email',
    `${opts.automated ? 'Automated email' : 'Email'}: ${subject}`,
    `${tpl.label} · ${status}`,
  );
  return result;
}

// ── Daily automation ──────────────────────────────────────────────────────────
export async function runAcademyCron(ctx: Ctx, origin: string): Promise<number> {
  let sent = 0;
  const t = now();
  // 1. Lead nurture and inactive win-back.
  const due = await ctx.db.all<Person>(
    `SELECT * FROM academy_people
      WHERE stage IN ('lead', 'checkout', 'inactive') AND paused = 0 AND next_followup_at IS NOT NULL AND next_followup_at <= ?
        AND (last_reply_at IS NULL OR last_reply_at < stage_at)
      LIMIT 50`,
    t,
  );
  for (const p of due) {
    const step = p.seq_step;
    const key = `${p.stage === 'inactive' ? 'winback' : 'nurture'}_${step + 1}`;
    // Claim the step first: a second run can never send it twice.
    const claimed = await ctx.db.first(
      'UPDATE academy_people SET seq_step = ?, next_followup_at = ? WHERE id = ? AND seq_step = ? RETURNING id',
      step + 1,
      nextFollowup(p.stage, p.stage_at, step + 1),
      p.id,
      step,
    );
    if (!claimed) continue;
    const r = await sendTemplate(
      ctx,
      origin,
      p,
      key,
      {},
      { automated: true, dedupeKey: `academy-seq:${p.id}:${p.stage}:${p.stage_at}:${step}` },
    );
    if (r === 'sent' || r === 'captured') sent++;
  }
  // 2. To-do reminders for active students: the day before, and three days overdue.
  const tasks = await ctx.db.all<{ person_id: string; todo_id: string; title: string; due: string }>(
    `SELECT p.id AS person_id, ti.id AS todo_id, ti.title, date(st.created_at, '+' || ti.due_days || ' days') AS due
       FROM academy_people p
       JOIN students st ON st.user_id = p.user_id AND st.status = 'active'
       JOIN academy_todo_items ti ON ti.due_days IS NOT NULL
      WHERE p.stage = 'active' AND p.paused = 0
        AND NOT EXISTS (SELECT 1 FROM academy_todo_done d WHERE d.user_id = p.user_id AND d.todo_id = ti.id)
        AND date(st.created_at, '+' || ti.due_days || ' days') IN (date(?, '+1 day'), date(?, '-3 days'))
      LIMIT 100`,
    t,
    t,
  );
  for (const k of tasks) {
    const p = await getPerson(ctx.db, k.person_id);
    if (!p) continue;
    const overdue = k.due < t.slice(0, 10);
    const r = await sendTemplate(
      ctx,
      origin,
      p,
      overdue ? 'task_overdue' : 'task_due',
      { task: k.title, due_date: longDate(k.due) },
      { automated: true, dedupeKey: `academy-task:${p.id}:${k.todo_id}:${overdue ? 'late' : 'due'}` },
    );
    if (r === 'sent' || r === 'captured') sent++;
  }
  return sent;
}

// ── Resend webhook: delivery status + inbound replies ─────────────────────────
const RANK: Record<string, number> = {
  queued: 0,
  captured: 1,
  sent: 2,
  delivered: 3,
  opened: 4,
  clicked: 5,
  bounced: 9,
  complained: 9,
  failed: 9,
};

/** Svix-style signature check (Resend signs webhooks this way). */
export async function verifyResendSignature(
  secret: string,
  id: string,
  timestamp: string,
  body: string,
  header: string,
) {
  if (!secret || !id || !timestamp || !header) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const raw = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  let key: Uint8Array;
  try {
    key = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
  } catch {
    return false;
  }
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(
    await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${id}.${timestamp}.${body}`)),
  );
  const expected = btoa(String.fromCharCode(...sig));
  for (const part of header.split(' ')) {
    const [v, s] = part.split(',');
    if (v === 'v1' && s && (await safeEqual(s, expected))) return true;
  }
  return false;
}

export async function handleResendEvent(
  ctx: Ctx,
  evt: { type?: string; data?: Record<string, unknown> },
  notify: (title: string, body: string, href: string) => Promise<void>,
) {
  const type = String(evt.type ?? '');
  const data = evt.data ?? {};
  if (type === 'email.received' || type === 'inbound.email') {
    // A reply from a person: find them by the sender's address.
    const fromRaw = String((data.from as string) ?? '');
    const email = (/<([^>]+)>/.exec(fromRaw)?.[1] ?? fromRaw).trim().toLowerCase();
    const p = email ? await personByEmail(ctx.db, email) : null;
    if (!p) return 'no-person';
    const subject = String(data.subject ?? '(no subject)');
    const textBody = String(data.text ?? '').slice(0, 800);
    await ctx.db.run(
      "UPDATE academy_people SET last_reply_at = ?, next_followup_at = CASE WHEN stage IN ('lead', 'checkout', 'inactive') THEN NULL ELSE next_followup_at END WHERE id = ?",
      now(),
      p.id,
    );
    await timeline(ctx.db, p.id, 'reply', `Replied: ${subject}`, textBody);
    await notify(`${p.name || p.email} replied`, subject, `/academy/people/${p.id}`);
    return 'reply';
  }
  const status = type.startsWith('email.') ? type.slice(6).replace('delivery_delayed', 'sent') : '';
  const emailId = String(data.email_id ?? data.id ?? '');
  if (!status || !emailId || !(status in RANK)) return 'ignored';
  const row = await ctx.db.first<{ id: string; person_id: string; status: string; subject: string }>(
    'SELECT id, person_id, status, subject FROM academy_emails WHERE provider_id = ?',
    emailId,
  );
  if (!row) return 'unknown-email';
  if ((RANK[status] ?? 0) <= (RANK[row.status] ?? 0) && status !== 'bounced') return 'stale';
  await ctx.db.run(
    'UPDATE academy_emails SET status = ?, updated_at = ? WHERE id = ?',
    status,
    now(),
    row.id,
  );
  if (
    status === 'bounced' ||
    status === 'opened' ||
    status === 'clicked' ||
    status === 'complained' ||
    status === 'delivered'
  )
    await timeline(
      ctx.db,
      row.person_id,
      'delivery',
      `${status[0]?.toUpperCase()}${status.slice(1)}: ${row.subject}`,
    );
  if (status === 'bounced')
    await notify('An Academy email bounced', row.subject, `/academy/people/${row.person_id}`);
  return status;
}

/** "Inquired · reached out 3× · last Nov 12 · replied ✓ · next nudge Dec 26" */
export function summaryLine(p: Person) {
  const bits = [STAGE_LABEL[p.stage]];
  if (p.contact_count) bits.push(`reached out ${p.contact_count}×`);
  if (p.last_contacted_at) bits.push(`last ${longDate(p.last_contacted_at.slice(0, 10))}`);
  bits.push(p.last_reply_at ? 'replied ✓' : 'no reply');
  if (p.next_followup_at && !p.paused && p.stage !== 'optout')
    bits.push(`next nudge ${longDate(p.next_followup_at.slice(0, 10))}`);
  if (p.paused) bits.push('automation paused');
  return bits.join(' · ');
}

// In-portal notifications (the bell) and the matching emails.
//
// Every event that needs someone's attention creates a notification for the person who
// should act. Leti chooses in Settings which kinds also email her; a bride always gets the
// emails that matter to her (contract ready, new message from Leti), with a link straight
// into her portal. New-message emails are throttled so a quick back-and-forth never
// floods an inbox: at most one email per conversation while earlier ones sit unread.
import { brideLink } from './auth';
import { type Db, newId, now } from './db';
import { sendMail } from './email';
import type { Config, Env } from './env';
import { getSetting } from './model';

export type NoticeKind =
  | 'message'
  | 'agreement_ready'
  | 'agreement_signed'
  | 'agreement_declined'
  | 'inquiry_new'
  | 'preview_scheduled'
  | 'inspiration_added'
  | 'timeline_ready'
  | 'timeline_updated'
  | 'payment_waiting'
  | 'payment_received';

/** Leti's email preferences: one switch per kind, all on by default. */
export const ADMIN_EMAIL_PREFS: { kind: NoticeKind; label: string }[] = [
  { kind: 'inquiry_new', label: 'A new bridal inquiry arrives' },
  { kind: 'message', label: 'A bride sends you a message' },
  { kind: 'agreement_signed', label: 'A bride signs a contract or amendment' },
  { kind: 'agreement_declined', label: 'A bride declines a contract or amendment' },
];
export const prefKey = (kind: NoticeKind) => `notify_email_${kind}`;

interface Ctx {
  env: Env;
  cfg: Config;
  db: Db;
  defer?(p: Promise<unknown>): void;
}

export interface Notice {
  kind: NoticeKind;
  title: string;
  body?: string;
  /** Path inside the portal, e.g. /admin/messages/<id>. */
  href: string;
  weddingId?: string | null;
}

/** Notifies every admin (Leti). */
export async function notifyAdmins(ctx: Ctx, origin: string, n: Notice) {
  const admins = await ctx.db.all<{ id: string; email: string }>(
    `SELECT id, email FROM users WHERE role = 'admin' AND status = 'active'`,
  );
  for (const a of admins) await notifyUser(ctx, origin, a, n, true);
}

/** Notifies the bride who owns a wedding (if she has an account). */
export async function notifyBride(ctx: Ctx, origin: string, weddingId: string, n: Notice) {
  const u = await ctx.db.first<{ id: string; email: string }>(
    `SELECT u.id, u.email FROM weddings w JOIN users u ON u.id = w.client_user_id
      WHERE w.id = ? AND u.status = 'active'`,
    weddingId,
  );
  if (u) await notifyUser(ctx, origin, u, { ...n, weddingId }, false);
}

async function notifyUser(
  ctx: Ctx,
  origin: string,
  user: { id: string; email: string },
  n: Notice,
  isAdmin: boolean,
) {
  // Throttle message emails: if this person already has an unread message notice for the
  // same conversation, the email went out already — just refresh the bell.
  let email = true;
  if (n.kind === 'message') {
    const open = await ctx.db.first(
      `SELECT 1 AS x FROM notifications WHERE user_id = ? AND kind = 'message' AND wedding_id IS ? AND read_at IS NULL`,
      user.id,
      n.weddingId ?? null,
    );
    if (open) email = false;
  }
  await ctx.db.run(
    `INSERT INTO notifications (id, user_id, kind, title, body, href, wedding_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    newId(),
    user.id,
    n.kind,
    n.title.slice(0, 200),
    (n.body ?? '').slice(0, 400),
    n.href,
    n.weddingId ?? null,
    now(),
  );
  if (isAdmin) {
    // New inquiries already arrive by email from the website, so that one is off unless chosen.
    const pref = await getSetting(ctx.db, prefKey(n.kind));
    if (pref === 'off' || (n.kind === 'inquiry_new' && pref !== 'on')) email = false;
  }
  if (!email || n.kind === 'agreement_ready') return; // contract-ready email has its own template
  // Every notification email carries a lasting sign-in link: it opens this page even days
  // later, in any mail app or browser.
  const link = (await brideLink(ctx, user.id, n.href)) || `${origin}${n.href}`;
  const text = `${n.title}${n.body ? `\n\n${n.body}` : ''}\n\nOpen it in your portal:\n{link}\n\nWith love,\nLeti Silva Beauty · bridal@letisilvabeauty.com`;
  const job = sendMail(ctx, {
    kind: 'notice',
    to: user.email,
    subject: n.title,
    text,
    link,
    weddingId: n.weddingId ?? undefined,
  });
  if (ctx.defer) ctx.defer(job);
  else await job;
}

/** Marks a user's notifications read: all of them, or one conversation's message notices. */
export async function markRead(db: Db, userId: string, opts: { weddingId?: string; kind?: NoticeKind } = {}) {
  if (opts.kind) {
    await db.run(
      `UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND kind = ? AND wedding_id IS ?`,
      now(),
      userId,
      opts.kind,
      opts.weddingId ?? null,
    );
  } else {
    await db.run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', now(), userId);
  }
}

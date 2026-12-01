// Authentication: passwordless, invitation-only.
//
//  • There is no public registration. A client account can only come into existence by
//    accepting an invitation that Leti created for one specific wedding and email.
//  • Invitations and sign-in links are single-use, expiring, 256-bit random tokens. Only
//    their SHA-256 hash is stored, so a database leak does not leak working links.
//  • No passwords exist anywhere in this system.
//  • Sessions are random tokens in an HttpOnly, Secure, SameSite=Lax cookie.
import { randomToken, sha256Hex } from './crypto';
import { type Db, newId, now, stmt } from './db';
import { inviteMail, loginMail, sendMail } from './email';
import type { Env } from './env';
import { firstName } from './format';
import { type Ctx, readCookie, type Session } from './http';
import { getSetting, linkBride } from './model';

// Everyone signs in once per phone and stays signed in indefinitely. The session itself
// never expires on the server; it ends only on sign-out, "sign out other devices", or when
// Leti switches someone's access off. Browsers cap a cookie's life at ~400 days, so the
// cookie is re-issued (another 400 days) whenever the portal is opened.
export const SESSION_DAYS = 36500; // server-side: effectively never
const COOKIE_DAYS = 400; // the most browsers allow; refreshed on every visit
// One-time sign-in links are only needed on a new phone (or after a year away).
export const LOGIN_HOURS = 24;
/** Invitations stay valid until used, revoked or replaced, unless Leti sets a limit. */
export const NO_EXPIRY = '9999-12-31T00:00:00.000Z';

const plusMs = (ms: number) => new Date(Date.now() + ms).toISOString();

/** Dev (http://localhost) cannot use the Secure `__Host-` cookie; everything else must. */
export const cookieName = (ctx: Pick<Ctx, 'url' | 'cfg'>) =>
  ctx.cfg.env === 'dev' && ctx.url.protocol === 'http:' ? 'atelier_dev' : '__Host-atelier';

function cookieAttrs(ctx: Pick<Ctx, 'url' | 'cfg'>, maxAge: number) {
  const secure = cookieName(ctx).startsWith('__Host-') ? ' Secure;' : '';
  return `Path=/; HttpOnly;${secure} SameSite=Lax; Max-Age=${maxAge}`;
}

export async function createSession(ctx: Ctx, userId: string): Promise<string> {
  const token = randomToken();
  const t = now();
  await ctx.db.batch([
    stmt(
      'INSERT INTO sessions (id, user_id, csrf, created_at, expires_at, last_seen_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      await sha256Hex(token),
      userId,
      randomToken(24),
      t,
      plusMs(SESSION_DAYS * 86400_000),
      t,
      ctx.ip,
      (ctx.req.headers.get('user-agent') ?? '').slice(0, 300),
    ),
    stmt('UPDATE users SET last_login_at = ? WHERE id = ?', t, userId),
  ]);
  return `${cookieName(ctx)}=${token}; ${cookieAttrs(ctx, COOKIE_DAYS * 86400)}`;
}

export const clearCookie = (ctx: Pick<Ctx, 'url' | 'cfg'>) => `${cookieName(ctx)}=; ${cookieAttrs(ctx, 0)}`;

export async function loadSession(ctx: Pick<Ctx, 'req' | 'db' | 'url' | 'cfg'>): Promise<Session | null> {
  const token = readCookie(ctx.req, cookieName(ctx));
  if (!token || token.length < 30 || token.length > 100) return null;
  const id = await sha256Hex(token);
  const row = await ctx.db.first<{
    csrf: string;
    last_seen_at: string;
    user_id: string;
    email: string;
    name: string;
    role: 'admin' | 'client';
    avatar_updated_at: string | null;
    unread_messages: number;
    unread_alerts: number;
    is_student: number;
    is_bride: number;
  }>(
    `SELECT s.csrf, s.last_seen_at, u.id AS user_id, u.email, u.name, u.role, u.avatar_updated_at,
            (SELECT COUNT(*) FROM notifications n WHERE n.user_id = u.id AND n.read_at IS NULL AND n.kind <> 'message') AS unread_alerts,
            CASE u.role
              WHEN 'admin' THEN (SELECT COUNT(*) FROM messages m WHERE m.sender_role = 'client' AND m.read_at IS NULL AND m.deleted_at IS NULL)
              ELSE (SELECT COUNT(*) FROM messages m JOIN weddings w ON w.id = m.wedding_id
                     WHERE w.client_user_id = u.id AND m.sender_role = 'admin' AND m.read_at IS NULL AND m.deleted_at IS NULL)
            END AS unread_messages,
            EXISTS (SELECT 1 FROM students st WHERE st.user_id = u.id AND st.status = 'active') AS is_student,
            EXISTS (SELECT 1 FROM weddings w WHERE w.client_user_id = u.id) AS is_bride
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.expires_at > ? AND u.status = 'active'`,
    id,
    now(),
  );
  if (!row) return null;
  // Touch at most hourly: keeps database writes (and cost) negligible. Each touch also
  // re-issues the cookie, so a phone that keeps opening the portal never signs out.
  let renewCookie: string | undefined;
  if (Date.now() - Date.parse(row.last_seen_at) > 3600_000) {
    await ctx.db.run(
      'UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?',
      now(),
      plusMs(SESSION_DAYS * 86400_000),
      id,
    );
    renewCookie = `${cookieName(ctx)}=${token}; ${cookieAttrs(ctx, COOKIE_DAYS * 86400)}`;
  }
  return {
    id,
    csrf: row.csrf,
    renewCookie,
    badges: { messages: row.unread_messages ?? 0, alerts: row.unread_alerts ?? 0 },
    user: {
      id: row.user_id,
      email: row.email,
      name: row.name,
      role: row.role,
      avatarAt: row.avatar_updated_at,
      student: Boolean(row.is_student),
      bride: Boolean(row.is_bride),
    },
  };
}

export async function destroySession(db: Db, sessionId: string) {
  await db.run('DELETE FROM sessions WHERE id = ?', sessionId);
}

/** Fixed-window counter. Returns false once `limit` is exceeded inside `windowSec`. */
export async function rateLimit(db: Db, key: string, limit: number, windowSec: number): Promise<boolean> {
  const t = Math.floor(Date.now() / 1000);
  const row = await db.first<{ count: number }>(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start + ?3 <= ?2 THEN 1 ELSE rate_limits.count + 1 END,
       window_start = CASE WHEN rate_limits.window_start + ?3 <= ?2 THEN ?2 ELSE rate_limits.window_start END
     RETURNING count`,
    key,
    t,
    windowSec,
  );
  return (row?.count ?? 1) <= limit;
}

// ── One-time sign-in links ────────────────────────────────────────────────────
/**
 * Emails a sign-in link if — and only if — the address belongs to an active account.
 * The caller shows the same message either way, so nobody can probe who has access.
 */
export async function requestLogin(ctx: Ctx, email: string): Promise<void> {
  const user = await ctx.db.first<{ id: string; name: string; role: string }>(
    `SELECT id, name, role FROM users WHERE email = ? AND status = 'active'`,
    email,
  );
  if (!user) return;
  // Owner decision (30 Nov 2026): sign-in links never expire and keep working — for
  // brides and for Leti — so an email opened days later still signs her in.
  const link = await signInLink(ctx, user.id, 'lasting');
  await sendMail(ctx, loginMail(email, firstName(user.name), link, 0));
}

/**
 * A sign-in link. 'lasting' links never expire and can be used again and again — every email to a bride carries one, so tapping it days later,
 * in any browser or mail app, opens the right page already signed in. `to` must be an
 * in-portal path.
 */
export async function signInLink(
  ctx: { db: Db; env: Env; url?: URL },
  userId: string,
  kind: 'once' | 'lasting',
  to = '',
): Promise<string> {
  const token = randomToken();
  await ctx.db.run(
    'INSERT INTO login_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
    newId(),
    userId,
    await sha256Hex(token),
    kind === 'once' ? plusMs(LOGIN_HOURS * 3600_000) : NO_EXPIRY,
    now(),
  );
  const origin = ctx.env.PUBLIC_ORIGIN || ctx.url?.origin || '';
  return `${origin}/sign-in/${token}${safeNext(to) ? `?to=${encodeURIComponent(to)}` : ''}`;
}

/** The link in an email to a bride: her lasting sign-in link that lands on `path`. */
export async function brideLink(
  ctx: { db: Db; env: Env; url?: URL },
  userId: string | null | undefined,
  path: string,
): Promise<string> {
  if (userId) return signInLink(ctx, userId, 'lasting', path);
  return `${ctx.env.PUBLIC_ORIGIN || ctx.url?.origin || ''}${path}`;
}

/** Only an in-portal path is ever followed after signing in. */
export function safeNext(to: string | null | undefined): string {
  return to && /^\/(my|learn|notifications|admin|academy)(\/|$|\?|#)/.test(to) ? to : '';
}

/** Lasting links are reusable; one-time links are not. A switched-off account's links
 *  stop working, and changing an email address deletes them. */
const USABLE = `expires_at > ?1
  AND user_id IN (SELECT id FROM users WHERE status = 'active')
  AND (used_at IS NULL OR expires_at = '${NO_EXPIRY}')`;

export async function peekLogin(db: Db, token: string): Promise<string | null> {
  const row = await db.first<{ user_id: string }>(
    `SELECT user_id FROM login_tokens WHERE token_hash = ?2 AND ${USABLE}`,
    now(),
    await sha256Hex(token),
  );
  return row?.user_id ?? null;
}

/** Atomically uses a sign-in link. A one-time link works once; an expired link, or a
 *  second use of a one-time link, returns null. */
export async function consumeLogin(db: Db, token: string): Promise<string | null> {
  const t = now();
  const row = await db.first<{ user_id: string }>(
    `UPDATE login_tokens SET used_at = COALESCE(used_at, ?1)
      WHERE token_hash = ?2 AND ${USABLE}
      RETURNING user_id`,
    t,
    await sha256Hex(token),
  );
  return row?.user_id ?? null;
}

// ── Invitations ───────────────────────────────────────────────────────────────
export interface InvitationRow {
  id: string;
  wedding_id: string;
  email: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

/**
 * Creates a fresh invitation for a wedding and emails it to the bride's address on file.
 * Any earlier unused invitation for that wedding is revoked, so at most one link works.
 */
/** 0 = never expires (the default). Otherwise 1–365 days. */
export function inviteDays(setting: string | undefined): number {
  const n = Number(setting);
  return Number.isInteger(n) && n >= 0 && n <= 365 ? n : 0;
}

/** A bride who is not in the portal yet gets her invitation when Leti sends her something
 *  (a contract, a message) — at most one automatic invitation a day, so a back-and-forth
 *  never floods her inbox. Returns true if an invitation went out. */
export async function inviteIfNeeded(
  ctx: Ctx,
  wedding: { id: string; bride_name: string; bride_email: string; client_user_id: string | null },
  adminId: string,
  reason: 'agreement' | 'message',
) {
  if (wedding.client_user_id) return false;
  if (reason === 'message') {
    const recent = await ctx.db.first(
      `SELECT 1 AS x FROM invitations WHERE wedding_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND created_at > ?`,
      wedding.id,
      new Date(Date.now() - 86400_000).toISOString(),
    );
    if (recent) return false;
  }
  await sendInvitation(ctx, wedding, adminId, reason);
  return true;
}

export async function sendInvitation(
  ctx: Ctx,
  wedding: { id: string; bride_name: string; bride_email: string },
  adminId: string,
  reason: '' | 'agreement' | 'message' = '',
) {
  const days = inviteDays(await getSetting(ctx.db, 'invite_expiry_days'));
  const token = randomToken();
  const t = now();
  // Earlier invitation emails keep working too — a bride may open any of them, any time.
  await ctx.db.batch([
    stmt(
      'INSERT INTO invitations (id, wedding_id, email, token_hash, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      newId(),
      wedding.id,
      wedding.bride_email,
      await sha256Hex(token),
      days === 0 ? NO_EXPIRY : plusMs(days * 86400_000),
      adminId,
      t,
    ),
  ]);
  const link = `${ctx.env.PUBLIC_ORIGIN || ctx.url.origin}/invite/${token}`;
  const result = await sendMail(
    ctx,
    inviteMail(wedding.bride_email, firstName(wedding.bride_name), link, days, wedding.id, reason),
  );
  return { result, days };
}

// An invitation stays her way in: after she has accepted it, the same link signs her in
// again (as long as it was not revoked and the profile is still hers).
const INVITE_USABLE = `i.revoked_at IS NULL AND i.expires_at > ?1
  AND (i.accepted_at IS NULL OR EXISTS (SELECT 1 FROM weddings w2 JOIN users u ON u.id = w2.client_user_id
    WHERE w2.id = i.wedding_id AND u.email = i.email AND u.role = 'client' AND u.status = 'active'))`;

export async function peekInvitation(db: Db, token: string) {
  return await db.first<{ bride_name: string }>(
    `SELECT w.bride_name FROM invitations i JOIN weddings w ON w.id = i.wedding_id
      WHERE i.token_hash = ?2 AND ${INVITE_USABLE}`,
    now(),
    await sha256Hex(token),
  );
}

/**
 * Atomically spends an invitation and returns the client account it grants.
 * The account's email and wedding come from the invitation record — never from the
 * request — and the role is always `client`: an invitation cannot create an admin.
 */
export async function acceptInvitation(
  db: Db,
  token: string,
): Promise<{ userId: string; weddingId: string } | null> {
  const t = now();
  const inv = await db.first<{ id: string; wedding_id: string; email: string }>(
    `SELECT i.id, i.wedding_id, i.email FROM invitations i WHERE i.token_hash = ?2 AND ${INVITE_USABLE}`,
    t,
    await sha256Hex(token),
  );
  if (!inv) return null;
  const wedding = await db.first<{ bride_name: string; status: string }>(
    'SELECT bride_name, status FROM weddings WHERE id = ?',
    inv.wedding_id,
  );
  if (!wedding) return null;
  const userId = await brideAccount(db, inv.email, wedding.bride_name);
  // Link first; only a successful link counts the invitation as accepted.
  if (!userId || !(await linkBride(db, inv.wedding_id, userId))) return null;
  await db.run('UPDATE invitations SET accepted_at = COALESCE(accepted_at, ?) WHERE id = ?', t, inv.id);
  return { userId, weddingId: inv.wedding_id };
}

/**
 * The bride account for an address: the existing one, or a new one. Only ever a client
 * account — an admin's or a switched-off account is never used (returns null).
 */
export async function brideAccount(db: Db, email: string, name: string): Promise<string | null> {
  const user = await db.first<{ id: string; role: string; status: string }>(
    'SELECT id, role, status FROM users WHERE lower(email) = lower(?)',
    email,
  );
  if (user) return user.role === 'client' && user.status === 'active' ? user.id : null;
  const id = newId();
  await db.run(
    `INSERT INTO users (id, email, name, role, status, created_at) VALUES (?, ?, ?, 'client', 'active', ?)`,
    id,
    email.toLowerCase(),
    name,
    now(),
  );
  return id;
}

/** Her portal opens when Leti sends her contract: makes sure the bride has an account and
 *  that it holds this wedding. Returns her user id, or null if that cannot be done. */
export async function ensureBrideAccount(
  db: Db,
  w: { id: string; bride_name: string; bride_email: string; client_user_id: string | null },
): Promise<string | null> {
  if (w.client_user_id) return w.client_user_id;
  const userId = await brideAccount(db, w.bride_email, w.bride_name);
  if (!userId || !(await linkBride(db, w.id, userId))) return null;
  await db.run('UPDATE users SET name = ? WHERE id = ?', w.bride_name, userId);
  return userId;
}

/** Housekeeping (daily cron): drop expired sessions, spent links and stale counters. */
export async function purgeExpired(db: Db) {
  const t = now();
  const dayAgo = new Date(Date.now() - 86400_000).toISOString();
  await db.batch([
    stmt('DELETE FROM sessions WHERE expires_at < ?', t),
    stmt('DELETE FROM login_tokens WHERE expires_at < ?', dayAgo),
    stmt('DELETE FROM rate_limits WHERE window_start < ?', Math.floor(Date.now() / 1000) - 86400),
  ]);
}

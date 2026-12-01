// Everything reachable without a session: sign-in, invitation acceptance, the one-time
// admin setup, the Stripe webhook, and (outside production only) the preview tools.

import { SAMPLE_STUDENT, seedAcademy } from '../academy/seed';
import {
  acceptInvitation,
  clearCookie,
  consumeLogin,
  createSession,
  destroySession,
  peekInvitation,
  peekLogin,
  rateLimit,
  requestLogin,
  safeNext,
} from '../auth';
import { safeEqual } from '../crypto';
import { newId, now } from '../db';
import { firstName } from '../format';
import { html, type SafeHtml } from '../html';
import {
  type Ctx,
  field,
  isEmail,
  json,
  messagePage,
  notFound,
  page,
  plainDocument,
  type Router,
  readCookie,
  redirect,
  rememberedEmail,
} from '../http';
import { audit, weddingForClient } from '../model';
import { hasData, SAMPLE_ADMIN, SAMPLE_CLIENT, seedSample, wipeAll } from '../seed';
import { stripeWebhook } from '../stripe';

const home = (role: 'admin' | 'client') => (role === 'admin' ? '/admin' : '/my');
/** Where someone lands: Leti → studio, an Academy student (who is not a bride) → /learn. */
async function homeFor(db: Ctx['db'], userId: string, role: 'admin' | 'client') {
  if (role === 'admin') return '/admin';
  await weddingForClient(db, userId); // links a wedding Leti created for her address
  const r = await db.first<{ s: number; b: number }>(
    `SELECT EXISTS (SELECT 1 FROM students WHERE user_id = ?1 AND status = 'active') AS s,
            EXISTS (SELECT 1 FROM weddings WHERE client_user_id = ?1) AS b`,
    userId,
  );
  return r?.s && !r.b ? '/learn' : '/my';
}
const sessionHome = (u: { role: 'admin' | 'client'; student?: boolean; bride?: boolean }) =>
  u.role === 'admin' ? '/admin' : u.student && !u.bride ? '/learn' : '/my';

function gate(title: string, body: SafeHtml, status = 200) {
  return page(
    plainDocument(
      title,
      html`<main class="gate-card">
        <p class="brand-name">Leti Silva</p>
        <p class="brand-tag">The Bridal Atelier</p>
        ${body}
      </main>`,
    ),
    status,
  );
}

const TOO_MANY = () =>
  messagePage('Please wait a moment', 'Too many attempts. Please try again in a few minutes.', 429, {
    href: '/login',
    label: 'Back to sign in',
  });

// ── Preview tools (never in production) ───────────────────────────────────────
const previewCookieName = (ctx: Ctx) =>
  ctx.cfg.env === 'dev' && ctx.url.protocol === 'http:' ? 'atelier_preview' : '__Host-atelier-preview';

async function hasPreviewKey(ctx: Ctx): Promise<boolean> {
  if (!ctx.cfg.previewTools || !ctx.env.PREVIEW_ACCESS_KEY) return false;
  const presented = readCookie(ctx.req, previewCookieName(ctx)) ?? ctx.req.headers.get('x-preview-key') ?? '';
  return presented.length > 0 && (await safeEqual(presented, ctx.env.PREVIEW_ACCESS_KEY));
}

/** /preview?key=… — remembers the reviewer's access key so the persona buttons appear. */
async function previewEnter(ctx: Ctx) {
  if (!ctx.cfg.previewTools || !ctx.env.PREVIEW_ACCESS_KEY) return notFound();
  if (!(await rateLimit(ctx.db, `preview:${ctx.ip}`, 20, 900))) return TOO_MANY();
  const key = ctx.url.searchParams.get('key') ?? '';
  if (!(await safeEqual(key, ctx.env.PREVIEW_ACCESS_KEY))) return notFound();
  const secure = previewCookieName(ctx).startsWith('__Host-') ? ' Secure;' : '';
  return redirect('/login', {
    'set-cookie': `${previewCookieName(ctx)}=${key}; Path=/; HttpOnly;${secure} SameSite=Lax; Max-Age=2592000`,
  });
}

async function previewSignIn(ctx: Ctx) {
  if (!(await hasPreviewKey(ctx))) return notFound();
  const pick = field(ctx.form, 'as');
  const as = pick === 'admin' ? 'admin' : 'client';
  if (!(await hasData(ctx.db))) await seedSample(ctx.env, ctx.db, ctx.files);
  await seedAcademy(ctx.db);
  const user = await ctx.db.first<{ id: string }>(
    `SELECT id FROM users WHERE email = ? AND status = 'active'`,
    pick === 'admin' ? SAMPLE_ADMIN : pick === 'student' ? SAMPLE_STUDENT : SAMPLE_CLIENT,
  );
  if (!user)
    return messagePage(
      'Sample account unavailable',
      'Reset the sample data from Settings to restore the preview accounts.',
      409,
      { href: '/login', label: 'Back' },
    );
  if (ctx.session) await destroySession(ctx.db, ctx.session.id);
  return redirect(pick === 'student' ? '/learn' : home(as), {
    'set-cookie': await createSession(ctx, user.id),
  });
}

/** Called by the deploy pipeline after each preview deploy; a no-op once data exists. */
async function previewSeed(ctx: Ctx) {
  if (!(await hasPreviewKey(ctx))) return notFound();
  // If the preview's storage was swapped (interim store -> R2), the sample rows point at
  // files the new store has never held. Sample data is disposable: start it again.
  const probe = await ctx.db.first<{ storage_key: string }>(
    'SELECT storage_key FROM files WHERE storage_key IS NOT NULL LIMIT 1',
  );
  if (probe && !(await ctx.files.get(probe.storage_key))) await wipeAll(ctx.env, ctx.files);
  const result = await seedSample(ctx.env, ctx.db, ctx.files);
  await seedAcademy(ctx.db);
  return json({ ok: true, result, files: ctx.files.backend });
}

async function previewReset(ctx: Ctx) {
  // Registered as an admin route (CSRF-checked); additionally needs the preview key.
  if (!(await hasPreviewKey(ctx))) return notFound();
  await wipeAll(ctx.env, ctx.files);
  await seedSample(ctx.env, ctx.db, ctx.files);
  await seedAcademy(ctx.db);
  const user = await ctx.db.first<{ id: string }>('SELECT id FROM users WHERE email = ?', SAMPLE_ADMIN);
  if (!user) return redirect('/login');
  return redirect('/admin/settings?m=reset', { 'set-cookie': await createSession(ctx, user.id) });
}

// ── Sign in ───────────────────────────────────────────────────────────────────
async function loginPage(ctx: Ctx) {
  if (ctx.session) return redirect(sessionHome(ctx.session.user));
  const preview = await hasPreviewKey(ctx);
  const remembered = rememberedEmail(ctx.req);
  return gate(
    'Sign in',
    html`<h1>Welcome</h1>
      <p class="gate-copy">Enter the email you gave Leti when you booked and we’ll email you a private sign-in link. No password, no code.</p>
      <form method="post" action="/login" class="stack">
        <label class="field"><span>Email</span><input type="email" name="email" autocomplete="email" inputmode="email" required ${remembered ? html`value="${remembered}"` : html`autofocus`} /></label>
        <button class="btn btn-ink" ${remembered ? html`autofocus` : ''}>Email me a sign-in link</button>
      </form>
      <p class="gate-fine">The client portal is for booked Leti Silva Beauty brides only. Not booked yet? <a class="text-link" href="https://letisilvabeauty.com/inquire">Send an inquiry</a>.</p>
      ${
        preview
          ? html`<div class="gate-review">
            <p class="eyebrow">Design review · sample data</p>
            <p class="gate-fine">Explore both private experiences. Nothing here reaches a real bride.</p>
            <form method="post" action="/preview/sign-in" class="persona persona-light">
              <button name="as" value="admin">Leti · Admin</button>
              <button name="as" value="client">Bride · Client</button>
              <button name="as" value="student">Student · Academy</button>
            </form>
          </div>`
          : ''
      }`,
  );
}

async function loginSubmit(ctx: Ctx) {
  const email = field(ctx.form, 'email', 160).toLowerCase();
  if (!(await rateLimit(ctx.db, `login-ip:${ctx.ip}`, 20, 900))) return TOO_MANY();
  if (isEmail(email)) {
    // Per-address limit: one inbox cannot be flooded. Over the limit we still show the
    // same page, so the response never reveals whether an address has access.
    if (await rateLimit(ctx.db, `login-email:${email}`, 5, 900)) await requestLogin(ctx, email);
  }
  // The address is shown back so a typo or the wrong inbox is obvious. It is only
  // remembered once a sign-in succeeds (index.ts), never on a guess typed here.
  return gate(
    'Check your email',
    html`<h1>Check your email</h1>
      <p class="gate-copy">If <b>${email}</b> has access to the portal, a sign-in link is on its way. It works once, within 24 hours, and then you stay signed in on this device.</p>
      <p class="gate-copy">Nothing after a minute? Check spam, and make sure this is the exact address you were invited with.</p>
      <a class="btn btn-line" href="/login">Use a different email</a>`,
  );
}

const LINK_GONE = () =>
  messagePage(
    'This link has expired',
    'This link is no longer active — the account may have changed. Request a new one below — it only takes a moment.',
    410,
    { href: '/login', label: 'Request a new link' },
  );

async function signInLanding(ctx: Ctx) {
  const token = ctx.params.token ?? '';
  const to = safeNext(ctx.url.searchParams.get('to'));
  // Opening the link does NOT use it — email scanners that pre-open links cannot burn it.
  const userId = await peekLogin(ctx.db, token);
  if (!userId) return LINK_GONE();
  // Already signed in as her on this device: straight to the page the email is about.
  if (ctx.session?.user.id === userId)
    return redirect(to || (await homeFor(ctx.db, userId, ctx.session.user.role)));
  return gate(
    'Sign in',
    html`<h1>Almost there</h1>
      <p class="gate-copy">Tap below to open your private portal on this device.</p>
      <form method="post" action="/sign-in/${token}${to ? `?to=${encodeURIComponent(to)}` : ''}"><button class="btn btn-ink">Open my portal</button></form>`,
  );
}

async function signInConsume(ctx: Ctx) {
  if (!(await rateLimit(ctx.db, `token-ip:${ctx.ip}`, 30, 900))) return TOO_MANY();
  const userId = await consumeLogin(ctx.db, ctx.params.token ?? '');
  if (!userId) return LINK_GONE();
  const user = await ctx.db.first<{ role: 'admin' | 'client' }>(
    'SELECT role FROM users WHERE id = ?',
    userId,
  );
  const to = safeNext(ctx.url.searchParams.get('to'));
  if (ctx.session) await destroySession(ctx.db, ctx.session.id);
  return redirect(to || (await homeFor(ctx.db, userId, user?.role ?? 'client')), {
    'set-cookie': await createSession(ctx, userId),
  });
}

// ── Invitation ────────────────────────────────────────────────────────────────
const INVITE_GONE = () =>
  messagePage(
    'This invitation is no longer active',
    'This invitation was withdrawn or replaced. Please reply to your invitation email and Leti will send you a new one.',
    410,
    { href: '/login', label: 'Go to sign in' },
  );

async function inviteLanding(ctx: Ctx) {
  const inv = await peekInvitation(ctx.db, ctx.params.token ?? '');
  if (!inv) return INVITE_GONE();
  return gate(
    'Your invitation',
    html`<h1>Welcome, ${firstName(inv.bride_name)}</h1>
      <p class="gate-copy">Leti has prepared a private space for your wedding. Tap below to open it on this device.</p>
      <form method="post" action="/invite/${ctx.params.token ?? ''}"><button class="btn btn-ink">Open my portal</button></form>
      <p class="gate-fine">This personal link keeps working — open it again any time, on any device.</p>`,
  );
}

async function inviteAccept(ctx: Ctx) {
  if (!(await rateLimit(ctx.db, `token-ip:${ctx.ip}`, 30, 900))) return TOO_MANY();
  const accepted = await acceptInvitation(ctx.db, ctx.params.token ?? '');
  if (!accepted) return INVITE_GONE();
  if (ctx.session) await destroySession(ctx.db, ctx.session.id);
  await audit({ db: ctx.db, session: null, ip: ctx.ip }, 'invite.accept', {
    weddingId: accepted.weddingId,
    targetId: accepted.userId,
  });
  return redirect('/my', { 'set-cookie': await createSession(ctx, accepted.userId) });
}

async function signOut(ctx: Ctx) {
  if (ctx.session) await destroySession(ctx.db, ctx.session.id);
  return redirect('/login', { 'set-cookie': clearCookie(ctx) });
}

// ── One-time admin setup ──────────────────────────────────────────────────────
// Creates Leti's admin account. Works only while NO admin exists AND the caller knows
// the SETUP_TOKEN secret. After the first admin is created this route is gone for good.
async function setupAvailable(ctx: Ctx) {
  if (!ctx.env.SETUP_TOKEN || ctx.env.SETUP_TOKEN.length < 24) return false;
  return !(await ctx.db.first(`SELECT 1 AS x FROM users WHERE role = 'admin' LIMIT 1`));
}

async function setup(ctx: Ctx) {
  if (!(await setupAvailable(ctx))) return notFound();
  let error = '';
  if (ctx.req.method === 'POST') {
    if (!(await rateLimit(ctx.db, `setup:${ctx.ip}`, 10, 900))) return TOO_MANY();
    const name = field(ctx.form, 'name', 80);
    const email = field(ctx.form, 'email', 160).toLowerCase();
    if (!(await safeEqual(field(ctx.form, 'token', 200), ctx.env.SETUP_TOKEN ?? '')))
      error = 'That setup code is not correct.';
    else if (name.length < 2 || !isEmail(email)) error = 'Enter your name and a valid email address.';
    else {
      const id = newId();
      // The NOT EXISTS guard makes this safe even if two setup requests race.
      const created = await ctx.db.first(
        `INSERT INTO users (id, email, name, role, status, created_at)
         SELECT ?, ?, ?, 'admin', 'active', ? WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin') RETURNING id`,
        id,
        email,
        name,
        now(),
      );
      if (!created) return notFound();
      await audit({ db: ctx.db, session: null, ip: ctx.ip }, 'admin.setup', { targetId: id });
      return redirect('/admin', { 'set-cookie': await createSession(ctx, id) });
    }
  }
  return gate(
    'Studio setup',
    html`<h1>Studio setup</h1>
      <p class="gate-copy">Create the studio owner account. This page works once and then disappears.</p>
      ${error ? html`<p class="flash flash-bad" role="alert">${error}</p>` : ''}
      <form method="post" action="/setup" class="stack">
        <label class="field"><span>Setup code</span><input name="token" autocomplete="off" value="${(ctx.url.searchParams.get('code') ?? field(ctx.form, 'token', 200)).slice(0, 200)}" required /></label>
        <label class="field"><span>Your name</span><input name="name" autocomplete="name" required /></label>
        <label class="field"><span>Your email</span><input type="email" name="email" autocomplete="email" required /></label>
        <button class="btn btn-ink">Create owner account</button>
      </form>`,
    error ? 422 : 200,
  );
}

export function registerPublic(r: Router) {
  r.get('/', 'public', (ctx) => redirect(ctx.session ? sessionHome(ctx.session.user) : '/login'));
  r.get('/login', 'public', loginPage);
  r.post('/login', 'public', loginSubmit);
  r.get('/sign-in/:token', 'public', signInLanding);
  r.post('/sign-in/:token', 'public', signInConsume);
  r.get('/invite/:token', 'public', inviteLanding);
  r.post('/invite/:token', 'public', inviteAccept);
  r.post('/sign-out', 'user', signOut);
  r.get('/setup', 'public', setup);
  r.post('/setup', 'public', setup);
  r.post('/webhooks/stripe', 'public', stripeWebhook);
  r.get('/preview', 'public', previewEnter);
  r.post('/preview/sign-in', 'public', previewSignIn);
  r.post('/preview/seed', 'public', previewSeed);
  r.post('/preview/reset', 'admin', previewReset);
}

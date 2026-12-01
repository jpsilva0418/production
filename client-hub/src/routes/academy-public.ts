// Leti Silva Academy — public routes:
//   /join            interest form (a lead) and "start checkout" (payments are off for now)
//   /learn/join/:t   a student's invitation: creates her account and signs her in
//   /u/:token        unsubscribe from automated Academy email (one tap, confirmed)
//   /webhooks/resend delivery status + inbound replies from Resend (signature-verified)

import {
  ensurePerson,
  handleResendEvent,
  personByEmail,
  sendTemplate,
  setStage,
  timeline,
  verifyResendSignature,
} from '../academy/crm';
import { noticeAdmins } from '../academy/model';
import { createSession, rateLimit } from '../auth';
import { sha256Hex } from '../crypto';
import { newId, now } from '../db';
import { html, type SafeHtml } from '../html';
import {
  type Ctx,
  field,
  isEmail,
  json,
  notFound,
  page,
  plainDocument,
  type Router,
  redirect,
} from '../http';

const origin = (ctx: Ctx) => ctx.env.PUBLIC_ORIGIN || ctx.url.origin;
const card = (title: string, body: SafeHtml, status = 200) =>
  page(
    plainDocument(
      title,
      html`<main class="gate-card">
        <p class="brand-name">Leti Silva</p>
        <p class="brand-tag">The Academy</p>
        ${body}
      </main>`,
    ),
    status,
  );

// ── Interest form ─────────────────────────────────────────────────────────────
function joinForm(error = '', v: Record<string, string> = {}) {
  return card(
    'Join the Academy',
    html`<h1>Join the Academy</h1>
      <p class="gate-copy">Leave your details and Leticia will be in touch personally.</p>
      ${error ? html`<p class="flash flash-bad" role="alert">${error}</p>` : ''}
      <form method="post" action="/join" class="stack">
        <label class="field"><span>Your name</span><input name="name" required maxlength="120" value="${v.name ?? ''}" autocomplete="name" /></label>
        <label class="field"><span>Email</span><input name="email" type="email" required maxlength="160" value="${v.email ?? ''}" autocomplete="email" /></label>
        <label class="field"><span>Phone (optional)</span><input name="phone" type="tel" maxlength="40" value="${v.phone ?? ''}" autocomplete="tel" /></label>
        <label class="field"><span>What are you interested in?</span><input name="interest" maxlength="200" value="${v.interest ?? ''}" /></label>
        <div class="btn-row">
          <button class="btn btn-ink" name="intent" value="inquiry">Send</button>
          <button class="btn btn-line" name="intent" value="checkout">Join now</button>
        </div>
      </form>`,
    error ? 422 : 200,
  );
}

async function join(ctx: Ctx) {
  if (ctx.req.method === 'GET') return joinForm();
  if (!(await rateLimit(ctx.db, `academy-join:${ctx.ip}`, 10, 3600)))
    return card('Please wait', html`<p>Too many tries — please try again a little later.</p>`, 429);
  const v = {
    name: field(ctx.form, 'name', 120),
    email: field(ctx.form, 'email', 160).toLowerCase(),
    phone: field(ctx.form, 'phone', 40),
    interest: field(ctx.form, 'interest', 200),
  };
  if (v.name.length < 2 || !isEmail(v.email)) return joinForm('Please enter your name and a valid email.', v);
  const checkout = field(ctx.form, 'intent', 20) === 'checkout';
  const before = await personByEmail(ctx.db, v.email);
  const person = await ensurePerson(ctx.db, { ...v, source: checkout ? 'Join now' : 'Interest form' });
  if (person.stage === 'lead' && checkout)
    await setStage(ctx.db, person, 'checkout', 'Started checkout on /join');
  else if (before)
    await timeline(
      ctx.db,
      person.id,
      'inquiry',
      checkout ? 'Started checkout again' : 'Inquired again',
      v.interest,
    );
  const fresh = (await personByEmail(ctx.db, v.email)) ?? person;
  ctx.defer(
    sendTemplate(ctx, origin(ctx), fresh, checkout ? 'checkout' : 'inquiry', {
      course: v.interest || 'the Academy',
    }),
  );
  ctx.defer(
    noticeAdmins(ctx, origin(ctx), {
      kind: 'academy_lead',
      title: `${checkout ? 'Checkout started' : 'New Academy inquiry'}: ${v.name}`,
      body: v.interest,
      href: `/academy/people/${fresh.id}`,
    }),
  );
  return card(
    'Thank you',
    html`<h1>Thank you, ${v.name.split(' ')[0]}</h1>
      <p class="gate-copy">${
        checkout
          ? 'Enrolment opens very soon. Leticia has your details and will send you everything you need to join.'
          : 'Leticia has your details and will be in touch personally.'
      }</p>`,
  );
}

// ── Student invitation ────────────────────────────────────────────────────────
async function joinInvite(ctx: Ctx) {
  const token = ctx.params.token ?? '';
  const inv = await ctx.db.first<{ id: string; email: string; name: string }>(
    `SELECT id, email, name FROM student_invitations WHERE token_hash = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?`,
    await sha256Hex(token),
    now(),
  );
  if (!inv)
    return card(
      'This invitation is no longer active',
      html`<h1>This invitation is no longer active</h1><p class="gate-copy">It may have been used already. If you have an account, sign in with your email.</p><a class="btn btn-ink" href="/login">Sign in</a>`,
      410,
    );
  if (ctx.req.method === 'GET')
    return card(
      'Welcome',
      html`<h1>Welcome, ${inv.name.split(' ')[0]}</h1><p class="gate-copy">Your Leti Silva Academy portal is ready.</p>
        <form method="post" action="/learn/join/${token}"><button class="btn btn-ink">Open my Academy</button></form>`,
    );
  if (!(await rateLimit(ctx.db, `token-ip:${ctx.ip}`, 30, 900)))
    return card('Please wait', html`<p>Please try again shortly.</p>`, 429);
  const claimed = await ctx.db.first(
    'UPDATE student_invitations SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL RETURNING id',
    now(),
    inv.id,
  );
  if (!claimed) return notFound();
  let user = await ctx.db.first<{ id: string; role: string }>(
    'SELECT id, role FROM users WHERE email = ?',
    inv.email,
  );
  if (user && user.role !== 'client')
    return card('Not available', html`<p>This email belongs to the studio account.</p>`, 403);
  if (!user) {
    user = { id: newId(), role: 'client' };
    await ctx.db.run(
      `INSERT INTO users (id, email, name, role, status, created_at) VALUES (?, ?, ?, 'client', 'active', ?)`,
      user.id,
      inv.email,
      inv.name,
      now(),
    );
  }
  await ctx.db.run(
    `INSERT INTO students (user_id, status, created_at, last_active_at) VALUES (?, 'active', ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET status = 'active'`,
    user.id,
    now(),
    now(),
  );
  const person = await ensurePerson(ctx.db, {
    email: inv.email,
    name: inv.name,
    userId: user.id,
    stage: 'active',
    source: 'Invitation',
  });
  await setStage(ctx.db, person, 'active', 'Accepted her invitation');
  await timeline(ctx.db, person.id, 'login', 'Opened her Academy for the first time');
  return redirect('/learn', { 'set-cookie': await createSession(ctx, user.id) });
}

// ── Unsubscribe ───────────────────────────────────────────────────────────────
async function unsubscribe(ctx: Ctx) {
  const token = ctx.params.token ?? '';
  const p = await ctx.db.first<{ id: string; stage: string; email: string }>(
    'SELECT id, stage, email FROM academy_people WHERE unsub_token = ?',
    token,
  );
  if (!p) return notFound();
  if (ctx.req.method === 'GET')
    return card(
      'Unsubscribe',
      html`<h1>Unsubscribe</h1><p class="gate-copy">Stop automated emails from the Leti Silva Academy to ${p.email}? You will still get messages about anything you have bought.</p>
        <form method="post" action="/u/${token}"><button class="btn btn-ink">Unsubscribe</button></form>`,
    );
  await ctx.db.run(
    `UPDATE academy_people SET stage = CASE WHEN stage = 'active' THEN stage ELSE 'optout' END, paused = 1, next_followup_at = NULL WHERE id = ?`,
    p.id,
  );
  await timeline(ctx.db, p.id, 'optout', 'Unsubscribed from automated email');
  return card(
    'Unsubscribed',
    html`<h1>You’re unsubscribed</h1><p class="gate-copy">You won’t receive automated emails from the Academy again.</p>`,
  );
}

// ── Resend webhook ────────────────────────────────────────────────────────────
async function resendWebhook(ctx: Ctx) {
  const secret = ctx.env.RESEND_WEBHOOK_SECRET ?? '';
  if (!secret) return json({ ok: false, reason: 'not-configured' }, 503);
  const body = await ctx.req.text();
  const ok = await verifyResendSignature(
    secret,
    ctx.req.headers.get('svix-id') ?? '',
    ctx.req.headers.get('svix-timestamp') ?? '',
    body,
    ctx.req.headers.get('svix-signature') ?? '',
  );
  if (!ok) return json({ ok: false }, 401);
  let evt: { type?: string; data?: Record<string, unknown> };
  try {
    evt = JSON.parse(body);
  } catch {
    return json({ ok: false }, 400);
  }
  const result = await handleResendEvent(ctx, evt, (title, b, href) =>
    noticeAdmins(ctx, origin(ctx), { kind: 'academy_email', title, body: b, href }),
  );
  return json({ ok: true, result });
}

export function registerAcademyPublic(r: Router) {
  r.get('/join', 'public', join);
  r.post('/join', 'public', join);
  r.get('/learn/join/:token', 'public', joinInvite);
  r.post('/learn/join/:token', 'public', joinInvite);
  r.get('/u/:token', 'public', unsubscribe);
  r.post('/u/:token', 'public', unsubscribe);
  r.post('/webhooks/resend', 'public', resendWebhook);
}

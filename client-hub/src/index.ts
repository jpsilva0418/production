// Leti Silva Beauty · The Bridal Atelier — Worker entry point.
//
// One dispatcher enforces access for every route before any handler runs:
//   public  → anyone (sign-in, invitation, webhook)
//   user    → any signed-in account
//   admin   → Leti only
//   client  → an invited bride only
// A signed-in user asking for a route that is not theirs gets the same "not found" page
// as a route that does not exist, so nothing about the other side is revealed.
import { loadSession } from './auth';
import { runCron } from './cron';
import { safeEqual } from './crypto';
import { d1, ensureMigrated } from './db';
import { type Env, readConfig } from './env';
import { fileStore } from './files';
import {
  type Ctx,
  json,
  messagePage,
  notFound,
  Router,
  redirect,
  rememberEmailCookie,
  rememberedEmail,
  secure,
  setAssetVersion,
} from './http';
import { registerAcademyAdmin } from './routes/academy-admin';
import { registerLearn } from './routes/academy-learn';
import { registerAcademyPublic } from './routes/academy-public';
import { registerAccount } from './routes/account';
import { registerAdmin } from './routes/admin';
import { registerCalendar } from './routes/calendar';
import { registerClient } from './routes/client';
import { registerExtras } from './routes/extras';
import { registerGuides } from './routes/guides';
import { registerInquiries } from './routes/inquiries';
import { registerLifecycle } from './routes/lifecycle';
import { registerMessages } from './routes/messages';
import { registerNotifications } from './routes/notifications';
import { registerPublic } from './routes/public';
import { recordTabs, registerRecords } from './routes/records';
import { registerTimeline, timelineTab } from './routes/timeline';

export { PortalStore } from './store';

const router = new Router();
registerPublic(router);
registerRecords(router);
registerTimeline(router);
registerAccount(router);
registerInquiries(router);
registerGuides(router);
registerMessages(router);
registerExtras(router);
registerLifecycle(router);
registerNotifications(router);
registerCalendar(router);
registerAdmin(router, { ...recordTabs, timeline: timelineTab });
registerClient(router);
registerAcademyPublic(router);
registerLearn(router);
registerAcademyAdmin(router);

async function handle(req: Request, env: Env, ectx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const cfg = readConfig(env);
  setAssetVersion(cfg.commit);

  if (url.protocol === 'http:' && cfg.env !== 'dev') {
    url.protocol = 'https:';
    return Response.redirect(url.toString(), 301);
  }
  if (url.pathname === '/healthz') {
    return json({
      ok: true,
      service: 'leti-bridal-portal',
      env: cfg.env,
      commit: cfg.commit,
      storage: cfg.fileBackend,
    });
  }
  if (!env.DB) return messagePage('Not configured', 'The portal database is not connected.', 503);

  const found = router.match(req.method, url.pathname);
  if (found === null) return notFound();
  if (found === 'wrong-method') return messagePage('Not allowed', 'That action is not available here.', 405);
  const { route, params } = found;

  await ensureMigrated(env.DB);
  const db = d1(env.DB);
  const ctx: Ctx = {
    req,
    env,
    cfg,
    url,
    db,
    files: fileStore(env, cfg),
    params,
    session: null,
    form: null,
    ip: req.headers.get('cf-connecting-ip') ?? '',
    defer: (p) => ectx.waitUntil(p.catch((err) => console.error('deferred task failed', err))),
  };
  ctx.session = await loadSession(ctx);

  // ── Who may reach this route ────────────────────────────────────────────────
  if (route.access !== 'public') {
    if (!ctx.session) {
      return req.method === 'GET'
        ? redirect('/login')
        : messagePage('Signed out', 'Please sign in again to continue.', 401, {
            href: '/login',
            label: 'Sign in',
          });
    }
    const u = ctx.session.user;
    if (route.access === 'student') {
      // Academy pages: only students with active access.
      if (u.role !== 'client' || !u.student) return notFound();
    } else if (route.access !== 'user' && u.role !== route.access) return notFound();
    // Bride pages: never for an Academy student (unless she is also a bride).
    if (route.access === 'client' && u.student && !u.bride) return notFound();
  }

  // ── State-changing requests ─────────────────────────────────────────────────
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const webhook = url.pathname.startsWith('/webhooks/');
    const origin = req.headers.get('origin');
    const crossSite = req.headers.get('sec-fetch-site') === 'cross-site';
    if (!webhook && ((origin && origin !== url.origin) || crossSite))
      return messagePage('Request blocked', 'That request did not come from the portal.', 403);
    const type = req.headers.get('content-type') ?? '';
    if (
      !webhook &&
      (type.includes('application/x-www-form-urlencoded') || type.includes('multipart/form-data'))
    ) {
      try {
        ctx.form = await req.formData();
      } catch {
        return messagePage('Request not understood', 'Please go back and try again.', 400);
      }
    }
    if (route.access !== 'public' && ctx.session) {
      const presented = ctx.form?.get('_csrf') ?? req.headers.get('x-csrf-token');
      if (typeof presented !== 'string' || !(await safeEqual(presented, ctx.session.csrf))) {
        return messagePage('Session check failed', 'Please go back, refresh the page and try again.', 403);
      }
    }
  }

  const res = await route.handler(ctx);
  const out = new Response(res.body, res);
  // Visible in the browser's network panel: how much database work this page needed.
  out.headers.set('server-timing', `db;dur=${db.stats.ms};desc="${db.stats.trips} trips"`);
  const renew = ctx.session?.renewCookie;
  if (renew && !out.headers.has('set-cookie')) out.headers.append('set-cookie', renew);
  // Remember who uses this phone, so the sign-in page can fill in their email next time.
  const me = ctx.session?.user.email;
  if (me && rememberedEmail(req) !== me)
    out.headers.append('set-cookie', rememberEmailCookie(me, url.protocol === 'https:'));
  return out;
}

export default {
  async fetch(req, env, ectx) {
    try {
      const res = await handle(req, env, ectx);
      const out = new Response(res.body, res);
      return secure(out, { framable: (out.headers.get('content-type') ?? '').startsWith('application/pdf') });
    } catch (err) {
      console.error('unhandled error', err);
      return secure(
        messagePage('Something went wrong', 'Nothing was changed. Please try again in a moment.', 500),
      );
    }
  },
  async scheduled(controller, env, ectx) {
    // Every 5 minutes; the daily housekeeping runs on the first tick after 14:00 UTC.
    const at = new Date(controller.scheduledTime);
    const daily = at.getUTCHours() === 14 && at.getUTCMinutes() < 5;
    ectx.waitUntil(runCron(env, daily).catch((err) => console.error('cron failed', err)));
  },
} satisfies ExportedHandler<Env>;

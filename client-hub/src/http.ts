import type { Db } from './db';
import type { Config, Env } from './env';
import type { FileStore } from './files';
import { html, type SafeHtml } from './html';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'client';
  /** When the profile photo last changed (null = no photo). */
  avatarAt?: string | null;
  /** Academy student with active access (0007). */
  student?: boolean;
  /** Has a wedding (a bride). */
  bride?: boolean;
}

export interface Session {
  id: string;
  csrf: string;
  /** Set when the session was just extended: send this cookie back to the browser. */
  renewCookie?: string;
  user: SessionUser;
  /** Unread counts for the top-bar icons. */
  badges?: { messages: number; alerts: number };
}

export interface Ctx {
  req: Request;
  env: Env;
  cfg: Config;
  url: URL;
  db: Db;
  files: FileStore;
  params: Record<string, string>;
  session: Session | null;
  form: FormData | null;
  ip: string;
  /** Run work after the response is sent (emails, bookkeeping). */
  defer(p: Promise<unknown>): void;
}

/** A context whose session is known to exist — what admin/client handlers receive. */
export type AuthedCtx = Ctx & { session: Session };

export type Access = 'public' | 'user' | 'admin' | 'client' | 'student';
export type Handler = (ctx: Ctx) => Promise<Response> | Response;

interface Route {
  method: string;
  parts: string[];
  access: Access;
  handler: Handler;
}

export class Router {
  private routes: Route[] = [];

  private add(method: string, path: string, access: Access, handler: Handler) {
    this.routes.push({ method, parts: path.split('/').filter(Boolean), access, handler });
  }
  get(path: string, access: Access, handler: Handler) {
    this.add('GET', path, access, handler);
  }
  post(path: string, access: Access, handler: Handler) {
    this.add('POST', path, access, handler);
  }
  /** Routes that need a session get an AuthedCtx: the dispatcher guarantees it. */
  admin(method: 'GET' | 'POST', path: string, handler: (ctx: AuthedCtx) => Promise<Response> | Response) {
    this.add(method, path, 'admin', handler as Handler);
  }
  /** Any signed-in account (Leti or a bride). */
  user(method: 'GET' | 'POST', path: string, handler: (ctx: AuthedCtx) => Promise<Response> | Response) {
    this.add(method, path, 'user', handler as Handler);
  }
  /** An Academy student with active access. */
  student(method: 'GET' | 'POST', path: string, handler: (ctx: AuthedCtx) => Promise<Response> | Response) {
    this.add(method, path, 'student', handler as Handler);
  }
  client(method: 'GET' | 'POST', path: string, handler: (ctx: AuthedCtx) => Promise<Response> | Response) {
    this.add(method, path, 'client', handler as Handler);
  }

  match(
    method: string,
    pathname: string,
  ): { route: Route; params: Record<string, string> } | 'wrong-method' | null {
    const segs = pathname.split('/').filter(Boolean);
    let pathMatched = false;
    for (const route of this.routes) {
      if (route.parts.length !== segs.length) continue;
      const params: Record<string, string> = {};
      let ok = true;
      for (let i = 0; i < segs.length; i++) {
        const part = route.parts[i] as string;
        const seg = segs[i] as string;
        if (part.startsWith(':')) {
          try {
            params[part.slice(1)] = decodeURIComponent(seg);
          } catch {
            ok = false;
          }
        } else if (part !== seg) ok = false;
        if (!ok) break;
      }
      if (!ok) continue;
      if (route.method === method || (method === 'HEAD' && route.method === 'GET')) return { route, params };
      pathMatched = true;
    }
    return pathMatched ? 'wrong-method' : null;
  }
}

// ── Responses ─────────────────────────────────────────────────────────────────
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-src 'self'",
  // Pay buttons post here, then continue to Stripe's hosted checkout page.
  "form-action 'self' https://checkout.stripe.com",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

export function secure(res: Response, opts: { framable?: boolean } = {}): Response {
  const h = res.headers;
  if (!h.has('content-security-policy')) {
    h.set('content-security-policy', opts.framable ? "default-src 'none'; frame-ancestors 'self'" : CSP);
  }
  h.set('x-frame-options', opts.framable ? 'SAMEORIGIN' : 'DENY');
  h.set('x-content-type-options', 'nosniff');
  // same-origin (not no-referrer): browsers send `Origin: null` on form posts under
  // no-referrer, which would defeat the same-origin check on every POST. Links still
  // never leak to other sites.
  h.set('referrer-policy', 'same-origin');
  h.set('x-robots-tag', 'noindex, nofollow, noarchive');
  h.set('strict-transport-security', 'max-age=31536000');
  h.set('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  h.set('cross-origin-opener-policy', 'same-origin');
  if (!h.has('cache-control')) h.set('cache-control', 'no-store');
  return res;
}

export const page = (body: SafeHtml, status = 200, headers: Record<string, string> = {}) =>
  new Response(`<!doctype html>${body.value}`, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', ...headers },
  });

export const redirect = (to: string, headers: Record<string, string> = {}) =>
  new Response(null, { status: 303, headers: { location: to, ...headers } });

export const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// ── Request helpers ───────────────────────────────────────────────────────────
export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

/** Trimmed, length-capped string field. Missing fields read as ''. */
export function field(form: FormData | null, name: string, max = 500): string {
  const v = form?.get(name);
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

export const isEmail = (s: string) =>
  s.length <= 160 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/.test(s);

/** Minimal standalone page (errors, sign-in) that needs no session. */
/** Changes on every deploy, so phones always fetch the newest styles. */
export let ASSET_VERSION = 'dev';
export const setAssetVersion = (v: string) => {
  ASSET_VERSION = v;
};

export function plainDocument(title: string, body: SafeHtml): SafeHtml {
  return html`<html lang="en">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      <meta name="robots" content="noindex, nofollow" />
      <meta name="theme-color" content="#231c17" />
      <title>${title} · The Bridal Atelier</title>
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      <link rel="stylesheet" href="/css/atelier.css?v=${ASSET_VERSION}" />
    </head>
    <body class="gate">
      ${body}
    </body>
  </html>`;
}

export function messagePage(
  title: string,
  message: string,
  status = 200,
  link = { href: '/', label: 'Return to the portal' },
) {
  return page(
    plainDocument(
      title,
      html`<main class="gate-card">
        <p class="brand-name">Leti Silva</p>
        <p class="brand-tag">The Bridal Atelier</p>
        <h1>${title}</h1>
        <p class="gate-copy">${message}</p>
        <a class="btn btn-ink" href="${link.href}">${link.label}</a>
      </main>`,
    ),
    status,
  );
}

export const notFound = () =>
  messagePage('Page not found', 'This page does not exist, or it is not part of your private portal.', 404);

/** The sign-in page remembers the last email used on this device (nothing else). */
export const REMEMBER_COOKIE = 'atelier_email';
export const rememberEmailCookie = (email: string, secure: boolean) =>
  `${REMEMBER_COOKIE}=${encodeURIComponent(email)}; Path=/; HttpOnly;${secure ? ' Secure;' : ''} SameSite=Lax; Max-Age=${400 * 86400}`;
export const rememberedEmail = (req: Request) => {
  try {
    const v = decodeURIComponent(readCookie(req, REMEMBER_COOKIE) ?? '');
    return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(v) && v.length <= 160 ? v : '';
  } catch {
    return '';
  }
};

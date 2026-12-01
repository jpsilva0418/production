import type { CookieOptions } from '@supabase/ssr';

/** Session cookies are never readable from page scripts: this app talks to Supabase only
 *  on the server, so an XSS bug can never lift a live session token. */
export function hardenSessionCookie(options: CookieOptions = {}): CookieOptions {
  return {
    ...options,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: options.path ?? '/',
  };
}

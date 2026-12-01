import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { supabaseConfig } from './config';
import { hardenSessionCookie } from './cookies';

/** Supabase client acting as the signed-in user: RLS decides everything it can see. */
export async function db() {
  const cookieStore = await cookies(); // forces dynamic rendering: never cached across users
  const config = supabaseConfig();
  if (!config) return null;
  return createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(list) {
        try {
          for (const { name, value, options } of list) cookieStore.set(name, value, hardenSessionCookie(options));
        } catch {
          // Server Components cannot write cookies; src/proxy.ts refreshes the session.
        }
      },
    },
  });
}

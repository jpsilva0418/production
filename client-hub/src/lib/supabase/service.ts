import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { supabaseConfig } from './config';

/**
 * Bypasses RLS. Exactly one use: sending an invitation email (auth.admin.inviteUserByEmail),
 * and only after requireAdmin() has confirmed the caller is JP. Never used for reads.
 */
export function serviceClient() {
  const config = supabaseConfig();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!config || !key) return null;
  return createClient(config.url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

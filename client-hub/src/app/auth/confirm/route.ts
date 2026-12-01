import type { EmailOtpType } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { safePath } from '@/lib/safe-path';
import { db } from '@/lib/supabase/server';

/**
 * Token-hash links (invitations and magic links opened on any device). Requires the
 * Supabase email templates to point here — see README "Supabase setup".
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type') as EmailOtpType | null;
  const allowed: EmailOtpType[] = ['email', 'magiclink', 'invite'];
  const next = safePath(searchParams.get('next')) ?? '/';
  const supabase = await db();
  if (tokenHash && type && allowed.includes(type) && supabase) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (!error) return NextResponse.redirect(`${origin}${next}`);
  }
  return NextResponse.redirect(`${origin}/login?error=link`);
}

import { NextResponse } from 'next/server';
import { safePath } from '@/lib/safe-path';
import { db } from '@/lib/supabase/server';

/** Magic link opened in the same browser that requested it (PKCE code exchange). */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = safePath(searchParams.get('next')) ?? '/';
  const supabase = await db();
  if (code && supabase && !(await supabase.auth.exchangeCodeForSession(code)).error) {
    return NextResponse.redirect(`${origin}${next}`);
  }
  return NextResponse.redirect(`${origin}/login?error=link`);
}

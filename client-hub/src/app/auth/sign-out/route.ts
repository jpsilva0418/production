import { NextResponse } from 'next/server';
import { db } from '@/lib/supabase/server';

/** POST only, so another site cannot sign people out with a link or image. */
export async function POST(request: Request) {
  const supabase = await db();
  if (supabase) await supabase.auth.signOut();
  return NextResponse.redirect(new URL('/login', request.url), { status: 303 });
}

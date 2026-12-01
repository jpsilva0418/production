'use server';
import { redirect } from 'next/navigation';
import { siteUrl } from '@/lib/auth';
import { safePath } from '@/lib/safe-path';
import { db } from '@/lib/supabase/server';

export async function sendLink(formData: FormData) {
  const email = String(formData.get('email') ?? '').trim().toLowerCase().slice(0, 160);
  const next = safePath(String(formData.get('next') ?? '')) ?? '/';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) redirect('/login?error=email');
  const supabase = await db();
  if (supabase) {
    // shouldCreateUser:false — there is no public sign-up; only invited people can get in.
    // The page says the same thing either way, so nobody can probe who is a client.
    await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: `${siteUrl()}/auth/callback?next=${encodeURIComponent(next)}` },
    });
  }
  redirect('/login?sent=1');
}

import 'server-only';
import { redirect } from 'next/navigation';
import { db } from './supabase/server';

export type Me = {
  supabase: NonNullable<Awaited<ReturnType<typeof db>>>;
  userId: string;
  email: string;
  name: string;
  role: 'admin' | 'client';
};

/** The signed-in user, verified with Supabase (never trusted from the cookie alone). */
export async function getMe(): Promise<Me | null> {
  const supabase = await db();
  if (!supabase) return null;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase.from('profiles').select('full_name, role, email').eq('id', user.id).single();
  return {
    supabase,
    userId: user.id,
    email: profile?.email ?? user.email ?? '',
    name: profile?.full_name ?? '',
    role: profile?.role === 'admin' ? 'admin' : 'client',
  };
}

export async function requireAdmin(): Promise<Me> {
  const me = await getMe();
  if (!me) redirect('/login');
  if (me.role !== 'admin') redirect('/portal');
  return me;
}

export async function requireClient(): Promise<Me> {
  const me = await getMe();
  if (!me) redirect('/login');
  if (me.role === 'admin') redirect('/admin');
  return me;
}

export const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '');

import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { supabaseConfig } from '@/lib/supabase/config';

export default async function Home() {
  if (!supabaseConfig()) {
    return (
      <main className="min-h-dvh grid place-items-center p-6 text-center">
        <div className="card max-w-md p-8">
          <h1 className="text-xl font-extrabold">Client Hub is not connected yet</h1>
          <p className="mt-2 text-graphite">Set the Supabase environment variables (see .env.example).</p>
        </div>
      </main>
    );
  }
  const me = await getMe();
  if (!me) redirect('/login');
  redirect(me.role === 'admin' ? '/admin' : '/portal');
}

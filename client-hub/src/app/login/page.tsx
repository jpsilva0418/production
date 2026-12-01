import { Logo } from '@/components/ui';
import { sendLink } from './actions';

export const metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  return (
    <main className="min-h-dvh grid place-items-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        <div className="card p-7">
          {sp.sent ? (
            <>
              <h1 className="text-xl font-extrabold tracking-tight">Check your email</h1>
              <p className="mt-2 text-graphite">
                If that address has an account, a sign-in link is on its way. It works once and expires soon.
              </p>
              <a className="btn btn-ghost mt-6 w-full" href="/login">
                Use a different email
              </a>
            </>
          ) : (
            <form action={sendLink} className="space-y-4">
              <h1 className="text-xl font-extrabold tracking-tight">Client Hub</h1>
              <p className="text-graphite text-sm">Sign in with the email JP Silva Digital invited. No password needed.</p>
              {sp.error === 'email' && <p className="text-red-t text-sm">Enter a valid email address.</p>}
              {sp.error === 'link' && <p className="text-red-t text-sm">That link expired or was already used. Request a new one.</p>}
              <input type="hidden" name="next" value={sp.next ?? ''} />
              <label className="field">
                <span>Email</span>
                <input name="email" type="email" autoComplete="email" required autoFocus />
              </label>
              <button className="btn btn-primary w-full">Email me a sign-in link</button>
            </form>
          )}
        </div>
        <p className="mt-6 text-center text-xs text-graphite">Private portal for JP Silva Digital clients.</p>
      </div>
    </main>
  );
}

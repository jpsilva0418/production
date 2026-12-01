import Link from 'next/link';
import { REQUEST_STATUS, STAGES, stageLabel } from '@/lib/format';
import { NavLinks } from './nav';

export function Logo({ sub = 'Client Hub' }: { sub?: string }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="grid size-9 place-items-center rounded-xl bg-accent text-sm font-extrabold text-white">JP</span>
      <span className="leading-tight">
        <span className="block font-extrabold tracking-tight">JP Silva Digital</span>
        <span className="block text-xs font-semibold text-graphite">{sub}</span>
      </span>
    </span>
  );
}

export function PageHeader({ title, sub, action }: { title: string; sub?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h1>
        {sub && <p className="mt-1 text-graphite">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl bg-panel px-4 py-5 text-center text-sm text-graphite">{children}</p>;
}

export function Stat({ label, value, href }: { label: string; value: React.ReactNode; href?: string }) {
  const body = (
    <>
      <p className="label">{label}</p>
      <p className="mt-1 text-2xl font-extrabold tracking-tight">{value}</p>
    </>
  );
  return href ? (
    <Link href={href} className="card block p-5 hover:border-accent">
      {body}
    </Link>
  ) : (
    <div className="card p-5">{body}</div>
  );
}

export function StatusPill({ status }: { status: string }) {
  const [label, cls] = REQUEST_STATUS[status] ?? [status, 'bg-panel text-graphite'];
  return <span className={`pill ${cls}`}>{label}</span>;
}

export function Pill({ children, tone = 'blue' }: { children: React.ReactNode; tone?: 'blue' | 'green' | 'amber' | 'red' | 'gray' }) {
  const cls = {
    blue: 'bg-blue-soft text-accent-dk',
    green: 'bg-green-soft text-green-t',
    amber: 'bg-amber-soft text-amber-t',
    red: 'bg-red-soft text-red-t',
    gray: 'bg-panel text-graphite',
  }[tone];
  return <span className={`pill ${cls}`}>{children}</span>;
}

/** Project progress: Proposal → Contract → In build → Review → Live → Care plan. */
export function StageTrack({ stage }: { stage: string }) {
  const steps = STAGES.filter(([k]) => k !== 'closed');
  const at = steps.findIndex(([k]) => k === stage);
  return (
    <div>
      <ol className="flex gap-1" aria-label={`Stage: ${stageLabel(stage)}`}>
        {steps.map(([k], i) => (
          <li key={k} className={`h-1.5 flex-1 rounded-full ${i <= at ? 'bg-accent' : 'bg-rule'}`} aria-current={i === at ? 'step' : undefined} />
        ))}
      </ol>
      <p className="mt-1.5 text-xs font-semibold text-graphite">{stageLabel(stage)}</p>
    </div>
  );
}

export function Shell({ nav, sub, name, children }: { nav: [string, string][]; sub: string; name: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-rule bg-paper/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link href="/" aria-label="Home">
            <Logo sub={sub} />
          </Link>
          <form action="/auth/sign-out" method="post" className="flex items-center gap-3">
            <span className="hidden text-sm text-graphite sm:inline">{name}</span>
            <button className="btn btn-ghost btn-sm">Sign out</button>
          </form>
        </div>
        <NavLinks nav={nav} />
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
    </div>
  );
}

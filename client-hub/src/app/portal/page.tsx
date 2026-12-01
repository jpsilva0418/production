import Link from 'next/link';
import { Empty, PageHeader, Section, StageTrack, StatusPill } from '@/components/ui';
import { requireClient } from '@/lib/auth';
import { firstName } from '@/lib/names';
import { shortDate, usd } from '@/lib/format';

export const metadata = { title: 'Home' };

export default async function PortalHome() {
  const me = await requireClient();
  const s = me.supabase;
  const [{ data: clients }, { data: projects }, { data: toSign }, { data: due }, { data: requests }] = await Promise.all([
    s.from('clients').select('id, business_name').order('business_name'),
    s.from('projects').select('*').neq('stage', 'closed').order('created_at'),
    s.from('agreements').select('id, title').eq('status', 'sent'),
    s.from('billing_items').select('id, label, amount_cents, due_on').eq('status', 'due'),
    s.from('requests').select('id, title, status').in('status', ['new', 'in_progress', 'waiting', 'quoted']).order('created_at', { ascending: false }).limit(5),
  ]);
  const quotes = (requests ?? []).filter((r) => r.status === 'quoted');
  if (!clients?.length) {
    return (
      <div className="card mx-auto max-w-lg p-8 text-center">
        <h1 className="text-xl font-extrabold">Welcome!</h1>
        <p className="mt-2 text-graphite">Your account isn’t linked to a business yet. JP will set this up — reply to your invitation email if you think this is a mistake.</p>
      </div>
    );
  }
  return (
    <>
      <PageHeader
        title={`Hi${me.name ? `, ${firstName(me.name)}` : ''} 👋`}
        sub={clients.map((c) => c.business_name).join(' · ')}
        action={<Link className="btn btn-primary" href="/portal/requests/new">Request a change</Link>}
      />

      {(toSign?.length || quotes.length || due?.length) ? (
        <div className="mb-6 space-y-2">
          {toSign?.map((a) => (
            <Link key={a.id} href={`/portal/agreements/${a.id}`} className="card flex items-center justify-between gap-3 border-accent p-4">
              <span><strong>Ready to sign:</strong> {a.title}</span><span className="btn btn-primary btn-sm">Review & sign</span>
            </Link>
          ))}
          {quotes.map((r) => (
            <Link key={r.id} href={`/portal/requests/${r.id}`} className="card flex items-center justify-between gap-3 p-4">
              <span><strong>Quote to approve:</strong> {r.title}</span><span className="btn btn-ghost btn-sm">View quote</span>
            </Link>
          ))}
          {due?.map((b) => (
            <Link key={b.id} href="/portal/billing" className="card flex items-center justify-between gap-3 p-4">
              <span><strong>Payment due:</strong> {b.label}{b.due_on && ` · ${shortDate(b.due_on)}`}</span><span className="font-bold">{usd(b.amount_cents)}</span>
            </Link>
          ))}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Section title="Your projects">
          {projects?.length ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {projects.map((p) => (
                <article key={p.id} className="rounded-2xl border border-rule p-4">
                  <h3 className="font-bold">{p.name}</h3>
                  {p.summary && <p className="mt-1 text-sm text-graphite">{p.summary}</p>}
                  <div className="mt-3"><StageTrack stage={p.stage} /></div>
                  {p.launch_date && <p className="mt-2 text-sm">Launch: <strong>{shortDate(p.launch_date)}</strong></p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {p.live_url && <a className="btn btn-primary btn-sm" href={p.live_url} target="_blank" rel="noopener noreferrer">Visit your site ↗</a>}
                    {p.preview_url && <a className="btn btn-ghost btn-sm" href={p.preview_url} target="_blank" rel="noopener noreferrer">See the preview ↗</a>}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <Empty>Your first project will show up here.</Empty>
          )}
        </Section>
        <Section title="Open requests" action={<Link className="link text-sm" href="/portal/requests">All</Link>}>
          {requests?.length ? (
            <ul className="divide-y divide-rule">
              {requests.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 py-2.5">
                  <Link href={`/portal/requests/${r.id}`} className="truncate font-semibold">{r.title}</Link>
                  <StatusPill status={r.status} />
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Need something changed? Tap “Request a change”.</Empty>
          )}
        </Section>
      </div>
      <PortfolioStrip clientIds={clients.map((c) => c.id)} />
    </>
  );
}

async function PortfolioStrip({ clientIds }: { clientIds: string[] }) {
  const me = await requireClient();
  const { data } = await me.supabase
    .from('projects')
    .select('id, name, live_url, launch_date, kind')
    .in('client_id', clientIds)
    .eq('in_portfolio', true)
    .in('stage', ['live', 'care', 'closed']);
  if (!data?.length) return null;
  return (
    <section className="mt-6">
      <Section title="Your portfolio — work we’ve delivered">
        <ul className="grid gap-3 sm:grid-cols-3">
          {data.map((p) => (
            <li key={p.id} className="rounded-2xl bg-panel p-4">
              <p className="label">{p.kind}</p>
              <p className="font-bold">{p.name}</p>
              {p.launch_date && <p className="text-sm text-graphite">Launched {shortDate(p.launch_date)}</p>}
              {p.live_url && <a className="link text-sm" href={p.live_url} target="_blank" rel="noopener noreferrer">Open ↗</a>}
            </li>
          ))}
        </ul>
      </Section>
    </section>
  );
}

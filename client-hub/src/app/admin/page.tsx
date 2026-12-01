import Link from 'next/link';
import { Empty, PageHeader, Section, Stat, StatusPill } from '@/components/ui';
import { requireAdmin } from '@/lib/auth';
import { shortDate, usd } from '@/lib/format';

export const metadata = { title: 'Dashboard' };

export default async function Dashboard() {
  const { supabase } = await requireAdmin();
  const [clients, requests, inquiries, unsigned, due, signed] = await Promise.all([
    supabase.from('clients').select('id', { count: 'exact', head: true }).eq('status', 'active'),
    supabase
      .from('requests')
      .select('id, title, status, created_at, clients(business_name)')
      .in('status', ['new', 'in_progress', 'waiting', 'quoted'])
      .order('created_at', { ascending: false })
      .limit(8),
    supabase.from('inquiries').select('id, name, business, services, created_at').eq('status', 'new').order('created_at', { ascending: false }).limit(5),
    supabase.from('agreements').select('id', { count: 'exact', head: true }).eq('status', 'sent'),
    supabase.from('billing_items').select('amount_cents').eq('status', 'due'),
    supabase.from('agreements').select('monthly_cents').eq('status', 'signed'),
  ]);
  const dueTotal = (due.data ?? []).reduce((n, r) => n + Number(r.amount_cents), 0);
  const mrr = (signed.data ?? []).reduce((n, r) => n + Number(r.monthly_cents), 0);
  return (
    <>
      <PageHeader title="Dashboard" sub="Everything that needs you, in one place." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Active clients" value={clients.count ?? 0} href="/admin/clients" />
        <Stat label="Open requests" value={requests.data?.length ?? 0} href="/admin/requests" />
        <Stat label="New inquiries" value={inquiries.data?.length ?? 0} href="/admin/inquiries" />
        <Stat label="Awaiting signature" value={unsigned.count ?? 0} href="/admin/agreements" />
        <Stat label="Monthly recurring" value={usd(mrr)} href="/admin/billing" />
      </div>
      <p className="mt-3 text-sm text-graphite">
        Outstanding invoices: <strong className="text-ink">{usd(dueTotal)}</strong>
      </p>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Section title="Open requests" action={<Link className="link text-sm" href="/admin/requests">All</Link>}>
          {requests.data?.length ? (
            <ul className="divide-y divide-rule">
              {requests.data.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 py-3">
                  <Link href={`/admin/requests/${r.id}`} className="min-w-0">
                    <p className="truncate font-semibold">{r.title}</p>
                    <p className="text-sm text-graphite">
                      {(r.clients as unknown as { business_name: string } | null)?.business_name} · {shortDate(r.created_at)}
                    </p>
                  </Link>
                  <StatusPill status={r.status} />
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No open requests.</Empty>
          )}
        </Section>
        <Section title="New inquiries" action={<Link className="link text-sm" href="/admin/inquiries">All</Link>}>
          {inquiries.data?.length ? (
            <ul className="divide-y divide-rule">
              {inquiries.data.map((q) => (
                <li key={q.id} className="py-3">
                  <Link href="/admin/inquiries" className="font-semibold">
                    {q.business || q.name}
                  </Link>
                  <p className="text-sm text-graphite">
                    {q.services || 'No services listed'} · {shortDate(q.created_at)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No new inquiries.</Empty>
          )}
        </Section>
      </div>
    </>
  );
}

import Link from 'next/link';
import { Empty, PageHeader, Section, StatusPill } from '@/components/ui';
import { requireAdmin } from '@/lib/auth';
import { REQUEST_KINDS, shortDate } from '@/lib/format';

export const metadata = { title: 'Requests' };

export default async function Requests({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const { supabase } = await requireAdmin();
  const { all } = await searchParams;
  let q = supabase.from('requests').select('id, title, kind, status, priority, created_at, clients(business_name)').order('created_at', { ascending: false }).limit(200);
  if (!all) q = q.in('status', ['new', 'in_progress', 'waiting', 'quoted']);
  const { data } = await q;
  return (
    <>
      <PageHeader
        title="Requests"
        sub="Change requests, questions and quotes from every client."
        action={<Link className="btn btn-ghost btn-sm" href={all ? '/admin/requests' : '/admin/requests?all=1'}>{all ? 'Open only' : 'Show all'}</Link>}
      />
      <Section title={all ? 'All requests' : 'Open requests'}>
        {data?.length ? (
          <table className="list">
            <thead><tr><th>Request</th><th>Client</th><th>Type</th><th>Status</th></tr></thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link className="link" href={`/admin/requests/${r.id}`}>{r.title}</Link>
                    {r.priority === 'urgent' && <span className="ml-2 pill bg-red-soft text-red-t">Urgent</span>}
                    <div className="text-xs text-graphite">{shortDate(r.created_at)}</div>
                  </td>
                  <td>{(r.clients as unknown as { business_name: string } | null)?.business_name}</td>
                  <td className="text-graphite">{REQUEST_KINDS[r.kind] ?? r.kind}</td>
                  <td><StatusPill status={r.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty>Nothing open. Nice.</Empty>
        )}
      </Section>
    </>
  );
}

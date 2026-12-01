import Link from 'next/link';
import { Empty, PageHeader, Section, StatusPill } from '@/components/ui';
import { requireClient } from '@/lib/auth';
import { REQUEST_KINDS, shortDate } from '@/lib/format';

export const metadata = { title: 'Requests' };

export default async function ClientRequests() {
  const me = await requireClient();
  const { data } = await me.supabase.from('requests').select('id, title, kind, status, created_at').order('created_at', { ascending: false });
  return (
    <>
      <PageHeader
        title="Requests"
        sub="Changes, fixes, new content and questions — all in one place."
        action={<Link className="btn btn-primary" href="/portal/requests/new">New request</Link>}
      />
      <Section title="Your requests">
        {data?.length ? (
          <ul className="divide-y divide-rule">
            {data.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-3">
                <Link href={`/portal/requests/${r.id}`} className="min-w-0">
                  <p className="truncate font-semibold">{r.title}</p>
                  <p className="text-sm text-graphite">{REQUEST_KINDS[r.kind] ?? r.kind} · {shortDate(r.created_at)}</p>
                </Link>
                <StatusPill status={r.status} />
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No requests yet.</Empty>
        )}
      </Section>
    </>
  );
}

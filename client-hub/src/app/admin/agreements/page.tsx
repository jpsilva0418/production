import Link from 'next/link';
import { Empty, PageHeader, Pill, Section } from '@/components/ui';
import { requireAdmin } from '@/lib/auth';
import { shortDate, usd } from '@/lib/format';

export const metadata = { title: 'Contracts' };
const TONE = { draft: 'gray', sent: 'amber', signed: 'green', void: 'red' } as const;

export default async function Agreements() {
  const { supabase } = await requireAdmin();
  const { data } = await supabase
    .from('agreements')
    .select('id, title, status, total_cents, monthly_cents, created_at, sent_at, signed_at, clients(id, business_name)')
    .order('created_at', { ascending: false })
    .limit(200);
  return (
    <>
      <PageHeader title="Contracts" sub="Build one from a client’s page (New contract) or by converting an inquiry." />
      <Section title="All contracts">
        {data?.length ? (
          <table className="list">
            <thead><tr><th>Client</th><th>Contract</th><th>Amount</th><th>Status</th></tr></thead>
            <tbody>
              {data.map((a) => {
                const c = a.clients as unknown as { id: string; business_name: string };
                return (
                  <tr key={a.id}>
                    <td><Link className="link" href={`/admin/clients/${c.id}`}>{c.business_name}</Link></td>
                    <td>
                      <Link className="link" href={`/admin/agreements/${a.id}`}>{a.title}</Link>
                      <div className="text-xs text-graphite">
                        {a.signed_at ? `Signed ${shortDate(a.signed_at)}` : a.sent_at ? `Sent ${shortDate(a.sent_at)}` : `Draft · ${shortDate(a.created_at)}`}
                      </div>
                    </td>
                    <td>{usd(a.total_cents)}{Number(a.monthly_cents) > 0 && <span className="text-graphite"> + {usd(a.monthly_cents)}/mo</span>}</td>
                    <td><Pill tone={TONE[a.status as keyof typeof TONE]}>{a.status}</Pill></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <Empty>No contracts yet.</Empty>
        )}
      </Section>
    </>
  );
}

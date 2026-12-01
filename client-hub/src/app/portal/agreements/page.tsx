import Link from 'next/link';
import { Empty, PageHeader, Pill, Section } from '@/components/ui';
import { requireClient } from '@/lib/auth';
import { shortDate, usd } from '@/lib/format';

export const metadata = { title: 'Contracts' };

export default async function ClientAgreements() {
  const me = await requireClient();
  const { data } = await me.supabase.from('agreements').select('id, title, status, total_cents, monthly_cents, sent_at, signed_at').order('sent_at', { ascending: false });
  return (
    <>
      <PageHeader title="Contracts" sub="Your agreements with JP Silva Digital." />
      <Section title="Your contracts">
        {data?.length ? (
          <ul className="divide-y divide-rule">
            {data.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-3">
                <Link href={`/portal/agreements/${a.id}`} className="min-w-0">
                  <p className="font-semibold">{a.title}</p>
                  <p className="text-sm text-graphite">
                    {usd(a.total_cents)}{Number(a.monthly_cents) > 0 && ` + ${usd(a.monthly_cents)}/mo`} · {a.signed_at ? `Signed ${shortDate(a.signed_at)}` : `Sent ${shortDate(a.sent_at)}`}
                  </p>
                </Link>
                <Pill tone={a.status === 'signed' ? 'green' : a.status === 'sent' ? 'amber' : 'gray'}>{a.status === 'sent' ? 'To sign' : a.status}</Pill>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No contracts yet.</Empty>
        )}
      </Section>
    </>
  );
}

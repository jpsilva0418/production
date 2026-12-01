import { Empty, PageHeader, Pill, Section } from '@/components/ui';
import { requireClient } from '@/lib/auth';
import { shortDate, usd } from '@/lib/format';

export const metadata = { title: 'Billing' };

export default async function ClientBilling() {
  const me = await requireClient();
  const { data } = await me.supabase.from('billing_items').select('*').order('created_at', { ascending: false });
  const due = (data ?? []).filter((b) => b.status === 'due');
  const total = due.reduce((n, b) => n + Number(b.amount_cents), 0);
  return (
    <>
      <PageHeader title="Billing" sub="What’s due and what you’ve paid." />
      {due.length > 0 && (
        <div className="card mb-6 p-5">
          <p className="label">Due now</p>
          <p className="mt-1 text-3xl font-extrabold">{usd(total)}</p>
          <p className="mt-2 text-sm text-graphite">Online card payment is coming soon. For now, pay by Zelle or as arranged with JP — we’ll mark it paid here.</p>
        </div>
      )}
      <Section title="Invoices">
        {data?.length ? (
          <table className="list">
            <thead><tr><th>Item</th><th>Amount</th><th>Status</th></tr></thead>
            <tbody>
              {data.map((b) => (
                <tr key={b.id}>
                  <td>{b.label}<div className="text-xs text-graphite">{b.status === 'paid' ? `Paid ${shortDate(b.paid_at)}` : b.due_on ? `Due ${shortDate(b.due_on)}` : ''}</div></td>
                  <td className="font-semibold">{usd(b.amount_cents)}</td>
                  <td><Pill tone={b.status === 'paid' ? 'green' : b.status === 'due' ? 'amber' : 'gray'}>{b.status}</Pill></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty>Nothing yet.</Empty>
        )}
      </Section>
    </>
  );
}

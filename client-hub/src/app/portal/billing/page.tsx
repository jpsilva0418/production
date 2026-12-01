import { Empty, PageHeader, Pill, Section } from '@/components/ui';
import { requireClient } from '@/lib/auth';
import { shortDate, usd } from '@/lib/format';
import { stripeReady } from '@/lib/stripe';
import { payBill } from '../actions';

export const metadata = { title: 'Billing' };

export default async function ClientBilling({ searchParams }: { searchParams: Promise<{ pay?: string }> }) {
  const me = await requireClient();
  const { pay } = await searchParams;
  const canPay = stripeReady();
  const { data } = await me.supabase.from('billing_items').select('*').order('created_at', { ascending: false });
  const due = (data ?? []).filter((b) => b.status === 'due');
  const total = due.reduce((n, b) => n + Number(b.amount_cents), 0);
  return (
    <>
      <PageHeader title="Billing" sub="What’s due and what you’ve paid." />
      {pay === 'thanks' && <p className="mb-4 rounded-xl bg-green-soft px-4 py-3 text-green-t">Thank you! Your payment is processing — it will show as paid here in a moment.</p>}
      {pay === 'unavailable' && <p className="mb-4 rounded-xl bg-amber-soft px-4 py-3 text-amber-t">Online payment isn’t available right now. Please pay as arranged with JP.</p>}
      {due.length > 0 && (
        <div className="card mb-6 p-5">
          <p className="label">Due now</p>
          <p className="mt-1 text-3xl font-extrabold">{usd(total)}</p>
          <p className="mt-2 text-sm text-graphite">{canPay ? 'Pay each invoice securely by card below (handled by Stripe), or by Zelle as arranged with JP.' : 'Pay by Zelle or as arranged with JP — we’ll mark it paid here.'}</p>
        </div>
      )}
      <Section title="Invoices">
        {data?.length ? (
          <table className="list">
            <thead><tr><th>Item</th><th>Amount</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.map((b) => (
                <tr key={b.id}>
                  <td>{b.label}<div className="text-xs text-graphite">{b.status === 'paid' ? `Paid ${shortDate(b.paid_at)}` : b.due_on ? `Due ${shortDate(b.due_on)}` : ''}</div></td>
                  <td className="font-semibold">{usd(b.amount_cents)}</td>
                  <td><Pill tone={b.status === 'paid' ? 'green' : b.status === 'due' ? 'amber' : 'gray'}>{b.status}</Pill></td>
                  <td className="text-right">
                    {canPay && b.status === 'due' && (
                      <form action={payBill}><input type="hidden" name="id" value={b.id} /><button className="btn btn-primary btn-sm">Pay {usd(b.amount_cents)}</button></form>
                    )}
                  </td>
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

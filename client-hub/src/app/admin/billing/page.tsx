import Link from 'next/link';
import { Empty, PageHeader, Pill, Section, Stat } from '@/components/ui';
import { requireAdmin } from '@/lib/auth';
import { shortDate, usd } from '@/lib/format';
import { setBillStatus } from '../actions';

export const metadata = { title: 'Billing' };

export default async function Billing() {
  const { supabase } = await requireAdmin();
  const { data } = await supabase.from('billing_items').select('*, clients(id, business_name)').order('created_at', { ascending: false }).limit(300);
  const rows = data ?? [];
  const sum = (s: string) => rows.filter((b) => b.status === s).reduce((n, b) => n + Number(b.amount_cents), 0);
  const month = new Date().toISOString().slice(0, 7);
  const paidThisMonth = rows.filter((b) => b.status === 'paid' && String(b.paid_at).startsWith(month)).reduce((n, b) => n + Number(b.amount_cents), 0);
  return (
    <>
      <PageHeader title="Billing" sub="Deposits, final payments, change orders and monthly plans. Card payments are coming; for now, mark paid by hand." />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Due now" value={usd(sum('due'))} />
        <Stat label="Scheduled" value={usd(sum('scheduled'))} />
        <Stat label="Paid this month" value={usd(paidThisMonth)} />
      </div>
      <Section title="All invoices">
        {rows.length ? (
          <table className="list">
            <thead><tr><th>Client</th><th>Item</th><th>Amount</th><th>Status</th><th /></tr></thead>
            <tbody>
              {rows.map((b) => {
                const c = b.clients as { id: string; business_name: string } | null;
                return (
                  <tr key={b.id}>
                    <td>{c ? <Link className="link" href={`/admin/clients/${c.id}`}>{c.business_name}</Link> : '—'}</td>
                    <td>{b.label}<div className="text-xs text-graphite">{b.status === 'paid' ? `Paid ${shortDate(b.paid_at)}` : b.due_on ? `Due ${shortDate(b.due_on)}` : ''}</div></td>
                    <td className="font-semibold">{usd(b.amount_cents)}</td>
                    <td><Pill tone={b.status === 'paid' ? 'green' : b.status === 'due' ? 'amber' : 'gray'}>{b.status}</Pill></td>
                    <td className="text-right">
                      {b.status === 'due' && (
                        <form action={setBillStatus} className="flex justify-end gap-1.5">
                          <input type="hidden" name="id" value={b.id} /><input type="hidden" name="status" value="paid" />
                          <select name="method" className="input !min-h-9 !w-28 !py-1 text-sm" aria-label="Paid by">
                            <option>Zelle</option><option>Card</option><option>Cash</option><option>Check</option><option>Venmo</option>
                          </select>
                          <button className="btn btn-ghost btn-sm">Mark paid</button>
                        </form>
                      )}
                      {b.status === 'scheduled' && (
                        <form action={setBillStatus}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="status" value="due" /><button className="btn btn-ghost btn-sm">Send now</button></form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <Empty>No invoices yet.</Empty>
        )}
      </Section>
    </>
  );
}

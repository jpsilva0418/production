import Link from 'next/link';
import { Empty, PageHeader, Pill, Section } from '@/components/ui';
import { requireAdmin } from '@/lib/auth';
import { shortDate } from '@/lib/format';
import { addInquiry, convertInquiry, setInquiryStatus } from '../actions';

export const metadata = { title: 'Inquiries' };
const TONE = { new: 'blue', contacted: 'amber', converted: 'green', closed: 'gray' } as const;

export default async function Inquiries() {
  const { supabase } = await requireAdmin();
  const { data } = await supabase.from('inquiries').select('*').order('created_at', { ascending: false }).limit(200);
  return (
    <>
      <PageHeader title="Inquiries" sub="Leads from jpsilvadigital.com or added by hand. Convert one to start its contract." />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Section title="All inquiries">
          {data?.length ? (
            <ul className="divide-y divide-rule">
              {data.map((q) => (
                <li key={q.id} className="py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-bold">
                        {q.business || q.name} <Pill tone={TONE[q.status as keyof typeof TONE] ?? 'gray'}>{q.status}</Pill>
                      </p>
                      <p className="text-sm text-graphite">
                        {[q.name, q.email, q.phone].filter(Boolean).join(' · ')} · {shortDate(q.created_at)}
                      </p>
                      {q.services && <p className="mt-1 text-sm">Wants: {q.services}</p>}
                      {q.budget && <p className="text-sm">Budget: {q.budget}</p>}
                      {q.message && <p className="mt-1 whitespace-pre-line text-sm text-graphite">{q.message}</p>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {q.status === 'converted' && q.client_id ? (
                        <Link className="btn btn-ghost btn-sm" href={`/admin/clients/${q.client_id}`}>
                          Open client
                        </Link>
                      ) : (
                        <>
                          <form action={convertInquiry}>
                            <input type="hidden" name="id" value={q.id} />
                            <button className="btn btn-primary btn-sm">Convert → contract</button>
                          </form>
                          <form action={setInquiryStatus}>
                            <input type="hidden" name="id" value={q.id} />
                            <input type="hidden" name="status" value={q.status === 'new' ? 'contacted' : 'closed'} />
                            <button className="btn btn-ghost btn-sm">{q.status === 'new' ? 'Mark contacted' : 'Close'}</button>
                          </form>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No inquiries yet.</Empty>
          )}
        </Section>
        <Section title="Add an inquiry">
          <form action={addInquiry} className="space-y-3">
            <label className="field"><span>Name</span><input name="name" required /></label>
            <label className="field"><span>Business</span><input name="business" /></label>
            <label className="field"><span>Email</span><input name="email" type="email" /></label>
            <label className="field"><span>Phone</span><input name="phone" type="tel" /></label>
            <label className="field"><span>What they want</span><input name="services" placeholder="Website, ads…" /></label>
            <label className="field"><span>Budget</span><input name="budget" /></label>
            <label className="field"><span>Message / notes</span><textarea name="message" /></label>
            <button className="btn btn-primary w-full">Add inquiry</button>
          </form>
        </Section>
      </div>
    </>
  );
}

import Link from 'next/link';
import { Empty, PageHeader, Pill, Section } from '@/components/ui';
import { requireAdmin } from '@/lib/auth';
import { createClient } from '../actions';

export const metadata = { title: 'Clients' };

export default async function Clients({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { supabase } = await requireAdmin();
  const { q } = await searchParams;
  let query = supabase.from('clients').select('id, business_name, contact_name, contact_email, status, projects(stage)').order('business_name');
  if (q) query = query.ilike('business_name', `%${q.replace(/[%_,()]/g, '')}%`);
  const { data } = await query;
  return (
    <>
      <PageHeader title="Clients" sub="Every business you work with." />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Section
          title="All clients"
          action={
            <form className="w-48">
              <input className="input" name="q" defaultValue={q} placeholder="Search…" aria-label="Search clients" />
            </form>
          }
        >
          {data?.length ? (
            <table className="list">
              <thead>
                <tr><th>Business</th><th>Contact</th><th>Projects</th><th>Status</th></tr>
              </thead>
              <tbody>
                {data.map((c) => (
                  <tr key={c.id}>
                    <td><Link className="link" href={`/admin/clients/${c.id}`}>{c.business_name}</Link></td>
                    <td className="text-graphite">{c.contact_name || c.contact_email || '—'}</td>
                    <td>{(c.projects as unknown[] | null)?.length ?? 0}</td>
                    <td><Pill tone={c.status === 'active' ? 'green' : 'gray'}>{c.status}</Pill></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty>{q ? 'No match.' : 'No clients yet — add one, or convert an inquiry.'}</Empty>
          )}
        </Section>
        <Section title="New client">
          <form action={createClient} className="space-y-3">
            <label className="field"><span>Business name</span><input name="business_name" required /></label>
            <label className="field"><span>Contact name</span><input name="contact_name" /></label>
            <label className="field"><span>Contact email</span><input name="contact_email" type="email" /></label>
            <label className="field"><span>Phone</span><input name="phone" type="tel" /></label>
            <label className="field"><span>Industry</span><input name="industry" placeholder="Salon, construction…" /></label>
            <button className="btn btn-primary w-full">Create client</button>
          </form>
        </Section>
      </div>
    </>
  );
}

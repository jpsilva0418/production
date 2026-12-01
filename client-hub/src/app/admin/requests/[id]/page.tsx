import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Thread } from '@/components/thread';
import { PageHeader, Section, StatusPill } from '@/components/ui';
import { requireAdmin } from '@/lib/auth';
import { REQUEST_KINDS, REQUEST_STATUS, shortDate, usd } from '@/lib/format';
import { adminComment, updateRequest } from '../../actions';

export const metadata = { title: 'Request' };

export default async function RequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const me = await requireAdmin();
  const { id } = await params;
  const { error } = await searchParams;
  const { data: r } = await me.supabase.from('requests').select('*, clients(id, business_name), projects(name)').eq('id', id).maybeSingle();
  if (!r) notFound();
  const { data: comments } = await me.supabase.from('request_comments').select('id, author_id, body, created_at').eq('request_id', id).order('created_at');
  const ids = [...new Set((comments ?? []).map((c) => c.author_id).filter(Boolean) as string[])];
  const { data: people } = ids.length ? await me.supabase.from('profiles').select('id, full_name, email').in('id', ids) : { data: [] };
  const names = Object.fromEntries((people ?? []).map((p) => [p.id, p.full_name || p.email]));
  const client = r.clients as { id: string; business_name: string };
  return (
    <>
      <PageHeader
        title={r.title}
        sub={<><Link className="link" href={`/admin/clients/${client.id}`}>{client.business_name}</Link> · {REQUEST_KINDS[r.kind]} · {shortDate(r.created_at)}</>}
        action={<StatusPill status={r.status} />}
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Section title="Conversation">
          {r.details && <p className="mb-5 whitespace-pre-line rounded-2xl border border-rule p-4">{r.details}</p>}
          <Thread comments={comments ?? []} people={names} meId={me.userId} />
          <form action={adminComment} className="mt-5 space-y-2">
            <input type="hidden" name="request_id" value={id} />
            <textarea className="input" name="body" required placeholder="Reply to the client…" aria-label="Reply" />
            <button className="btn btn-primary">Send reply</button>
          </form>
        </Section>
        <Section title="Status & quote">
          <form action={updateRequest} className="space-y-3">
            <input type="hidden" name="id" value={id} />
            <label className="field"><span>Status</span>
              <select name="status" defaultValue={r.status}>
                {Object.entries(REQUEST_STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label className="field"><span>Quote (needed for “Quote to approve”)</span>
              <input name="quote" inputMode="decimal" defaultValue={r.quote_cents ? Number(r.quote_cents) / 100 : ''} placeholder="$" />
            </label>
            {error === 'quote' && <p className="text-sm text-red-t">Enter the quote amount.</p>}
            <p className="text-xs text-graphite">Outside the agreed scope? Set a quote — the client approves it in their portal and it is billed automatically.</p>
            <button className="btn btn-primary w-full">Update</button>
          </form>
          {r.quote_cents && <p className="mt-4 text-sm">Current quote: <strong>{usd(r.quote_cents)}</strong></p>}
          {r.projects && <p className="mt-2 text-sm text-graphite">Project: {(r.projects as { name: string }).name}</p>}
        </Section>
      </div>
    </>
  );
}

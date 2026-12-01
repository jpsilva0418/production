import { notFound } from 'next/navigation';
import { Thread } from '@/components/thread';
import { PageHeader, Section, StatusPill } from '@/components/ui';
import { requireClient } from '@/lib/auth';
import { REQUEST_KINDS, shortDate, usd } from '@/lib/format';
import { answerQuote, clientComment } from '../../actions';

export const metadata = { title: 'Request' };

export default async function ClientRequest({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string }> }) {
  const me = await requireClient();
  const { id } = await params;
  const { sent } = await searchParams;
  const { data: r } = await me.supabase.from('requests').select('*').eq('id', id).maybeSingle();
  if (!r) notFound();
  const { data: comments } = await me.supabase.from('request_comments').select('id, author_id, body, created_at').eq('request_id', id).order('created_at');
  const names: Record<string, string> = {};
  for (const c of comments ?? []) if (c.author_id && c.author_id !== me.userId) names[c.author_id] = 'JP Silva Digital';
  return (
    <>
      <PageHeader title={r.title} sub={`${REQUEST_KINDS[r.kind] ?? r.kind} · ${shortDate(r.created_at)}`} action={<StatusPill status={r.status} />} />
      {sent && <p className="mb-4 rounded-xl bg-green-soft px-4 py-3 text-green-t">Got it — JP will reply here.</p>}
      {r.status === 'quoted' && r.quote_cents && (
        <div className="card mb-6 border-accent p-5">
          <p className="label">Quote</p>
          <p className="mt-1 text-3xl font-extrabold">{usd(r.quote_cents)}</p>
          <p className="mt-1 text-sm text-graphite">Approving it counts as your written OK under your agreement, and adds it to your billing.</p>
          <div className="mt-4 flex gap-2">
            <form action={answerQuote}><input type="hidden" name="request_id" value={id} /><input type="hidden" name="accept" value="yes" /><button className="btn btn-primary">Approve quote</button></form>
            <form action={answerQuote}><input type="hidden" name="request_id" value={id} /><input type="hidden" name="accept" value="no" /><button className="btn btn-ghost">Decline</button></form>
          </div>
        </div>
      )}
      <div className="max-w-3xl">
        <Section title="Conversation">
          {r.details && <p className="mb-5 whitespace-pre-line rounded-2xl border border-rule p-4">{r.details}</p>}
          <Thread comments={comments ?? []} people={names} meId={me.userId} />
          {!['done', 'declined'].includes(r.status) && (
            <form action={clientComment} className="mt-5 space-y-2">
              <input type="hidden" name="request_id" value={id} />
              <textarea className="input" name="body" required placeholder="Write a message…" aria-label="Message" />
              <button className="btn btn-primary">Send</button>
            </form>
          )}
        </Section>
      </div>
    </>
  );
}

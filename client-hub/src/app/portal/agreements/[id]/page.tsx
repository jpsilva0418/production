import { notFound } from 'next/navigation';
import { PageHeader, Pill, Section } from '@/components/ui';
import { requireClient } from '@/lib/auth';
import { shortDate, usd } from '@/lib/format';
import { signAgreement } from '../../actions';

export const metadata = { title: 'Contract' };

export default async function ClientAgreement({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireClient();
  const { id } = await params;
  const sp = await searchParams;
  const { data: a } = await me.supabase.from('agreements').select('*').eq('id', id).maybeSingle();
  if (!a) notFound();
  return (
    <>
      <PageHeader
        title={a.title}
        sub={`${usd(a.total_cents)}${Number(a.monthly_cents) > 0 ? ` + ${usd(a.monthly_cents)}/month` : ''} · issued ${shortDate(a.issued_on)}`}
        action={<Pill tone={a.status === 'signed' ? 'green' : a.status === 'sent' ? 'amber' : 'gray'}>{a.status === 'sent' ? 'Waiting for your signature' : a.status}</Pill>}
      />
      {sp.signed && <p className="mb-4 rounded-xl bg-green-soft px-4 py-3 text-green-t">Signed — thank you! Your deposit invoice is now in Billing.</p>}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Section title="Agreement">
          <pre className="whitespace-pre-wrap font-sans text-[0.95rem] leading-relaxed">{a.body}</pre>
        </Section>
        <aside className="lg:sticky lg:top-32 lg:self-start">
          {a.status === 'sent' ? (
            <Section title="Sign">
              <form action={signAgreement} className="space-y-3">
                <input type="hidden" name="id" value={id} />
                {sp.error === 'agree' && <p className="text-sm text-red-t">Tick the box to confirm you agree.</p>}
                {sp.error === 'sign' && <p className="text-sm text-red-t">That didn’t go through. Type your full name and try again.</p>}
                <label className="field"><span>Type your full legal name</span><input name="name" required minLength={2} autoComplete="name" /></label>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name="agree" className="mt-1" />
                  <span>I have read this agreement and agree to its terms. Typing my name is my electronic signature.</span>
                </label>
                <button className="btn btn-primary w-full">Sign agreement</button>
                <p className="text-xs text-graphite">We record your name, email, the time and your device’s network address with this exact version of the document.</p>
              </form>
            </Section>
          ) : a.status === 'signed' ? (
            <Section title="Signed">
              <p className="text-sm">{a.signer_name}<br /><span className="text-graphite">{new Date(a.signed_at).toLocaleString('en-US')}</span></p>
              <p className="mt-3 break-all font-mono text-[0.7rem] text-graphite">Document fingerprint: {a.body_sha256}</p>
            </Section>
          ) : (
            <Section title="No longer active"><p className="text-sm text-graphite">This contract was replaced or cancelled.</p></Section>
          )}
        </aside>
      </div>
    </>
  );
}

'use server';
import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireClient } from '@/lib/auth';
import { after } from 'next/server';
import { adminEmail, businessName, sendEmail } from '@/lib/email';
import { text, usd } from '@/lib/format';

const uuid = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(s)) throw new Error('Invalid id');
  return s;
};
const KINDS = ['change', 'fix', 'content', 'new', 'question'] as const;

/** A client files a request. RLS checks membership, created_by and that status/quote are
 *  untouched; the composite foreign key keeps the project inside their own business. */
export async function createRequest(fd: FormData) {
  const me = await requireClient();
  const clientId = uuid(fd.get('client_id'));
  const title = text(fd, 'title', 200);
  if (!title) redirect('/portal/requests/new?error=title');
  const kind = (KINDS as readonly string[]).includes(String(fd.get('kind'))) ? String(fd.get('kind')) : 'change';
  const { data, error } = await me.supabase
    .from('requests')
    .insert({
      client_id: clientId,
      project_id: fd.get('project_id') ? uuid(fd.get('project_id')) : null,
      title,
      details: text(fd, 'details', 5000),
      kind,
      priority: fd.get('urgent') === 'on' ? 'urgent' : 'normal',
      created_by: me.userId,
    })
    .select('id')
    .single();
  if (error || !data) redirect('/portal/requests/new?error=save');
  const biz = await businessName(me.supabase, clientId);
  const urgent = fd.get('urgent') === 'on';
  after(() => sendEmail(adminEmail(), `${urgent ? 'URGENT — ' : ''}New request from ${biz}: ${title}`, [text(fd, 'details', 600) || '(no details)'], `/admin/requests/${data.id}`));
  redirect(`/portal/requests/${data.id}?sent=1`);
}

export async function clientComment(fd: FormData) {
  const me = await requireClient();
  const id = uuid(fd.get('request_id'));
  const body = text(fd, 'body', 5000);
  const { data: r } = await me.supabase.from('requests').select('client_id, title').eq('id', id).maybeSingle();
  if (r && body) {
    await me.supabase.from('request_comments').insert({ request_id: id, client_id: r.client_id, author_id: me.userId, body });
    const biz = await businessName(me.supabase, r.client_id);
    after(() => sendEmail(adminEmail(), `${biz} replied: ${r.title}`, [body.slice(0, 600)], `/admin/requests/${id}`));
  }
  revalidatePath(`/portal/requests/${id}`);
}

export async function answerQuote(fd: FormData) {
  const me = await requireClient();
  const id = uuid(fd.get('request_id'));
  const accept = fd.get('accept') === 'yes';
  const { data: r } = await me.supabase.from('requests').select('client_id, title, quote_cents').eq('id', id).maybeSingle();
  const { error } = await me.supabase.rpc('answer_quote', { p_request: id, p_accept: accept });
  if (r && !error) {
    const biz = await businessName(me.supabase, r.client_id);
    after(() => sendEmail(adminEmail(), `${biz} ${accept ? 'APPROVED' : 'declined'} a quote: ${r.title}`, [`Quote: ${usd(r.quote_cents)}`], `/admin/requests/${id}`));
  }
  revalidatePath(`/portal/requests/${id}`);
  revalidatePath('/portal');
}

/** Typed e-signature. The database function checks membership and status and records the
 *  evidence itself; the browser supplies only the typed name. */
export async function signAgreement(fd: FormData) {
  const me = await requireClient();
  const id = uuid(fd.get('id'));
  if (fd.get('agree') !== 'on') redirect(`/portal/agreements/${id}?error=agree`);
  const h = await headers();
  const ip = (h.get('x-forwarded-for') ?? '').split(',')[0]?.trim() ?? '';
  const { error } = await me.supabase.rpc('sign_agreement', {
    p_agreement: id,
    p_name: text(fd, 'name', 200),
    p_ip: ip,
    p_agent: h.get('user-agent') ?? '',
  });
  if (error) redirect(`/portal/agreements/${id}?error=sign`);
  const { data: a } = await me.supabase.from('agreements').select('client_id, title, deposit_cents').eq('id', id).maybeSingle();
  if (a) {
    const biz = await businessName(me.supabase, a.client_id);
    after(() => sendEmail(adminEmail(), `Signed: ${biz} — ${a.title}`, [`${text(fd, 'name', 200)} signed the agreement. The deposit (${usd(a.deposit_cents)}) is now due.`], `/admin/agreements/${id}`));
    after(() => sendEmail(me.email, `You signed your ${a.title}`, ['Thank you! A copy is always available in your portal.', Number(a.deposit_cents) > 0 ? `Your deposit of ${usd(a.deposit_cents)} is now in Billing.` : ''].filter(Boolean), `/portal/agreements/${id}`));
  }
  redirect(`/portal/agreements/${id}?signed=1`);
}

/**
 * Starts Stripe Checkout for one due bill. The bill is read under the client's own RLS, so
 * nobody can pay (or even see) another business's invoice. Returning from Checkout marks
 * nothing paid — only the signature-verified webhook does.
 */
export async function payBill(fd: FormData) {
  const me = await requireClient();
  const id = uuid(fd.get('id'));
  const { stripe } = await import('@/lib/stripe');
  const { siteUrl } = await import('@/lib/auth');
  const s = stripe();
  if (!s) redirect('/portal/billing?pay=unavailable');
  const { data: b } = await me.supabase.from('billing_items').select('id, label, amount_cents, status, client_id').eq('id', id).maybeSingle();
  if (!b || b.status !== 'due') redirect('/portal/billing');
  const session = await s.checkout.sessions.create(
    {
      mode: 'payment',
      customer_email: me.email || undefined,
      client_reference_id: b.client_id,
      line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: Number(b.amount_cents), product_data: { name: b.label } } }],
      metadata: { bill_id: b.id },
      payment_intent_data: { metadata: { bill_id: b.id }, description: `JP Silva Digital — ${b.label}` },
      success_url: `${siteUrl()}/portal/billing?pay=thanks`,
      cancel_url: `${siteUrl()}/portal/billing`,
    },
    { idempotencyKey: `bill:${b.id}:${Math.floor(Date.now() / 600000)}` },
  );
  if (!session.url) redirect('/portal/billing?pay=unavailable');
  redirect(session.url);
}

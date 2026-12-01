'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { renderAgreement, totals } from '@/lib/agreement';
import { requireAdmin, type Me } from '@/lib/auth';
import { type AgreementConfig, buildInput, type CatalogItem, type CatalogPackage, normalizeConfig, settle, sha256Hex } from '@/lib/builder';
import { parseMoney } from '@/lib/format';
import { after } from 'next/server';
import { memberEmails, sendEmail } from '@/lib/email';
import { log } from '@/lib/log';

const uuid = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(s)) throw new Error('Invalid id');
  return s;
};
const today = () => new Date().toISOString().slice(0, 10);

async function load(me: Me, id: string) {
  const [{ data: a }, { data: pkgs }, { data: items }] = await Promise.all([
    me.supabase.from('agreements').select('*, clients(business_name, contact_name)').eq('id', id).single(),
    me.supabase.from('catalog_packages').select('*'),
    me.supabase.from('catalog_items').select('*'),
  ]);
  if (!a) throw new Error('Agreement not found');
  return { a, pkgs: (pkgs ?? []) as CatalogPackage[], items: (items ?? []) as CatalogItem[] };
}

function who(a: { clients: unknown }) {
  const c = a.clients as { business_name: string; contact_name: string };
  return { clientName: c.contact_name || c.business_name, businessName: c.business_name, issuedOn: today() };
}

export async function saveAgreement(fd: FormData) {
  const me = await requireAdmin();
  const id = uuid(fd.get('id'));
  const { a, pkgs, items } = await load(me, id);
  if (a.status !== 'draft') redirect(`/admin/agreements/${id}`);
  const prev = normalizeConfig(a.config);
  const grid = String(fd.get('grid') ?? '');
  const packages = [
    ...fd.getAll('pkg').map(String),
    ...(grid ? [grid] : []),
  ].filter((k) => pkgs.some((p) => p.key === k));
  const ticked = new Set(fd.getAll('item').map(String));
  for (const [k, v] of fd.entries()) if (k.startsWith('choice_') && v) ticked.add(String(v));
  const prices: Record<string, number> = {};
  const packagePrices: AgreementConfig['packagePrices'] = {};
  for (const [k, v] of fd.entries()) {
    const cents = parseMoney(v);
    if (cents === null) continue;
    if (k.startsWith('price_')) prices[k.slice(6)] = cents;
    if (k.startsWith('setup_')) (packagePrices[k.slice(6)] ??= {}).setup = cents;
    if (k.startsWith('monthly_')) (packagePrices[k.slice(8)] ??= {}).monthly = cents;
  }
  const pct = Number(fd.get('deposit'));
  const rounds = Number(fd.get('rounds'));
  const draft: AgreementConfig = {
    ...prev,
    packages,
    items: [...ticked].filter((k) => items.some((i) => i.key === k)),
    prices,
    packagePrices,
    custom: String(fd.get('custom') ?? '').split('\n').map((s) => s.trim().slice(0, 400)).filter(Boolean).slice(0, 30),
    depositPercent: Number.isFinite(pct) ? Math.min(100, Math.max(0, Math.round(pct))) : 50,
    hourlyRateCents: parseMoney(fd.get('rate')) ?? 6000,
    revisionRounds: Number.isInteger(rounds) ? Math.min(6, Math.max(0, rounds)) : 2,
    totalOverrideCents: parseMoney(fd.get('total_override')),
    monthlyOverrideCents: parseMoney(fd.get('monthly_override')),
    minAdMetaCents: parseMoney(fd.get('ad_meta')),
    minAdGoogleCents: parseMoney(fd.get('ad_google')),
  };
  const { cfg, applied } = settle(draft, pkgs, items);
  const { input } = buildInput(cfg, pkgs, items, who(a));
  const t = totals(input);
  const projectId = fd.get('project_id') ? uuid(fd.get('project_id')) : a.project_id;
  await me.supabase
    .from('agreements')
    .update({ config: cfg, project_id: projectId, total_cents: t.total, deposit_cents: t.deposit, monthly_cents: t.monthly, title: renderAgreement(input).title })
    .eq('id', id);
  redirect(`/admin/agreements/${id}?saved=1${applied.length ? `&bundled=${applied.join(',')}` : ''}`);
}

export async function sendAgreement(fd: FormData) {
  const me = await requireAdmin();
  const id = uuid(fd.get('id'));
  const { a, pkgs, items } = await load(me, id);
  if (a.status !== 'draft') redirect(`/admin/agreements/${id}`);
  const { input, problems } = buildInput(normalizeConfig(a.config), pkgs, items, who(a));
  if (problems.length) redirect(`/admin/agreements/${id}?error=problems`);
  const { title, text } = renderAgreement(input);
  const t = totals(input);
  const { error } = await me.supabase
    .from('agreements')
    .update({
      status: 'sent', title, body: text, body_sha256: await sha256Hex(text), sent_at: new Date().toISOString(), issued_on: input.issuedOn,
      total_cents: t.total, deposit_cents: t.deposit, monthly_cents: t.monthly,
    })
    .eq('id', id)
    .eq('status', 'draft');
  if (error) redirect(`/admin/agreements/${id}?error=send`);
  // Invoices are scheduled now and become visible as they fall due: the deposit on signing
  // (database function), the final payment and first month when JP sends them.
  const bills = [];
  if (t.deposit > 0)
    bills.push({ label: t.depositPercent >= 100 ? 'Payment in full' : `Deposit (${t.depositPercent}%)`, amount_cents: t.deposit, kind: 'deposit' });
  if (t.final > 0) bills.push({ label: `Final payment (${100 - t.depositPercent}%) — before launch`, amount_cents: t.final, kind: 'final' });
  if (t.monthly > 0) bills.push({ label: 'Monthly services — first month', amount_cents: t.monthly, kind: 'retainer' });
  if (bills.length)
    await me.supabase.from('billing_items').insert(bills.map((b) => ({ ...b, client_id: a.client_id, project_id: a.project_id, agreement_id: id, status: 'scheduled' })));
  await me.supabase.from('projects').update({ stage: 'contract', updated_at: new Date().toISOString() }).eq('id', a.project_id).eq('stage', 'proposal');
  await log(me, a.client_id, 'agreement.sent', { agreement: id, total: t.total, monthly: t.monthly }, true);
  const to = await memberEmails(me.supabase, a.client_id);
  after(() => sendEmail(to, `Your ${title} is ready to sign`, ['JP Silva Digital sent your agreement. Read it and sign in your portal — it takes about a minute.'], `/portal/agreements/${id}`));
  revalidatePath(`/admin/clients/${a.client_id}`);
  redirect(`/admin/agreements/${id}?sent=1`);
}

export async function voidAgreement(fd: FormData) {
  const me = await requireAdmin();
  const id = uuid(fd.get('id'));
  const { data: a } = await me.supabase.from('agreements').select('client_id, status').eq('id', id).single();
  if (!a) redirect('/admin/agreements');
  if (a.status === 'draft') {
    await me.supabase.from('agreements').delete().eq('id', id);
    redirect(`/admin/clients/${a.client_id}`);
  }
  await me.supabase.from('agreements').update({ status: 'void' }).eq('id', id);
  await me.supabase.from('billing_items').update({ status: 'void' }).eq('agreement_id', id).eq('status', 'scheduled');
  await log(me, a.client_id, 'agreement.void', { agreement: id }, true);
  redirect(`/admin/agreements/${id}`);
}

/** A sent contract is frozen; changes go out as a new version built from a copy. */
export async function newVersion(fd: FormData) {
  const me = await requireAdmin();
  const id = uuid(fd.get('id'));
  const { data: a } = await me.supabase.from('agreements').select('client_id, project_id, config').eq('id', id).single();
  if (!a) redirect('/admin/agreements');
  const { data } = await me.supabase.from('agreements').insert({ client_id: a.client_id, project_id: a.project_id, config: a.config }).select('id').single();
  redirect(`/admin/agreements/${data?.id ?? id}`);
}

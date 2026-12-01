'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin, siteUrl } from '@/lib/auth';
import { parseMoney, text } from '@/lib/format';
import { after } from 'next/server';
import { sendEmail, memberEmails } from '@/lib/email';
import { usd } from '@/lib/format';
import { log } from '@/lib/log';
import { serviceClient } from '@/lib/supabase/service';

const uuid = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(s)) throw new Error('Invalid id');
  return s;
};
const oneOf = <T extends string>(v: FormDataEntryValue | null, allowed: readonly T[], fallback: T): T =>
  (allowed as readonly string[]).includes(String(v)) ? (String(v) as T) : fallback;

// ── Inquiries ────────────────────────────────────────────────────────────────
export async function addInquiry(fd: FormData) {
  const me = await requireAdmin();
  await me.supabase.from('inquiries').insert({
    name: text(fd, 'name', 200),
    email: text(fd, 'email', 160).toLowerCase(),
    phone: text(fd, 'phone', 40),
    business: text(fd, 'business', 200),
    services: text(fd, 'services', 300),
    budget: text(fd, 'budget', 100),
    message: text(fd, 'message', 3000),
    source: 'manual',
  });
  revalidatePath('/admin/inquiries');
}

export async function setInquiryStatus(fd: FormData) {
  const me = await requireAdmin();
  await me.supabase
    .from('inquiries')
    .update({ status: oneOf(fd.get('status'), ['new', 'contacted', 'closed'] as const, 'new') })
    .eq('id', uuid(fd.get('id')));
  revalidatePath('/admin/inquiries');
}

/** Lead → client + first project, then straight to building the contract. */
export async function convertInquiry(fd: FormData) {
  const me = await requireAdmin();
  const id = uuid(fd.get('id'));
  const { data: q } = await me.supabase.from('inquiries').select('*').eq('id', id).single();
  if (!q) throw new Error('Inquiry not found');
  const { data: client, error } = await me.supabase
    .from('clients')
    .insert({
      business_name: q.business || q.name || 'New client',
      contact_name: q.name,
      contact_email: q.email,
      phone: q.phone,
      website_url: q.website_url,
    })
    .select('id')
    .single();
  if (error || !client) throw new Error(error?.message ?? 'Could not create client');
  const { data: project } = await me.supabase
    .from('projects')
    .insert({ client_id: client.id, name: q.services ? q.services.slice(0, 120) : 'Website', stage: 'proposal' })
    .select('id')
    .single();
  await me.supabase.from('inquiries').update({ status: 'converted', client_id: client.id }).eq('id', id);
  if (q.message) await me.supabase.from('private_notes').insert({ client_id: client.id, body: `Inquiry message: ${q.message}`.slice(0, 5000) });
  await log(me, client.id, 'client.created_from_inquiry', { inquiry: id });
  if (project) {
    const { data: ag } = await me.supabase
      .from('agreements')
      .insert({ client_id: client.id, project_id: project.id, config: defaultConfig() })
      .select('id')
      .single();
    if (ag) redirect(`/admin/agreements/${ag.id}`);
  }
  redirect(`/admin/clients/${client.id}`);
}

// ── Clients ──────────────────────────────────────────────────────────────────
export async function createClient(fd: FormData) {
  const me = await requireAdmin();
  const name = text(fd, 'business_name', 200);
  if (!name) redirect('/admin/clients?error=name');
  const { data, error } = await me.supabase
    .from('clients')
    .insert({
      business_name: name,
      contact_name: text(fd, 'contact_name', 200),
      contact_email: text(fd, 'contact_email', 160).toLowerCase(),
      phone: text(fd, 'phone', 40),
      industry: text(fd, 'industry', 100),
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(error?.message ?? 'Could not create client');
  await log(me, data.id, 'client.created');
  redirect(`/admin/clients/${data.id}`);
}

export async function updateClient(fd: FormData) {
  const me = await requireAdmin();
  const id = uuid(fd.get('id'));
  await me.supabase
    .from('clients')
    .update({
      business_name: text(fd, 'business_name', 200) || 'Unnamed',
      contact_name: text(fd, 'contact_name', 200),
      contact_email: text(fd, 'contact_email', 160).toLowerCase(),
      phone: text(fd, 'phone', 40),
      website_url: text(fd, 'website_url', 300),
      industry: text(fd, 'industry', 100),
      status: oneOf(fd.get('status'), ['active', 'paused', 'past'] as const, 'active'),
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
  revalidatePath(`/admin/clients/${id}`);
}

export async function addNote(fd: FormData) {
  const me = await requireAdmin();
  const id = uuid(fd.get('client_id'));
  const body = text(fd, 'body', 5000);
  if (body) await me.supabase.from('private_notes').insert({ client_id: id, body });
  revalidatePath(`/admin/clients/${id}`);
}

/**
 * Gives a person access to one business's portal. New people get Supabase's invitation
 * email; people who already have an account are simply added (they sign in as usual).
 * The service-role key is used for the invite email only, after requireAdmin().
 */
export async function inviteMember(fd: FormData) {
  const me = await requireAdmin();
  const clientId = uuid(fd.get('client_id'));
  const email = text(fd, 'email', 160).toLowerCase();
  const name = text(fd, 'name', 200);
  const back = `/admin/clients/${clientId}`;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) redirect(`${back}?invite=bad-email`);
  let userId: string | null = null;
  const { data: existing } = await me.supabase.from('profiles').select('id, role').eq('email', email).maybeSingle();
  if (existing) {
    if (existing.role === 'admin') redirect(`${back}?invite=is-admin`);
    userId = existing.id;
  } else {
    const admin = serviceClient();
    if (!admin) redirect(`${back}?invite=not-configured`);
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${siteUrl()}/auth/callback?next=/portal`,
      data: { full_name: name },
    });
    if (error || !data.user) redirect(`${back}?invite=failed`);
    userId = data.user.id;
  }
  await me.supabase.from('client_members').upsert({ client_id: clientId, user_id: userId }, { onConflict: 'client_id,user_id' });
  await log(me, clientId, 'member.invited', { email });
  redirect(`${back}?invite=${existing ? 'added' : 'sent'}`);
}

export async function removeMember(fd: FormData) {
  const me = await requireAdmin();
  const clientId = uuid(fd.get('client_id'));
  await me.supabase.from('client_members').delete().eq('client_id', clientId).eq('user_id', uuid(fd.get('user_id')));
  await log(me, clientId, 'member.removed');
  revalidatePath(`/admin/clients/${clientId}`);
}

// ── Projects ─────────────────────────────────────────────────────────────────
export async function saveProject(fd: FormData) {
  const me = await requireAdmin();
  const clientId = uuid(fd.get('client_id'));
  const row = {
    client_id: clientId,
    name: text(fd, 'name', 200) || 'Project',
    kind: oneOf(fd.get('kind'), ['website', 'seo', 'ads', 'branding', 'social', 'care', 'other'] as const, 'website'),
    stage: oneOf(fd.get('stage'), ['proposal', 'contract', 'build', 'review', 'live', 'care', 'closed'] as const, 'proposal'),
    summary: text(fd, 'summary', 2000),
    live_url: text(fd, 'live_url', 300),
    preview_url: text(fd, 'preview_url', 300),
    launch_date: text(fd, 'launch_date', 10) || null,
    in_portfolio: fd.get('in_portfolio') === 'on',
    updated_at: new Date().toISOString(),
  };
  const id = fd.get('id');
  if (id) {
    await me.supabase.from('projects').update(row).eq('id', uuid(id)).eq('client_id', clientId);
    await log(me, clientId, 'project.updated', { project: id, stage: row.stage }, true);
  } else {
    await me.supabase.from('projects').insert(row);
    await log(me, clientId, 'project.created', { name: row.name }, true);
  }
  revalidatePath(`/admin/clients/${clientId}`);
}

// ── Social accounts ──────────────────────────────────────────────────────────
const PLATFORMS = ['instagram', 'facebook', 'tiktok', 'linkedin', 'youtube', 'google_business', 'pinterest', 'x', 'other'] as const;
export async function addSocial(fd: FormData) {
  const me = await requireAdmin();
  const clientId = uuid(fd.get('client_id'));
  await me.supabase.from('social_accounts').insert({
    client_id: clientId,
    platform: oneOf(fd.get('platform'), PLATFORMS, 'instagram'),
    handle: text(fd, 'handle', 200),
    url: text(fd, 'url', 500),
    ownership: oneOf(fd.get('ownership'), ['client_has', 'jp_creates'] as const, 'client_has'),
    access: oneOf(fd.get('access'), ['pending', 'granted', 'not_needed'] as const, 'pending'),
  });
  revalidatePath(`/admin/clients/${clientId}`);
}
export async function updateSocialAccess(fd: FormData) {
  const me = await requireAdmin();
  const clientId = uuid(fd.get('client_id'));
  await me.supabase
    .from('social_accounts')
    .update({ access: oneOf(fd.get('access'), ['pending', 'granted', 'not_needed'] as const, 'pending') })
    .eq('id', uuid(fd.get('id')));
  revalidatePath(`/admin/clients/${clientId}`);
}
export async function removeSocial(fd: FormData) {
  const me = await requireAdmin();
  const clientId = uuid(fd.get('client_id'));
  await me.supabase.from('social_accounts').delete().eq('id', uuid(fd.get('id')));
  revalidatePath(`/admin/clients/${clientId}`);
}

// ── Requests ─────────────────────────────────────────────────────────────────
export async function adminCreateRequest(fd: FormData) {
  const me = await requireAdmin();
  const clientId = uuid(fd.get('client_id'));
  const projectId = fd.get('project_id') ? uuid(fd.get('project_id')) : null;
  const quote = parseMoney(fd.get('quote'));
  const { data } = await me.supabase
    .from('requests')
    .insert({
      client_id: clientId,
      project_id: projectId,
      title: text(fd, 'title', 200) || 'Request',
      details: text(fd, 'details', 5000),
      kind: oneOf(fd.get('kind'), ['change', 'fix', 'content', 'new', 'question', 'production'] as const, 'change'),
      status: quote ? 'quoted' : 'new',
      quote_cents: quote,
      created_by: me.userId,
    })
    .select('id')
    .single();
  await log(me, clientId, quote ? 'quote.sent' : 'request.created', { request: data?.id }, true);
  if (data) {
    const to = await memberEmails(me.supabase, clientId);
    const title = text(fd, 'title', 200) || 'Request';
    after(() =>
      sendEmail(to, quote ? `Quote to approve: ${title}` : `New item from JP: ${title}`,
        quote ? [`JP Silva Digital sent you a quote of ${usd(quote)} for “${title}”.`, 'Approve or decline it in your portal — nothing is billed without your OK.'] : [`JP added “${title}” to your requests.`],
        `/portal/requests/${data.id}`),
    );
  }
  redirect(data ? `/admin/requests/${data.id}` : `/admin/clients/${clientId}`);
}

export async function updateRequest(fd: FormData) {
  const me = await requireAdmin();
  const id = uuid(fd.get('id'));
  const status = oneOf(fd.get('status'), ['new', 'in_progress', 'waiting', 'quoted', 'done', 'declined'] as const, 'new');
  const quote = parseMoney(fd.get('quote'));
  if (status === 'quoted' && !quote) redirect(`/admin/requests/${id}?error=quote`);
  const { data: r } = await me.supabase
    .from('requests')
    .update({ status, quote_cents: status === 'quoted' ? quote : undefined, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('client_id, title')
    .single();
  if (r) {
    await log(me, r.client_id, 'request.status', { request: id, status }, true);
    const msg: Record<string, [string, string]> = {
      quoted: [`Quote to approve: ${r.title}`, `JP Silva Digital quoted ${usd(quote)} for “${r.title}”. Approve or decline it in your portal.`],
      done: [`Done: ${r.title}`, `Your request “${r.title}” is complete.`],
      waiting: [`JP needs something from you: ${r.title}`, `To keep “${r.title}” moving, please check the conversation in your portal.`],
      in_progress: [`Started: ${r.title}`, `JP is working on “${r.title}”.`],
    };
    const m = msg[status];
    if (m) {
      const to = await memberEmails(me.supabase, r.client_id);
      after(() => sendEmail(to, m[0], [m[1]], `/portal/requests/${id}`));
    }
  }
  revalidatePath(`/admin/requests/${id}`);
}

export async function adminComment(fd: FormData) {
  const me = await requireAdmin();
  const id = uuid(fd.get('request_id'));
  const body = text(fd, 'body', 5000);
  const { data: r } = await me.supabase.from('requests').select('client_id, title').eq('id', id).single();
  if (r && body) {
    await me.supabase.from('request_comments').insert({ request_id: id, client_id: r.client_id, author_id: me.userId, body });
    const to = await memberEmails(me.supabase, r.client_id);
    after(() => sendEmail(to, `New reply: ${r.title}`, ['JP Silva Digital replied:', body.slice(0, 600)], `/portal/requests/${id}`));
  }
  revalidatePath(`/admin/requests/${id}`);
}

// ── Billing ──────────────────────────────────────────────────────────────────
export async function addBill(fd: FormData) {
  const me = await requireAdmin();
  const clientId = uuid(fd.get('client_id'));
  const amount = parseMoney(fd.get('amount'));
  if (!amount) redirect(`/admin/clients/${clientId}?bill=amount`);
  await me.supabase.from('billing_items').insert({
    client_id: clientId,
    project_id: fd.get('project_id') ? uuid(fd.get('project_id')) : null,
    label: text(fd, 'label', 200) || 'Invoice',
    amount_cents: amount,
    kind: oneOf(fd.get('kind'), ['deposit', 'final', 'change_order', 'retainer', 'other'] as const, 'other'),
    due_on: text(fd, 'due_on', 10) || null,
    status: 'due',
  });
  await log(me, clientId, 'bill.created', { amount }, true);
  const to = await memberEmails(me.supabase, clientId);
  const label = text(fd, 'label', 200) || 'Invoice';
  after(() => sendEmail(to, `Invoice: ${label} — ${usd(amount)}`, [`A new invoice is ready: ${label}, ${usd(amount)}.`], '/portal/billing'));
  revalidatePath(`/admin/clients/${clientId}`);
  revalidatePath('/admin/billing');
}

export async function setBillStatus(fd: FormData) {
  const me = await requireAdmin();
  const id = uuid(fd.get('id'));
  const status = oneOf(fd.get('status'), ['due', 'paid', 'void'] as const, 'due');
  const { data } = await me.supabase
    .from('billing_items')
    .update({
      status,
      paid_at: status === 'paid' ? new Date().toISOString() : null,
      paid_method: status === 'paid' ? text(fd, 'method', 40) || 'manual' : '',
    })
    .eq('id', id)
    .select('client_id, label, amount_cents')
    .single();
  if (data) {
    await log(me, data.client_id, `bill.${status}`, { bill: id }, true);
    const to = await memberEmails(me.supabase, data.client_id);
    if (status === 'due') after(() => sendEmail(to, `Invoice: ${data.label} — ${usd(data.amount_cents)}`, [`A new invoice is ready: ${data.label}, ${usd(data.amount_cents)}.`], '/portal/billing'));
    if (status === 'paid') after(() => sendEmail(to, `Payment received — ${usd(data.amount_cents)}`, [`Thank you! We recorded your payment for ${data.label}.`], '/portal/billing'));
  }
  revalidatePath('/admin/billing');
  if (data) revalidatePath(`/admin/clients/${data.client_id}`);
}

// ── Contracts ────────────────────────────────────────────────────────────────
export async function newAgreement(fd: FormData) {
  const me = await requireAdmin();
  const clientId = uuid(fd.get('client_id'));
  let projectId = fd.get('project_id') ? uuid(fd.get('project_id')) : null;
  if (!projectId) {
    const { data: p } = await me.supabase.from('projects').insert({ client_id: clientId, name: 'New project' }).select('id').single();
    projectId = p?.id ?? null;
  }
  const { data } = await me.supabase
    .from('agreements')
    .insert({ client_id: clientId, project_id: projectId, config: defaultConfig() })
    .select('id')
    .single();
  redirect(data ? `/admin/agreements/${data.id}` : `/admin/clients/${clientId}`);
}

function defaultConfig() {
  return { packages: [], items: [], prices: {}, packagePrices: {}, custom: [], depositPercent: 50, hourlyRateCents: 6000, revisionRounds: 2 };
}

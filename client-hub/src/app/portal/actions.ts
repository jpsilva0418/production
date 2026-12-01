'use server';
import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireClient } from '@/lib/auth';
import { text } from '@/lib/format';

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
  redirect(`/portal/requests/${data.id}?sent=1`);
}

export async function clientComment(fd: FormData) {
  const me = await requireClient();
  const id = uuid(fd.get('request_id'));
  const body = text(fd, 'body', 5000);
  const { data: r } = await me.supabase.from('requests').select('client_id').eq('id', id).maybeSingle();
  if (r && body) await me.supabase.from('request_comments').insert({ request_id: id, client_id: r.client_id, author_id: me.userId, body });
  revalidatePath(`/portal/requests/${id}`);
}

export async function answerQuote(fd: FormData) {
  const me = await requireClient();
  const id = uuid(fd.get('request_id'));
  await me.supabase.rpc('answer_quote', { p_request: id, p_accept: fd.get('accept') === 'yes' });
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
  redirect(`/portal/agreements/${id}?signed=1`);
}

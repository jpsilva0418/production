'use server';
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { getMe } from './auth';
import { adminEmail, businessName, memberEmails, sendEmail } from './email';
import { log } from './log';

// Files go straight from the browser to private Storage through a one-time signed upload
// URL, so they never pass through a Vercel function (which caps requests at 4.5 MB). The
// real per-file ceiling is the Supabase project's upload limit (Settings → Storage).
const TYPES: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg',
  'image/heic': 'heic', 'image/heif': 'heif', 'application/pdf': 'pdf',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm',
  'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/plain': 'txt', 'application/zip': 'zip', 'application/x-zip-compressed': 'zip', 'application/postscript': 'ai',
  'image/vnd.adobe.photoshop': 'psd',
};
const MAX_BYTES = 5 * 1024 * 1024 * 1024; // sanity cap; Supabase's own limit applies first

export type StartResult = { ok: true; path: string; signedUrl: string } | { ok: false; error: string };

/** Step 1: checks who is uploading for which business, then issues a signed upload URL.
 *  Runs as the signed-in user, so Storage RLS must allow them to write to that folder. */
export async function startUpload(clientId: string, name: string, type: string, size: number): Promise<StartResult> {
  const me = await getMe();
  if (!me) return { ok: false, error: 'Please sign in again.' };
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) return { ok: false, error: 'Unknown client.' };
  const ext = TYPES[type] ?? (name.toLowerCase().endsWith('.heic') ? 'heic' : null);
  if (!ext) return { ok: false, error: 'That file type is not supported. Use photos, videos, PDF, Word, ZIP or design files.' };
  if (!Number.isFinite(size) || size <= 0 || size > MAX_BYTES) return { ok: false, error: 'That file is too large.' };
  const { data: client } = await me.supabase.from('clients').select('id').eq('id', clientId).maybeSingle();
  if (!client) return { ok: false, error: 'Unknown client.' };
  const path = `${clientId}/${crypto.randomUUID()}.${ext}`;
  const { data, error } = await me.supabase.storage.from('client-files').createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: 'Upload could not start. Please try again.' };
  return { ok: true, path, signedUrl: data.signedUrl };
}

/** Step 2: after the browser finished the upload, confirm the object exists and record it. */
export async function finishUpload(input: { clientId: string; path: string; name: string; type: string; size: number; category: string }) {
  const me = await getMe();
  if (!me) return { ok: false, error: 'Please sign in again.' };
  const { clientId, path } = input;
  if (!/^[0-9a-f-]{36}$/i.test(clientId) || !path.startsWith(`${clientId}/`) || path.includes('..')) return { ok: false, error: 'Invalid upload.' };
  const fileName = path.slice(clientId.length + 1);
  const { data: found } = await me.supabase.storage.from('client-files').list(clientId, { search: fileName, limit: 1 });
  const obj = found?.find((o) => o.name === fileName);
  if (!obj) return { ok: false, error: 'The upload did not finish. Please try again.' };
  const size = Number((obj.metadata as { size?: number } | null)?.size ?? input.size) || 0;
  const allowed = me.role === 'admin' ? ['brand', 'content', 'deliverable', 'other'] : ['brand', 'content', 'other'];
  const category = allowed.includes(input.category) ? input.category : 'brand';
  const { error } = await me.supabase.from('files').insert({
    client_id: clientId,
    storage_path: path,
    name: input.name.slice(0, 255) || fileName,
    content_type: String(input.type).slice(0, 100) || 'application/octet-stream',
    size_bytes: size,
    category,
    uploaded_by: me.userId,
  });
  if (error) return { ok: false, error: 'The file uploaded but could not be saved. Please try again.' };
  if (me.role === 'admin') {
    await log(me, clientId, 'file.uploaded', { name: input.name, category }, true);
    if (category === 'deliverable') {
      const to = await memberEmails(me.supabase, clientId);
      after(() => sendEmail(to, `New file from JP: ${input.name}`, ['JP Silva Digital shared a new file with you.'], '/portal/files'));
    }
    revalidatePath(`/admin/clients/${clientId}`);
  } else {
    const biz = await businessName(me.supabase, clientId);
    after(() => sendEmail(adminEmail(), `${biz} uploaded a file: ${input.name}`, [`Category: ${category}`], `/admin/clients/${clientId}`));
    revalidatePath('/portal/files');
  }
  return { ok: true };
}

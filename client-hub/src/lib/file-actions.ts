'use server';
import { revalidatePath } from 'next/cache';
import { getMe } from './auth';
import { log } from './log';

const MAX_UPLOAD = 4 * 1024 * 1024;
const TYPES: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg',
  'application/pdf': 'pdf', 'video/mp4': 'mp4', 'video/quicktime': 'mov',
  'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/plain': 'txt', 'application/zip': 'zip', 'application/postscript': 'ai',
};

export type UploadState = { ok?: boolean; error?: string };

/**
 * Stores a file in the private bucket under <client_id>/… and records it. Runs as the
 * signed-in user, so Storage and table RLS decide whether they may write to that business.
 * Clients can never mark a file as a deliverable.
 */
export async function uploadFile(_prev: UploadState, fd: FormData): Promise<UploadState> {
  const me = await getMe();
  if (!me) return { error: 'Please sign in again.' };
  const clientId = String(fd.get('client_id') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) return { error: 'Unknown client.' };
  const file = fd.get('file');
  if (!(file instanceof File) || file.size === 0) return { error: 'Choose a file.' };
  if (file.size > MAX_UPLOAD) return { error: 'That file is over 4 MB. Send a Google Drive or Dropbox link in a request instead.' };
  const ext = TYPES[file.type];
  if (!ext) return { error: 'That file type is not supported. Use images, PDF, MP4/MOV, Word, ZIP or text.' };
  const wanted = String(fd.get('category') ?? 'brand');
  const category = me.role === 'admin' && ['brand', 'content', 'deliverable', 'other'].includes(wanted) ? wanted : ['brand', 'content', 'other'].includes(wanted) ? wanted : 'brand';
  const path = `${clientId}/${crypto.randomUUID()}.${ext}`;
  const up = await me.supabase.storage.from('client-files').upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) return { error: 'Upload failed. Please try again.' };
  const { error } = await me.supabase.from('files').insert({
    client_id: clientId,
    storage_path: path,
    name: file.name.slice(0, 255) || `file.${ext}`,
    content_type: file.type,
    size_bytes: file.size,
    category,
    uploaded_by: me.userId,
  });
  if (error) {
    await me.supabase.storage.from('client-files').remove([path]);
    return { error: 'Upload failed. Please try again.' };
  }
  if (me.role === 'admin') await log(me, clientId, 'file.uploaded', { name: file.name, category }, true);
  revalidatePath(me.role === 'admin' ? `/admin/clients/${clientId}` : '/portal/files');
  return { ok: true };
}

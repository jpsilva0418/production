import { NextResponse } from 'next/server';
import { getMe } from '@/lib/auth';

/** Every download is checked: the file row must be visible to this user under RLS, and
 *  the bytes are served through a 60-second signed link. Nothing has a public URL. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await getMe();
  if (!me) return NextResponse.redirect(new URL('/login', request.url));
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse('Not found', { status: 404 });
  const { data: f } = await me.supabase.from('files').select('storage_path, name').eq('id', id).maybeSingle();
  if (!f) return new NextResponse('Not found', { status: 404 });
  const { data } = await me.supabase.storage.from('client-files').createSignedUrl(f.storage_path, 60, { download: f.name });
  if (!data?.signedUrl) return new NextResponse('Not found', { status: 404 });
  return NextResponse.redirect(data.signedUrl);
}

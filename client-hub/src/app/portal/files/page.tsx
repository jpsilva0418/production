import { FileUpload } from '@/components/file-upload';
import { Empty, PageHeader, Pill, Section } from '@/components/ui';
import { requireClient } from '@/lib/auth';
import { shortDate } from '@/lib/format';

export const metadata = { title: 'Files' };
const CAT: Record<string, string> = { deliverable: 'From JP', brand: 'Brand', content: 'Content', other: 'Other' };

export default async function ClientFiles() {
  const me = await requireClient();
  const [{ data: clients }, { data: files }] = await Promise.all([
    me.supabase.from('clients').select('id, business_name').order('business_name'),
    me.supabase.from('files').select('id, name, category, size_bytes, created_at').order('created_at', { ascending: false }),
  ]);
  return (
    <>
      <PageHeader title="Files" sub="Send your logo, photos and text here — and find everything we deliver." />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Section title="All files">
          {files?.length ? (
            <ul className="divide-y divide-rule">
              {files.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-3 py-2.5">
                  <a className="link truncate" href={`/files/${f.id}`}>{f.name}</a>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-graphite">
                    <Pill tone={f.category === 'deliverable' ? 'green' : 'gray'}>{CAT[f.category] ?? f.category}</Pill>
                    {shortDate(f.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No files yet.</Empty>
          )}
        </Section>
        <div className="space-y-4">
          {clients?.map((c) => (
            <Section key={c.id} title={clients.length > 1 ? `Upload for ${c.business_name}` : 'Upload'}>
              <FileUpload clientId={c.id} />
            </Section>
          ))}
        </div>
      </div>
    </>
  );
}

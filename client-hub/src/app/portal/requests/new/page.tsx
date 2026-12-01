import { PageHeader, Section } from '@/components/ui';
import { requireClient } from '@/lib/auth';
import { createRequest } from '../../actions';

export const metadata = { title: 'New request' };

export default async function NewRequest({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const me = await requireClient();
  const { error } = await searchParams;
  const [{ data: clients }, { data: projects }] = await Promise.all([
    me.supabase.from('clients').select('id, business_name').order('business_name'),
    me.supabase.from('projects').select('id, name, client_id').neq('stage', 'closed').order('created_at'),
  ]);
  return (
    <>
      <PageHeader title="Request a change" sub="Tell us what you need. Changes outside your plan get a quote first — nothing is billed without your OK." />
      <div className="max-w-2xl">
        <Section title="What do you need?">
          <form action={createRequest} className="space-y-4">
            {error === 'title' && <p className="text-sm text-red-t">Give your request a short title.</p>}
            {error === 'save' && <p className="text-sm text-red-t">That didn’t save. Please try again.</p>}
            {(clients?.length ?? 0) > 1 ? (
              <label className="field"><span>Business</span>
                <select name="client_id">{clients?.map((c) => <option key={c.id} value={c.id}>{c.business_name}</option>)}</select>
              </label>
            ) : (
              <input type="hidden" name="client_id" value={clients?.[0]?.id ?? ''} />
            )}
            <label className="field"><span>Short title</span><input name="title" required maxLength={200} placeholder="Update our holiday hours" /></label>
            <label className="field"><span>Type</span>
              <select name="kind">
                <option value="change">Change something</option>
                <option value="content">Add new content (photos, text, posts)</option>
                <option value="fix">Something is broken</option>
                <option value="new">New page or feature</option>
                <option value="question">Question</option>
              </select>
            </label>
            {(projects?.length ?? 0) > 0 && (
              <label className="field"><span>Which project?</span>
                <select name="project_id"><option value="">Not sure / general</option>{projects?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              </label>
            )}
            <label className="field"><span>Details</span>
              <textarea name="details" rows={6} placeholder="What should change, and where? Links help. Big files: share a Google Drive or Dropbox link here." />
            </label>
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="urgent" /> This is urgent (the site is down or showing something wrong)</label>
            <button className="btn btn-primary w-full sm:w-auto">Send request</button>
          </form>
        </Section>
      </div>
    </>
  );
}

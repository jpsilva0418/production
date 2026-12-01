import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FileUpload } from '@/components/file-upload';
import { Empty, PageHeader, Pill, Section, StageTrack, StatusPill } from '@/components/ui';
import { requireAdmin } from '@/lib/auth';
import { STAGES, shortDate, usd } from '@/lib/format';
import {
  addBill,
  addNote,
  addSocial,
  adminCreateRequest,
  inviteMember,
  newAgreement,
  removeMember,
  removeSocial,
  saveProject,
  setBillStatus,
  updateClient,
  updateSocialAccess,
} from '../../actions';

export const metadata = { title: 'Client' };

const INVITE_MSG: Record<string, string> = {
  sent: 'Invitation emailed.',
  added: 'They already had an account — access added. They can sign in now.',
  'bad-email': 'Enter a valid email.',
  'is-admin': 'That email belongs to an admin account.',
  'not-configured': 'Invitations need SUPABASE_SERVICE_ROLE_KEY set on the server.',
  failed: 'The invitation could not be sent. Try again.',
};
const KINDS = ['website', 'seo', 'ads', 'branding', 'social', 'care', 'other'];
const PLATFORM_LABEL: Record<string, string> = {
  instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', linkedin: 'LinkedIn', youtube: 'YouTube',
  google_business: 'Google Business', pinterest: 'Pinterest', x: 'X', other: 'Other',
};

export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ invite?: string }> }) {
  const { supabase } = await requireAdmin();
  const { id } = await params;
  const { invite } = await searchParams;
  const { data: c } = await supabase.from('clients').select('*').eq('id', id).maybeSingle();
  if (!c) notFound();
  const [projects, members, agreements, requests, bills, files, social, notes, activity] = await Promise.all([
    supabase.from('projects').select('*').eq('client_id', id).order('created_at'),
    supabase.from('client_members').select('user_id, created_at').eq('client_id', id),
    supabase.from('agreements').select('id, title, status, total_cents, monthly_cents, sent_at, signed_at, project_id').eq('client_id', id).order('created_at', { ascending: false }),
    supabase.from('requests').select('id, title, status, created_at').eq('client_id', id).order('created_at', { ascending: false }).limit(20),
    supabase.from('billing_items').select('*').eq('client_id', id).order('created_at', { ascending: false }),
    supabase.from('files').select('id, name, category, size_bytes, created_at').eq('client_id', id).order('created_at', { ascending: false }),
    supabase.from('social_accounts').select('*').eq('client_id', id).order('platform'),
    supabase.from('private_notes').select('*').eq('client_id', id).order('created_at', { ascending: false }),
    supabase.from('activity').select('action, created_at').eq('client_id', id).order('created_at', { ascending: false }).limit(12),
  ]);
  const memberIds = (members.data ?? []).map((m) => m.user_id);
  const { data: people } = memberIds.length
    ? await supabase.from('profiles').select('id, email, full_name').in('id', memberIds)
    : { data: [] as { id: string; email: string; full_name: string }[] };

  return (
    <>
      <PageHeader
        title={c.business_name}
        sub={[c.contact_name, c.contact_email, c.phone].filter(Boolean).join(' · ') || 'No contact details yet'}
        action={
          <form action={newAgreement}>
            <input type="hidden" name="client_id" value={id} />
            {projects.data?.[0] && <input type="hidden" name="project_id" value={projects.data[0].id} />}
            <button className="btn btn-primary">New contract</button>
          </form>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <Section title="Projects">
            <div className="space-y-4">
              {(projects.data ?? []).map((p) => (
                <details key={p.id} className="rounded-2xl border border-rule p-4">
                  <summary className="cursor-pointer list-none">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold">{p.name}</p>
                      <span className="text-sm text-graphite">{p.live_url ? 'Live' : p.preview_url ? 'Preview ready' : ''}</span>
                    </div>
                    <div className="mt-2"><StageTrack stage={p.stage} /></div>
                  </summary>
                  <ProjectForm clientId={id} p={p} />
                </details>
              ))}
              <details className="rounded-2xl border border-dashed border-rule-hi p-4">
                <summary className="cursor-pointer font-semibold text-accent">+ Add project</summary>
                <ProjectForm clientId={id} />
              </details>
            </div>
          </Section>

          <Section title="Contracts">
            {agreements.data?.length ? (
              <ul className="divide-y divide-rule">
                {agreements.data.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 py-3">
                    <Link href={`/admin/agreements/${a.id}`} className="link">{a.title}</Link>
                    <span className="flex items-center gap-2 text-sm">
                      {usd(a.total_cents)}{Number(a.monthly_cents) > 0 && ` + ${usd(a.monthly_cents)}/mo`}
                      <Pill tone={a.status === 'signed' ? 'green' : a.status === 'sent' ? 'amber' : 'gray'}>{a.status}</Pill>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No contracts yet. Use “New contract”.</Empty>
            )}
          </Section>

          <Section title="Requests & quotes">
            {requests.data?.length ? (
              <ul className="mb-4 divide-y divide-rule">
                {requests.data.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 py-2.5">
                    <Link href={`/admin/requests/${r.id}`} className="link">{r.title}</Link>
                    <StatusPill status={r.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mb-4"><Empty>No requests yet.</Empty></div>
            )}
            <details>
              <summary className="cursor-pointer font-semibold text-accent">+ New request or quote (e.g. a photo shoot)</summary>
              <form action={adminCreateRequest} className="mt-3 grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="client_id" value={id} />
                <label className="field sm:col-span-2"><span>Title</span><input name="title" required placeholder="Photo shoot — 2 hours" /></label>
                <label className="field"><span>Type</span>
                  <select name="kind" defaultValue="production">
                    <option value="production">Photo/video shoot</option><option value="change">Change</option><option value="new">New feature/page</option>
                    <option value="content">Content</option><option value="fix">Fix</option><option value="question">Question</option>
                  </select>
                </label>
                <label className="field"><span>Project</span>
                  <select name="project_id"><option value="">—</option>{(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                </label>
                <label className="field sm:col-span-2"><span>Details</span><textarea name="details" /></label>
                <label className="field"><span>Quote (leave blank if none)</span><input name="quote" inputMode="decimal" placeholder="$" /></label>
                <div className="flex items-end"><button className="btn btn-primary w-full">Create</button></div>
              </form>
            </details>
          </Section>

          <Section title="Billing">
            {bills.data?.length ? (
              <table className="list mb-4">
                <thead><tr><th>Item</th><th>Amount</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {bills.data.map((b) => (
                    <tr key={b.id}>
                      <td>{b.label}<div className="text-xs text-graphite">{b.due_on ? `Due ${shortDate(b.due_on)}` : b.kind}</div></td>
                      <td className="font-semibold">{usd(b.amount_cents)}</td>
                      <td><Pill tone={b.status === 'paid' ? 'green' : b.status === 'due' ? 'amber' : 'gray'}>{b.status}</Pill></td>
                      <td className="text-right"><BillButtons id={b.id} status={b.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="mb-4"><Empty>Nothing billed yet. Sending a contract schedules its deposit, final and monthly invoices.</Empty></div>
            )}
            <details>
              <summary className="cursor-pointer font-semibold text-accent">+ Add an invoice</summary>
              <form action={addBill} className="mt-3 grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="client_id" value={id} />
                <label className="field sm:col-span-2"><span>Label</span><input name="label" required placeholder="December care plan" /></label>
                <label className="field"><span>Amount</span><input name="amount" required inputMode="decimal" placeholder="$" /></label>
                <label className="field"><span>Due date</span><input name="due_on" type="date" /></label>
                <label className="field"><span>Type</span>
                  <select name="kind"><option value="retainer">Monthly</option><option value="other">Other</option><option value="deposit">Deposit</option><option value="final">Final</option><option value="change_order">Change order</option></select>
                </label>
                <div className="flex items-end"><button className="btn btn-primary w-full">Add invoice</button></div>
              </form>
            </details>
          </Section>

          <Section title="Files">
            {files.data?.length ? (
              <ul className="mb-4 divide-y divide-rule">
                {files.data.map((f) => (
                  <li key={f.id} className="flex items-center justify-between gap-3 py-2.5">
                    <a className="link truncate" href={`/files/${f.id}`}>{f.name}</a>
                    <span className="text-xs text-graphite">{f.category} · {shortDate(f.created_at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mb-4"><Empty>No files yet.</Empty></div>
            )}
            <FileUpload clientId={id} admin />
          </Section>
        </div>

        <div className="space-y-6">
          <Section title="Portal access">
            {invite && <p className="mb-3 rounded-xl bg-blue-soft px-3 py-2 text-sm">{INVITE_MSG[invite] ?? ''}</p>}
            {people?.length ? (
              <ul className="mb-4 space-y-2">
                {people.map((u) => (
                  <li key={u.id} className="flex items-center justify-between gap-2 text-sm">
                    <span><strong>{u.full_name || u.email}</strong><br /><span className="text-graphite">{u.email}</span></span>
                    <form action={removeMember}>
                      <input type="hidden" name="client_id" value={id} /><input type="hidden" name="user_id" value={u.id} />
                      <button className="btn btn-danger btn-sm">Remove</button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mb-3 text-sm text-graphite">Nobody from this business can sign in yet.</p>
            )}
            <form action={inviteMember} className="space-y-2">
              <input type="hidden" name="client_id" value={id} />
              <input className="input" name="name" placeholder="Name" defaultValue={c.contact_name} aria-label="Name" />
              <input className="input" name="email" type="email" required placeholder="Email" defaultValue={c.contact_email} aria-label="Email" />
              <button className="btn btn-primary w-full">Invite to portal</button>
            </form>
          </Section>

          <Section title="Details">
            <form action={updateClient} className="space-y-3">
              <input type="hidden" name="id" value={id} />
              <label className="field"><span>Business name</span><input name="business_name" defaultValue={c.business_name} /></label>
              <label className="field"><span>Contact name</span><input name="contact_name" defaultValue={c.contact_name} /></label>
              <label className="field"><span>Contact email</span><input name="contact_email" type="email" defaultValue={c.contact_email} /></label>
              <label className="field"><span>Phone</span><input name="phone" defaultValue={c.phone} /></label>
              <label className="field"><span>Current website</span><input name="website_url" defaultValue={c.website_url} /></label>
              <label className="field"><span>Industry</span><input name="industry" defaultValue={c.industry} /></label>
              <label className="field"><span>Status</span>
                <select name="status" defaultValue={c.status}><option value="active">Active</option><option value="paused">Paused</option><option value="past">Past client</option></select>
              </label>
              <button className="btn btn-ghost w-full">Save details</button>
            </form>
          </Section>

          <Section title="Social accounts">
            {social.data?.length ? (
              <ul className="mb-4 space-y-2 text-sm">
                {social.data.map((s) => (
                  <li key={s.id} className="rounded-xl border border-rule p-3">
                    <div className="flex items-center justify-between gap-2">
                      <strong>{PLATFORM_LABEL[s.platform]}</strong>
                      <Pill tone={s.ownership === 'jp_creates' ? 'amber' : 'blue'}>{s.ownership === 'jp_creates' ? 'JP creates' : 'Client has it'}</Pill>
                    </div>
                    <p className="text-graphite">{s.handle || s.url || 'No handle yet'}</p>
                    <div className="mt-2 flex gap-2">
                      <form action={updateSocialAccess} className="flex gap-2">
                        <input type="hidden" name="client_id" value={id} /><input type="hidden" name="id" value={s.id} />
                        <select name="access" defaultValue={s.access} className="input !min-h-9 !py-1 text-sm" aria-label="Access">
                          <option value="pending">Access pending</option><option value="granted">Access granted</option><option value="not_needed">Not needed</option>
                        </select>
                        <button className="btn btn-ghost btn-sm">Save</button>
                      </form>
                      <form action={removeSocial}>
                        <input type="hidden" name="client_id" value={id} /><input type="hidden" name="id" value={s.id} />
                        <button className="btn btn-danger btn-sm" aria-label="Remove account">✕</button>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mb-3 text-sm text-graphite">No accounts listed.</p>
            )}
            <form action={addSocial} className="space-y-2">
              <input type="hidden" name="client_id" value={id} />
              <select name="platform" className="input" aria-label="Platform">
                {Object.entries(PLATFORM_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <input className="input" name="handle" placeholder="@handle" aria-label="Handle" />
              <input className="input" name="url" placeholder="Profile link" aria-label="Profile link" />
              <select name="ownership" className="input" aria-label="Who has the account">
                <option value="client_has">Client already has it</option><option value="jp_creates">JP creates it</option>
              </select>
              <p className="text-xs text-graphite">Access goes through each platform’s partner tools — never ask for passwords.</p>
              <button className="btn btn-ghost w-full">Add account</button>
            </form>
          </Section>

          <Section title="Private notes">
            <form action={addNote} className="mb-3 space-y-2">
              <input type="hidden" name="client_id" value={id} />
              <textarea className="input" name="body" placeholder="Only you can see these." aria-label="Note" />
              <button className="btn btn-ghost w-full">Add note</button>
            </form>
            <ul className="space-y-2 text-sm">
              {(notes.data ?? []).map((n) => (
                <li key={n.id} className="rounded-xl bg-panel p-3"><p className="whitespace-pre-line">{n.body}</p><p className="mt-1 text-xs text-graphite">{shortDate(n.created_at)}</p></li>
              ))}
            </ul>
          </Section>

          <Section title="Recent activity">
            <ul className="space-y-1.5 text-sm">
              {(activity.data ?? []).map((a, i) => (
                <li key={i} className="flex justify-between gap-2"><span>{a.action.replace(/[._]/g, ' ')}</span><span className="text-graphite">{shortDate(a.created_at)}</span></li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </>
  );
}

function BillButtons({ id, status }: { id: string; status: string }) {
  if (status === 'paid' || status === 'void') return null;
  return (
    <div className="flex justify-end gap-1.5">
      {status === 'scheduled' && (
        <form action={setBillStatus}><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value="due" /><button className="btn btn-ghost btn-sm">Send now</button></form>
      )}
      {status === 'due' && (
        <form action={setBillStatus}><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value="paid" /><button className="btn btn-ghost btn-sm">Mark paid</button></form>
      )}
      <form action={setBillStatus}><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value="void" /><button className="btn btn-danger btn-sm">Void</button></form>
    </div>
  );
}

// biome-ignore lint: row shape comes from the database
function ProjectForm({ clientId, p }: { clientId: string; p?: Record<string, any> }) {
  return (
    <form action={saveProject} className="mt-4 grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="client_id" value={clientId} />
      {p && <input type="hidden" name="id" value={p.id} />}
      <label className="field"><span>Name</span><input name="name" defaultValue={p?.name ?? ''} required /></label>
      <label className="field"><span>Type</span>
        <select name="kind" defaultValue={p?.kind ?? 'website'}>{KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</select>
      </label>
      <label className="field"><span>Stage</span>
        <select name="stage" defaultValue={p?.stage ?? 'proposal'}>{STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </label>
      <label className="field"><span>Launch date</span><input name="launch_date" type="date" defaultValue={p?.launch_date ?? ''} /></label>
      <label className="field"><span>Live site link</span><input name="live_url" type="url" defaultValue={p?.live_url ?? ''} placeholder="https://" /></label>
      <label className="field"><span>Preview link</span><input name="preview_url" type="url" defaultValue={p?.preview_url ?? ''} placeholder="https://" /></label>
      <label className="field sm:col-span-2"><span>Summary (client sees this)</span><textarea name="summary" defaultValue={p?.summary ?? ''} /></label>
      <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="in_portfolio" defaultChecked={p?.in_portfolio ?? true} /> Show in client’s portfolio</label>
      <div className="flex justify-end"><button className="btn btn-primary">{p ? 'Save project' : 'Add project'}</button></div>
    </form>
  );
}

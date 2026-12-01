import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Pill, Section } from '@/components/ui';
import { DRAFT_SECTIONS, MIN_AD_BUDGET_CENTS, renderAgreement, totals } from '@/lib/agreement';
import { requireAdmin } from '@/lib/auth';
import { buildInput, type CatalogItem, type CatalogPackage, normalizeConfig, unlockedFamilies } from '@/lib/builder';
import { shortDate, usd } from '@/lib/format';
import { newVersion, saveAgreement, sendAgreement, voidAgreement } from '../actions';

export const metadata = { title: 'Contract' };

const FAMILY_TITLE: Record<string, string> = {
  website: 'Website', automation: 'Basic Automation', care: 'Care Plan', social: 'Social media',
  meta_ads: 'Ads', google_ads: 'Google Ads', marketing: 'SEO', extras: 'Add-ons',
};
const dollars = (c: number | null | undefined) => (c === null || c === undefined ? '' : String(c / 100));

export default async function AgreementPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { supabase } = await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const { data: a } = await supabase.from('agreements').select('*, clients(id, business_name, contact_name)').eq('id', id).maybeSingle();
  if (!a) notFound();
  const client = a.clients as { id: string; business_name: string; contact_name: string };
  const head = (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-sm"><Link className="link" href={`/admin/clients/${client.id}`}>← {client.business_name}</Link></p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">{a.title}</h1>
      </div>
      <Pill tone={a.status === 'signed' ? 'green' : a.status === 'sent' ? 'amber' : a.status === 'void' ? 'red' : 'gray'}>{a.status}</Pill>
    </div>
  );

  // ── Sent / signed / void: the frozen document ───────────────────────────────
  if (a.status !== 'draft') {
    return (
      <>
        {head}
        {sp.sent && <p className="mb-4 rounded-xl bg-green-soft px-4 py-3 text-green-t">Sent. It’s in the client’s portal, ready to sign. The deposit invoice appears when they sign.</p>}
        <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
          <Section title="Contract (frozen)">
            <pre className="whitespace-pre-wrap font-sans text-[0.95rem] leading-relaxed">{a.body}</pre>
          </Section>
          <div className="space-y-6">
            <Section title="Record">
              <dl className="space-y-2 text-sm">
                <div><dt className="label">Total</dt><dd>{usd(a.total_cents)} (deposit {usd(a.deposit_cents)})</dd></div>
                {Number(a.monthly_cents) > 0 && <div><dt className="label">Monthly</dt><dd>{usd(a.monthly_cents)}</dd></div>}
                <div><dt className="label">Sent</dt><dd>{shortDate(a.sent_at)}</dd></div>
                {a.signed_at && (
                  <div><dt className="label">Signed</dt><dd>{a.signer_name} ({a.signer_email})<br />{new Date(a.signed_at).toLocaleString('en-US')}<br /><span className="text-graphite">IP {a.signer_ip || '—'}</span></dd></div>
                )}
                <div><dt className="label">Fingerprint (SHA-256)</dt><dd className="break-all font-mono text-xs">{a.body_sha256}</dd></div>
              </dl>
            </Section>
            <Section title="Actions">
              <div className="space-y-2">
                <form action={newVersion}><input type="hidden" name="id" value={id} /><button className="btn btn-ghost w-full">Make a new version</button></form>
                {a.status !== 'void' && (
                  <form action={voidAgreement}><input type="hidden" name="id" value={id} /><button className="btn btn-danger w-full">Void this contract</button></form>
                )}
                <p className="text-xs text-graphite">A sent contract can’t be edited. To change anything, make a new version and void this one.</p>
              </div>
            </Section>
          </div>
        </div>
      </>
    );
  }

  // ── Draft: the builder ──────────────────────────────────────────────────────
  const [{ data: pkgRows }, { data: itemRows }, { data: projects }, { count: members }] = await Promise.all([
    supabase.from('catalog_packages').select('*').order('sort'),
    supabase.from('catalog_items').select('*').order('sort'),
    supabase.from('projects').select('id, name').eq('client_id', client.id).order('created_at'),
    supabase.from('client_members').select('user_id', { count: 'exact', head: true }).eq('client_id', client.id),
  ]);
  const pkgs = (pkgRows ?? []) as CatalogPackage[];
  const items = (itemRows ?? []) as CatalogItem[];
  const cfg = normalizeConfig(a.config);
  const { input, problems } = buildInput(cfg, pkgs, items, {
    clientName: client.contact_name || client.business_name,
    businessName: client.business_name,
    issuedOn: new Date().toISOString().slice(0, 10),
  });
  const t = totals(input);
  const doc = cfg.packages.length ? renderAgreement(input) : null;
  const families = unlockedFamilies(cfg.packages, pkgs);
  const grid = pkgs.filter((p) => p.grid_service && p.active);
  const plain = pkgs.filter((p) => !p.grid_service && (p.active || cfg.packages.includes(p.key)));
  const gridPick = cfg.packages.find((k) => grid.some((g) => g.key === k)) ?? '';
  const usesDraftWording = doc && DRAFT_SECTIONS.some((s) => doc.text.includes(`  ${s}\n`));

  return (
    <>
      {head}
      {sp.bundled && <p className="mb-4 rounded-xl bg-blue-soft px-4 py-3 text-sm">Combined into a bundle to save the client money.</p>}
      {sp.error === 'problems' && <p className="mb-4 rounded-xl bg-red-soft px-4 py-3 text-sm text-red-t">Fix the items listed below before sending.</p>}
      <form action={saveAgreement} id="builder" className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <input type="hidden" name="id" value={id} />
        <div className="space-y-6">
          <Section title="1 · Packages">
            <div className="grid gap-2 sm:grid-cols-2">
              {plain.map((p) => {
                const o = cfg.packagePrices[p.key] ?? {};
                return (
                  <div key={p.key} className="rounded-2xl border border-rule p-3">
                    <label className="flex items-start gap-2.5">
                      <input type="checkbox" name="pkg" value={p.key} defaultChecked={cfg.packages.includes(p.key)} className="mt-1 size-4" />
                      <span><strong>{p.name}</strong><br /><span className="text-sm text-graphite">{p.description}</span></span>
                    </label>
                    {(p.setup_cents !== null || p.monthly_cents !== null || cfg.packages.includes(p.key)) && p.key !== 'extras' && (
                      <div className="mt-2 grid grid-cols-2 gap-2 pl-6">
                        {(p.setup_cents !== null || p.monthly_cents === null) && (
                          <label className="field"><span>One-time $</span><input name={`setup_${p.key}`} inputMode="decimal" defaultValue={dollars(o.setup)} placeholder={dollars(p.setup_cents === null ? null : Number(p.setup_cents))} /></label>
                        )}
                        {(p.monthly_cents !== null || p.setup_cents === null) && (
                          <label className="field"><span>Monthly $</span><input name={`monthly_${p.key}`} inputMode="decimal" defaultValue={dollars(o.monthly)} placeholder={dollars(p.monthly_cents === null ? null : Number(p.monthly_cents))} /></label>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <h3 className="mt-6 font-bold">Social media & ads plan</h3>
            <p className="mb-3 text-sm text-graphite">What do they want, and who makes the content?</p>
            <div className="overflow-x-auto">
              <table className="list min-w-[34rem]">
                <thead><tr><th /><th>They send finished content</th><th>You edit their content</th></tr></thead>
                <tbody>
                  {(['posting', 'ads', 'both'] as const).map((svc) => (
                    <tr key={svc}>
                      <th scope="row" className="!normal-case !tracking-normal text-sm text-ink">{svc === 'both' ? 'Posting + Ads' : svc === 'ads' ? 'Ads' : 'Posting'}</th>
                      {(['finished', 'edit'] as const).map((cnt) => {
                        const g = grid.find((x) => x.grid_service === svc && x.grid_content === cnt);
                        if (!g) return <td key={cnt}>—</td>;
                        return (
                          <td key={cnt}>
                            <label className="flex items-center gap-2">
                              <input type="radio" name="grid" value={g.key} defaultChecked={gridPick === g.key} className="size-4" />
                              <span className="font-semibold">{usd(g.monthly_cents)}/mo</span>
                              <span className="text-xs text-graphite">+ {usd(g.setup_cents)} setup</span>
                            </label>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <label className="mt-2 flex items-center gap-2 text-sm"><input type="radio" name="grid" value="" defaultChecked={!gridPick} /> No social/ads plan</label>
            {gridPick && (
              <div className="mt-3 grid max-w-sm grid-cols-2 gap-2">
                <label className="field"><span>Plan setup $ (this client)</span><input name={`setup_${gridPick}`} inputMode="decimal" defaultValue={dollars(cfg.packagePrices[gridPick]?.setup)} placeholder="default" /></label>
                <label className="field"><span>Plan monthly $</span><input name={`monthly_${gridPick}`} inputMode="decimal" defaultValue={dollars(cfg.packagePrices[gridPick]?.monthly)} placeholder="default" /></label>
              </div>
            )}
            <p className="mt-4 text-sm text-graphite">Changed packages? Press <strong>Save</strong> to see their checklists.</p>
          </Section>

          {families.length > 0 && (
            <Section title="2 · What’s included">
              <div className="space-y-6">
                {families.map((fam) => {
                  const list = items.filter((i) => i.package_key === fam && (i.active || cfg.items.includes(i.key)));
                  if (!list.length) return null;
                  const groups = new Set<string>();
                  return (
                    <div key={fam}>
                      <h3 className="mb-2 font-bold">{FAMILY_TITLE[fam] ?? fam}</h3>
                      <ul className="divide-y divide-rule rounded-2xl border border-rule">
                        {list.map((it) => {
                          if (it.requires_item && !cfg.items.includes(it.requires_item)) return null;
                          const on = cfg.items.includes(it.key);
                          const firstOfGroup = it.choice_group && !groups.has(it.choice_group);
                          if (it.choice_group) groups.add(it.choice_group);
                          return (
                            <li key={it.key} className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 ${firstOfGroup ? 'border-t-4 border-t-panel' : ''}`}>
                              <label className="flex min-w-0 flex-1 items-start gap-2.5">
                                {it.choice_group ? (
                                  <input type="radio" name={`choice_${it.choice_group}`} value={it.key} defaultChecked={on} className="mt-1 size-4" />
                                ) : (
                                  <input type="checkbox" name="item" value={it.key} defaultChecked={on} className="mt-1 size-4" />
                                )}
                                <span className="min-w-0">
                                  <span className="font-semibold">{it.label}</span>
                                  {it.choice_group && <span className="ml-1.5 text-xs text-graphite">(pick one)</span>}
                                  <span className="block text-xs text-graphite">{it.contract_text}</span>
                                </span>
                              </label>
                              {it.included ? (
                                <Pill tone="green">Included</Pill>
                              ) : (
                                <label className="flex items-center gap-1.5 text-sm">
                                  <span className="text-graphite">{it.quote_later ? 'Price (blank = quote later)' : it.unit === 'monthly' ? '$/mo' : '$'}</span>
                                  <input className="input !min-h-9 !w-24 !py-1" name={`price_${it.key}`} inputMode="decimal" defaultValue={dollars(cfg.prices[it.key])} placeholder={dollars(it.price_cents === null ? null : Number(it.price_cents))} aria-label={`Price for ${it.label}`} />
                                </label>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </Section>
          )}

          <Section title="3 · Terms">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="field"><span>Deposit %</span><input name="deposit" type="number" min={0} max={100} defaultValue={cfg.depositPercent} /></label>
              <label className="field"><span>Hourly rate $</span><input name="rate" inputMode="decimal" defaultValue={cfg.hourlyRateCents / 100} /></label>
              <label className="field"><span>Revision rounds</span><input name="rounds" type="number" min={0} max={6} defaultValue={cfg.revisionRounds} /></label>
              <label className="field"><span>Override total $</span><input name="total_override" inputMode="decimal" defaultValue={dollars(cfg.totalOverrideCents)} placeholder="auto" /></label>
              <label className="field"><span>Override monthly $</span><input name="monthly_override" inputMode="decimal" defaultValue={dollars(cfg.monthlyOverrideCents)} placeholder="auto" /></label>
              <label className="field"><span>Project</span>
                <select name="project_id" defaultValue={a.project_id}>{(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              </label>
              {families.includes('meta_ads') && (
                <label className="field"><span>Min. Meta ad budget $/mo</span><input name="ad_meta" inputMode="decimal" defaultValue={dollars(cfg.minAdMetaCents)} placeholder={dollars(MIN_AD_BUDGET_CENTS.meta)} /></label>
              )}
              {(families.includes('google_ads') || cfg.items.includes('ads_google_manage')) && (
                <label className="field"><span>Min. Google ad budget $/mo</span><input name="ad_google" inputMode="decimal" defaultValue={dollars(cfg.minAdGoogleCents)} placeholder={dollars(MIN_AD_BUDGET_CENTS.google)} /></label>
              )}
            </div>
            <label className="field mt-3"><span>Extra scope lines (one per line, printed in the contract)</span>
              <textarea name="custom" defaultValue={cfg.custom.join('\n')} placeholder="e.g. a bilingual menu page" />
            </label>
          </Section>

          {doc && (
            <Section title="Preview">
              {usesDraftWording && (
                <p className="mb-3 rounded-xl bg-amber-soft px-3 py-2 text-sm text-amber-t">
                  This contract includes sections JP hasn’t reviewed yet ({DRAFT_SECTIONS.join(', ')}). Read them before sending.
                </p>
              )}
              <pre className="whitespace-pre-wrap font-sans text-[0.95rem] leading-relaxed">{doc.text}</pre>
            </Section>
          )}
        </div>

        <aside className="lg:sticky lg:top-32 lg:self-start">
          <Section title="Summary">
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between"><dt>One-time total</dt><dd className="font-bold">{usd(t.total)}</dd></div>
              {t.total > 0 && <div className="flex justify-between text-graphite"><dt>Deposit ({t.depositPercent}%)</dt><dd>{usd(t.deposit)}</dd></div>}
              {t.final > 0 && <div className="flex justify-between text-graphite"><dt>Before launch</dt><dd>{usd(t.final)}</dd></div>}
              <div className="flex justify-between"><dt>Monthly</dt><dd className="font-bold">{usd(t.monthly)}</dd></div>
            </dl>
            {problems.length > 0 && (
              <ul className="mt-4 space-y-1 rounded-xl bg-red-soft p-3 text-sm text-red-t">
                {problems.map((p) => <li key={p}>• {p}</li>)}
              </ul>
            )}
            {sp.saved && !problems.length && <p className="mt-4 text-sm text-green-t">Saved.</p>}
            <button className="btn btn-ghost mt-4 w-full">Save</button>
          </Section>
        </aside>
      </form>
      <div className="mt-6 flex flex-wrap gap-3">
        <form action={sendAgreement}>
          <input type="hidden" name="id" value={id} />
          <button className="btn btn-primary" disabled={problems.length > 0}>Send to client</button>
        </form>
        <form action={voidAgreement}><input type="hidden" name="id" value={id} /><button className="btn btn-danger">Delete draft</button></form>
        {!members && <p className="self-center text-sm text-amber-t">Nobody from this business has portal access yet — invite them from the client page so they can sign.</p>}
      </div>
      <p className="mt-2 text-xs text-graphite">Save first — sending uses the last saved version.</p>
    </>
  );
}

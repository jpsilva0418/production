import { PageHeader, Section } from '@/components/ui';
import { requireAdmin } from '@/lib/auth';
import type { CatalogItem, CatalogPackage } from '@/lib/builder';
import { addItem, updateItem, updatePackage } from './actions';

export const metadata = { title: 'Prices & services' };
const d = (c: number | string | null) => (c === null ? '' : String(Number(c) / 100));
const FAMILY_TITLE: Record<string, string> = {
  website: 'Website',
  automation: 'Basic Automation',
  care: 'Care Plan',
  social: 'Social media (all posting plans)',
  meta_ads: 'Ads (all Meta plans)',
  google_ads: 'Google Ads on its own',
  marketing: 'SEO',
  extras: 'Add-ons',
};

function priceLabel(pk: CatalogPackage) {
  const parts: string[] = [];
  if (pk.setup_cents !== null) parts.push(`$${d(pk.setup_cents)} one-time`);
  if (pk.monthly_cents !== null) parts.push(`$${d(pk.monthly_cents)}/mo`);
  return parts.length ? parts.join(' · ') : 'priced per client';
}

function itemPrice(it: CatalogItem) {
  if (it.included) return 'Included';
  if (it.quote_later) return 'Quoted later';
  if (it.price_cents !== null) return `$${d(it.price_cents)}${it.unit === 'monthly' ? '/mo' : ''}`;
  return 'Priced per client';
}

export default async function Settings() {
  const { supabase } = await requireAdmin();
  const [{ data: p }, { data: i }] = await Promise.all([
    supabase.from('catalog_packages').select('*').order('sort'),
    supabase.from('catalog_items').select('*').order('sort'),
  ]);
  const pkgs = (p ?? []) as CatalogPackage[];
  const items = (i ?? []) as CatalogItem[];
  const families = [...new Set(items.map((x) => x.package_key))];
  return (
    <>
      <PageHeader
        title="Prices & services"
        sub="Defaults for new contracts. Changing a price here never changes a contract that was already sent."
      />
      <div className="space-y-6">
        <Section title="Packages">
          <div className="space-y-3">
            {pkgs.map((pk) => (
              <details key={pk.key} className="rounded-2xl border border-rule p-4">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                  <strong>
                    {pk.name}
                    {!pk.active && <span className="ml-2 text-xs text-graphite">(hidden)</span>}
                  </strong>
                  <span className="text-sm text-graphite">{priceLabel(pk)}</span>
                </summary>
                <form action={updatePackage} className="mt-4 grid gap-3 sm:grid-cols-4">
                  <input type="hidden" name="key" value={pk.key} />
                  <label className="field sm:col-span-2">
                    <span>Name</span>
                    <input name="name" defaultValue={pk.name} />
                  </label>
                  <label className="field">
                    <span>One-time $</span>
                    <input name="setup" inputMode="decimal" defaultValue={d(pk.setup_cents)} placeholder="per client" />
                  </label>
                  <label className="field">
                    <span>Monthly $</span>
                    <input name="monthly" inputMode="decimal" defaultValue={d(pk.monthly_cents)} placeholder="none" />
                  </label>
                  <label className="field sm:col-span-3">
                    <span>Short description (for you)</span>
                    <input name="description" defaultValue={pk.description} />
                  </label>
                  <label className="field">
                    <span>Minimum months</span>
                    <input name="min_months" type="number" min={0} max={24} defaultValue={pk.min_months} />
                  </label>
                  {(pk.grid_service || pk.contract_text) && (
                    <label className="field sm:col-span-4">
                      <span>What the contract says this plan includes</span>
                      <textarea name="contract_text" defaultValue={pk.contract_text} />
                    </label>
                  )}
                  <label className="flex items-center gap-2 text-sm font-semibold">
                    <input type="checkbox" name="active" defaultChecked={pk.active} /> Offer it
                  </label>
                  <div className="flex justify-end sm:col-span-3">
                    <button className="btn btn-primary btn-sm">Save package</button>
                  </div>
                </form>
              </details>
            ))}
          </div>
        </Section>

        {families.map((fam) => (
          <Section key={fam} title={`Checklist · ${FAMILY_TITLE[fam] ?? fam}`}>
            <ul className="space-y-2">
              {items
                .filter((x) => x.package_key === fam)
                .map((it) => (
                  <li key={it.key}>
                    <details className="rounded-xl border border-rule px-3 py-2">
                      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-sm">
                        <span className={it.active ? 'font-semibold' : 'text-graphite line-through'}>
                          {it.label}
                          {it.choice_group && <span className="ml-1 text-xs font-normal text-graphite">(pick-one group)</span>}
                        </span>
                        <span className="text-graphite">{itemPrice(it)}</span>
                      </summary>
                      <form action={updateItem} className="mt-3 grid gap-3 sm:grid-cols-4">
                        <input type="hidden" name="key" value={it.key} />
                        <label className="field sm:col-span-2">
                          <span>Checkbox label</span>
                          <input name="label" defaultValue={it.label} />
                        </label>
                        <label className="field">
                          <span>Price $ (add-ons)</span>
                          <input name="price" inputMode="decimal" defaultValue={d(it.price_cents)} placeholder="per client" />
                        </label>
                        <div className="flex flex-col justify-end gap-1 text-sm">
                          <label className="flex items-center gap-2">
                            <input type="checkbox" name="included" defaultChecked={it.included} /> Included in package
                          </label>
                          <label className="flex items-center gap-2">
                            <input type="checkbox" name="default_on" defaultChecked={it.default_on} /> Ticked by default
                          </label>
                          <label className="flex items-center gap-2">
                            <input type="checkbox" name="active" defaultChecked={it.active} /> Offer it
                          </label>
                        </div>
                        <label className="field sm:col-span-4">
                          <span>Contract wording</span>
                          <textarea name="contract_text" defaultValue={it.contract_text} />
                        </label>
                        <div className="flex justify-end sm:col-span-4">
                          <button className="btn btn-primary btn-sm">Save</button>
                        </div>
                      </form>
                    </details>
                  </li>
                ))}
            </ul>
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-semibold text-accent">+ Add a checkbox here</summary>
              <form action={addItem} className="mt-3 grid gap-3 sm:grid-cols-4">
                <input type="hidden" name="package_key" value={fam} />
                <label className="field sm:col-span-2">
                  <span>Label</span>
                  <input name="label" required />
                </label>
                <label className="field">
                  <span>Price $</span>
                  <input name="price" inputMode="decimal" />
                </label>
                <label className="field">
                  <span>Billed</span>
                  <select name="unit">
                    <option value="one_time">One-time</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </label>
                <label className="field sm:col-span-4">
                  <span>Contract wording</span>
                  <textarea name="contract_text" />
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="included" /> Included in package price
                </label>
                <div className="flex justify-end sm:col-span-3">
                  <button className="btn btn-primary btn-sm">Add</button>
                </div>
              </form>
            </details>
          </Section>
        ))}
      </div>
    </>
  );
}

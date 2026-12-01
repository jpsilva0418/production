// Turns a stored agreement config + the service catalog into the renderer's input, and
// reports anything that must be fixed before the contract can be sent.
import { type AgreementInput, applyBundles, choiceProblems, type PackageChoice, QUOTE_LATER, type ScopeLine } from './agreement';

export interface CatalogPackage {
  key: string;
  name: string;
  setup_cents: number | string | null;
  monthly_cents: number | string | null;
  replaces: string[];
  min_months: number;
  unlocks: string[];
  contract_text: string;
  grid_service: 'posting' | 'ads' | 'both' | null;
  grid_content: 'finished' | 'edit' | null;
  description: string;
  sort: number;
  active: boolean;
}
export interface CatalogItem {
  key: string;
  package_key: string;
  label: string;
  contract_text: string;
  included: boolean;
  price_cents: number | string | null;
  unit: 'one_time' | 'monthly';
  default_on: boolean;
  choice_group: string | null;
  quote_later: boolean;
  requires_item: string | null;
  sort: number;
  active: boolean;
}

export interface AgreementConfig {
  packages: string[];
  items: string[];
  /** Families unlocked at the last save — newly unlocked ones get their defaults ticked. */
  families?: string[];
  prices: Record<string, number>; // item key → cents (add-ons and quote-later items)
  packagePrices: Record<string, { setup?: number; monthly?: number }>;
  custom: string[];
  depositPercent: number;
  hourlyRateCents: number;
  revisionRounds: number;
  totalOverrideCents?: number | null;
  monthlyOverrideCents?: number | null;
  minAdMetaCents?: number | null;
  minAdGoogleCents?: number | null;
}

const n = (v: number | string | null | undefined) => (v === null || v === undefined || v === '' ? null : Number(v));

export function normalizeConfig(raw: unknown): AgreementConfig {
  const c = (raw ?? {}) as Partial<AgreementConfig>;
  return {
    packages: Array.isArray(c.packages) ? c.packages : [],
    items: Array.isArray(c.items) ? c.items : [],
    families: Array.isArray(c.families) ? c.families : [],
    prices: c.prices ?? {},
    packagePrices: c.packagePrices ?? {},
    custom: Array.isArray(c.custom) ? c.custom : [],
    depositPercent: Number.isFinite(c.depositPercent) ? Number(c.depositPercent) : 50,
    hourlyRateCents: Number.isFinite(c.hourlyRateCents) ? Number(c.hourlyRateCents) : 6000,
    revisionRounds: Number.isFinite(c.revisionRounds) ? Number(c.revisionRounds) : 2,
    totalOverrideCents: c.totalOverrideCents ?? null,
    monthlyOverrideCents: c.monthlyOverrideCents ?? null,
    minAdMetaCents: c.minAdMetaCents ?? null,
    minAdGoogleCents: c.minAdGoogleCents ?? null,
  };
}

export function unlockedFamilies(packages: string[], catalog: CatalogPackage[]): string[] {
  return [...new Set(catalog.filter((p) => packages.includes(p.key)).flatMap((p) => p.unlocks))];
}

/** Applies bundles and ticks the default items of any newly unlocked family. */
export function settle(cfg: AgreementConfig, pkgs: CatalogPackage[], items: CatalogItem[]) {
  const { selected, applied } = applyBundles(cfg.packages, pkgs.slice().sort((a, b) => a.sort - b.sort));
  const families = unlockedFamilies(selected, pkgs);
  const fresh = families.filter((f) => !(cfg.families ?? []).includes(f));
  const ticked = new Set(cfg.items.filter((k) => items.some((i) => i.key === k && families.includes(i.package_key))));
  for (const it of items) if (it.active && it.default_on && fresh.includes(it.package_key)) ticked.add(it.key);
  return { cfg: { ...cfg, packages: selected, items: [...ticked], families }, applied };
}

export function buildInput(
  cfg: AgreementConfig,
  pkgs: CatalogPackage[],
  items: CatalogItem[],
  who: { clientName: string; businessName: string; issuedOn: string },
): { input: AgreementInput; problems: string[] } {
  const problems: string[] = [];
  const chosen = pkgs.filter((p) => cfg.packages.includes(p.key)).sort((a, b) => a.sort - b.sort);
  if (chosen.length === 0) problems.push('Choose at least one package.');
  if (chosen.filter((p) => p.grid_service).length > 1) problems.push('Pick only one social/ads plan.');
  const packages: PackageChoice[] = chosen.map((p) => {
    const o = cfg.packagePrices[p.key] ?? {};
    const setup = o.setup ?? n(p.setup_cents);
    const monthly = o.monthly ?? n(p.monthly_cents);
    if (setup === null && monthly === null && !['extras'].includes(p.key)) problems.push(`Enter a price for ${p.name}.`);
    return {
      key: p.key,
      name: p.name,
      setupCents: setup ?? 0,
      monthlyCents: monthly ?? 0,
      minMonths: p.min_months,
      unlocks: p.unlocks,
      contractText: p.contract_text || undefined,
    };
  });
  const families = unlockedFamilies(cfg.packages, pkgs);
  const lines: ScopeLine[] = [];
  for (const it of items.slice().sort((a, b) => a.sort - b.sort)) {
    if (!cfg.items.includes(it.key) || !families.includes(it.package_key)) continue;
    let price = 0;
    if (!it.included) {
      const p = cfg.prices[it.key] ?? n(it.price_cents);
      if (p === null && !it.quote_later) problems.push(`Enter a price for “${it.label}”.`);
      price = p ?? 0;
    }
    lines.push({ key: it.key, packageKey: it.package_key, contractText: it.contract_text, unit: it.unit, priceCents: price });
  }
  problems.push(
    ...choiceProblems(
      cfg.items,
      items.filter((i) => i.active || cfg.items.includes(i.key)).map((i) => ({ key: i.key, packageKey: i.package_key, choiceGroup: i.choice_group, label: i.label, requiresItem: i.requires_item })),
      families,
    ),
  );
  return {
    input: {
      ...who,
      packages,
      lines,
      customLines: cfg.custom,
      totalOverrideCents: cfg.totalOverrideCents,
      monthlyOverrideCents: cfg.monthlyOverrideCents,
      depositPercent: cfg.depositPercent,
      hourlyRateCents: cfg.hourlyRateCents,
      revisionRounds: cfg.revisionRounds,
      minAdBudgetCents: {
        ...(cfg.minAdMetaCents ? { meta: cfg.minAdMetaCents } : {}),
        ...(cfg.minAdGoogleCents ? { google: cfg.minAdGoogleCents } : {}),
      },
    },
    problems,
  };
}

export { QUOTE_LATER };

export async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

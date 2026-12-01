import { describe, expect, it } from 'vitest';
import { renderAgreement } from './agreement';
import { buildInput, type CatalogItem, type CatalogPackage, normalizeConfig, settle } from './builder';

const P = (o: Partial<CatalogPackage> & { key: string }): CatalogPackage => ({
  name: o.key, setup_cents: null, monthly_cents: null, replaces: [], min_months: 0, unlocks: [o.key], contract_text: '',
  grid_service: null, grid_content: null, description: '', sort: 10, active: true, ...o,
});
const I = (o: Partial<CatalogItem> & { key: string; package_key: string }): CatalogItem => ({
  label: o.key, contract_text: o.key, included: true, price_cents: null, unit: 'one_time', default_on: false,
  choice_group: null, quote_later: false, requires_item: null, sort: 10, active: true, ...o,
});
const pkgs = [
  P({ key: 'website', setup_cents: 80000, sort: 10 }),
  P({ key: 'post_edit', setup_cents: 25000, monthly_cents: 60000, unlocks: ['social'], grid_service: 'posting', grid_content: 'edit', min_months: 3, sort: 41 }),
  P({ key: 'ads_edit', setup_cents: 50000, monthly_cents: 120000, unlocks: ['meta_ads'], grid_service: 'ads', grid_content: 'edit', min_months: 3, sort: 51 }),
  P({ key: 'both_edit', setup_cents: 50000, monthly_cents: 150000, unlocks: ['social', 'meta_ads'], replaces: ['post_edit', 'ads_edit'], grid_service: 'both', grid_content: 'edit', min_months: 3, sort: 61 }),
];
const items = [
  I({ key: 'web_home', package_key: 'website', default_on: true, contract_text: 'Home and About' }),
  I({ key: 'web_copy_client', package_key: 'website', choice_group: 'web_copy', default_on: true, label: 'Client text' }),
  I({ key: 'web_copy_jp', package_key: 'website', choice_group: 'web_copy', label: 'JP text' }),
  I({ key: 'web_logo', package_key: 'website', included: false, price_cents: 20000, contract_text: 'logo design' }),
  I({ key: 'web_store', package_key: 'website', included: false, price_cents: null, label: 'Online store' }),
  I({ key: 'web_photos_shoot', package_key: 'website', included: false, quote_later: true, contract_text: 'a shoot' }),
  I({ key: 'soc_setup', package_key: 'social', default_on: true, contract_text: 'profile setup' }),
];
const who = { clientName: 'Ana Example', businessName: 'Example Co', issuedOn: '2026-12-01' };

describe('contract builder', () => {
  it('ticks defaults of newly chosen packages and computes a clean website contract', () => {
    const { cfg } = settle({ ...normalizeConfig({}), packages: ['website'] }, pkgs, items);
    expect(cfg.items.sort()).toEqual(['web_copy_client', 'web_home']);
    const { input, problems } = buildInput(cfg, pkgs, items, who);
    expect(problems).toEqual([]);
    expect(renderAgreement(input).text).toContain('Total project fee is $800 USD');
  });

  it('does not re-tick defaults JP removed on a later save', () => {
    const first = settle({ ...normalizeConfig({}), packages: ['website'] }, pkgs, items).cfg;
    const again = settle({ ...first, items: ['web_copy_client'] }, pkgs, items).cfg;
    expect(again.items).toEqual(['web_copy_client']);
  });

  it('posting + ads with editing collapse into the bundle', () => {
    const { cfg, applied } = settle({ ...normalizeConfig({}), packages: ['post_edit', 'ads_edit'] }, pkgs, items);
    expect(applied).toEqual(['both_edit']);
    expect(cfg.packages).toEqual(['both_edit']);
    expect(cfg.items).toContain('soc_setup');
  });

  it('reports missing prices and broken choices; a blank shoot price is allowed', () => {
    const cfg = { ...normalizeConfig({}), packages: ['website'], items: ['web_home', 'web_store', 'web_photos_shoot'], families: ['website'] };
    const { problems, input } = buildInput(cfg, pkgs, items, who);
    expect(problems).toContain('Enter a price for “Online store”.');
    expect(problems).toContain('Pick exactly one of: Client text / JP text');
    expect(problems.some((p) => p.includes('shoot'))).toBe(false);
    expect(input.lines.find((l) => l.key === 'web_photos_shoot')?.priceCents).toBe(0);
  });

  it('honours per-client price overrides', () => {
    const cfg = { ...normalizeConfig({}), packages: ['website'], items: ['web_home', 'web_copy_jp', 'web_logo'], families: ['website'], packagePrices: { website: { setup: 60000 } }, prices: { web_logo: 15000 } };
    const { input, problems } = buildInput(cfg, pkgs, items, who);
    expect(problems).toEqual([]);
    expect(renderAgreement(input).text).toContain('Total project fee is $750 USD');
  });

  it('allows only one social/ads plan', () => {
    const cfg = { ...normalizeConfig({}), packages: ['post_edit', 'both_edit'], items: ['soc_setup'], families: ['social', 'meta_ads'] };
    expect(buildInput(cfg, pkgs, items, who).problems).toContain('Pick only one social/ads plan.');
  });
});

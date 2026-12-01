import { describe, expect, it } from 'vitest';
import { type AgreementInput, renderAgreement, totals } from './agreement';

const base: AgreementInput = {
  clientName: 'Ana Example',
  businessName: 'Example Studio',
  issuedOn: '2026-12-01',
  packages: [{ key: 'website', name: 'Website', unit: 'one_time', priceCents: 80000 }],
  lines: [
    { key: 'web_home_about', packageKey: 'website', contractText: 'logo-led Home and About sections', unit: 'one_time', priceCents: 0 },
    { key: 'web_contact', packageKey: 'website', contractText: 'a contact/inquiry form', unit: 'one_time', priceCents: 0 },
  ],
  customLines: [],
  depositPercent: 50,
  hourlyRateCents: 6000,
  revisionRounds: 2,
};

describe('agreement', () => {
  it('a website at the default price is $800 with a $400/$400 split', () => {
    expect(totals(base)).toMatchObject({ total: 80000, deposit: 40000, final: 40000, monthly: 0 });
    const { title, text } = renderAgreement(base);
    expect(title).toBe('Website Design Agreement');
    expect(text).toContain('Total project fee is $800 USD. $400 (50%) is due after signing');
    expect(text).toContain('Included: logo-led Home and About sections, and a contact/inquiry form.');
    expect(text).toContain('Two consolidated rounds');
    expect(text).toContain('standard rate $60/hour');
    expect(text).not.toContain('MONTHLY SERVICES');
  });

  it('adds packages, priced add-ons and a care plan', () => {
    const input: AgreementInput = {
      ...base,
      packages: [
        ...base.packages,
        { key: 'automation', name: 'Basic Automation', unit: 'one_time', priceCents: 50000 },
        { key: 'care', name: 'Care Plan', unit: 'monthly', priceCents: 2500 },
      ],
      lines: [
        ...base.lines,
        { key: 'add_logo', packageKey: 'extras', contractText: 'logo design', unit: 'one_time', priceCents: 15000 },
        { key: 'care_edits', packageKey: 'care', contractText: 'up to 3 content edits per month', unit: 'monthly', priceCents: 0 },
      ],
    };
    expect(totals(input)).toMatchObject({ total: 145000, deposit: 72500, monthly: 2500 });
    const { text } = renderAgreement(input);
    expect(text).toContain('MONTHLY FEE: $25 per month');
    expect(text).toContain('Included each month: up to 3 content edits per month.');
    expect(text).not.toContain('Included: logo-led Home and About sections, a contact/inquiry form, logo design, and up to 3');
  });

  it('honours per-client overrides and numbers sections in order', () => {
    const { text } = renderAgreement({ ...base, totalOverrideCents: 60000, revisionRounds: 1 });
    expect(text).toContain('Total project fee is $600 USD. $300 (50%)');
    expect(text).toContain('One consolidated round of reasonable in-scope design/content revisions is included');
    const numbers = [...text.matchAll(/^(\d{2}) {2}/gm)].map((m) => Number(m[1]));
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
  });

  it('a monthly-only agreement has no deposit language', () => {
    const { title, text } = renderAgreement({
      ...base,
      packages: [{ key: 'care', name: 'Care Plan', unit: 'monthly', priceCents: 2500 }],
      lines: [],
    });
    expect(title).toBe('Client Services Agreement');
    expect(text).not.toContain('DEPOSIT, CANCELLATION');
    expect(text).not.toContain('nonrefundable deposit');
    expect(text).toContain('PAYMENT TERMS: Monthly');
  });
});

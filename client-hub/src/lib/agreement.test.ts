import { describe, expect, it } from 'vitest';
import { type AgreementInput, applyBundles, choiceProblems, renderAgreement, totals } from './agreement';

const web = { key: 'website', name: 'Website', setupCents: 80000, monthlyCents: 0, minMonths: 0 };
const care = { key: 'care', name: 'Care Plan', setupCents: 0, monthlyCents: 2500, minMonths: 0 };
const base: AgreementInput = {
  clientName: 'Ana Example',
  businessName: 'Example Studio',
  issuedOn: '2026-12-01',
  packages: [web],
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
        { key: 'automation', name: 'Basic Automation', setupCents: 50000, monthlyCents: 0, minMonths: 0 },
        care,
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
      packages: [care],
      lines: [],
    });
    expect(title).toBe('Client Services Agreement');
    expect(text).not.toContain('DEPOSIT, CANCELLATION');
    expect(text).not.toContain('nonrefundable deposit');
    expect(text).toContain('PAYMENT TERMS: Monthly');
  });

  it('Meta + Google become Ads Duo: $800 setup, $1,500 a month, 3-month minimum', () => {
    const catalog = [
      { key: 'meta_ads', replaces: [] },
      { key: 'google_ads', replaces: [] },
      { key: 'ads_duo', replaces: ['meta_ads', 'google_ads'] },
    ];
    expect(applyBundles(['website', 'meta_ads', 'google_ads'], catalog)).toEqual({
      selected: ['website', 'ads_duo'],
      applied: ['ads_duo'],
    });
    expect(applyBundles(['meta_ads'], catalog).applied).toEqual([]);

    const input: AgreementInput = {
      ...base,
      packages: [{ key: 'ads_duo', name: 'Ads Duo', setupCents: 80000, monthlyCents: 150000, minMonths: 3, unlocks: ['meta_ads', 'google_ads'] }],
      lines: [],
      depositPercent: 100,
    };
    expect(totals(input)).toMatchObject({ total: 80000, monthly: 150000, deposit: 80000 });
    const { title, text } = renderAgreement(input);
    expect(title).toBe('Client Services Agreement');
    expect(text).toContain('PAYMENT TERMS: Paid in full upfront');
    expect(text).toContain('minimum term of 3 paid months');
    expect(text).toContain('ADVERTISING');
    expect(text).toContain('paid by Client directly to the platform');
  });

  it('a single ads package with a website keeps the 50/50 split on the combined setup', () => {
    const input: AgreementInput = {
      ...base,
      packages: [web, { key: 'meta_ads', name: 'Meta Ads', setupCents: 50000, monthlyCents: 90000, minMonths: 3 }],
    };
    expect(totals(input)).toMatchObject({ total: 130000, deposit: 65000, monthly: 90000 });
  });

  it('social: IG+FB, TikTok, I edit their footage = $700/month + $150 setup', () => {
    const input: AgreementInput = {
      ...base,
      packages: [{ key: 'social', name: 'Social Media Management', setupCents: 15000, monthlyCents: 30000, minMonths: 3 }],
      lines: [
        { key: 'soc_ig_fb', packageKey: 'social', contractText: 'posting to Instagram and Facebook', unit: 'monthly', priceCents: 0 },
        { key: 'soc_tiktok', packageKey: 'social', contractText: 'posting to TikTok', unit: 'monthly', priceCents: 10000 },
        { key: 'soc_src_edit', packageKey: 'social', contractText: 'editing Client-supplied raw footage', unit: 'monthly', priceCents: 30000 },
      ],
      depositPercent: 100,
    };
    expect(totals(input)).toMatchObject({ total: 15000, monthly: 70000 });
    const { text } = renderAgreement(input);
    expect(text).toContain('SOCIAL MEDIA');
    expect(text).toContain('will not ask for passwords');
    expect(text).not.toContain('PHOTO & VIDEO PRODUCTION');
    expect(text).toContain('minimum term of 3 paid months');
  });

  it('content source and posting frequency must each be picked exactly once', () => {
    const items = [
      { key: 'soc_src_client', packageKey: 'social', choiceGroup: 'social_content', label: 'Client sends' },
      { key: 'soc_src_film', packageKey: 'social', choiceGroup: 'social_content', label: 'I film' },
      { key: 'soc_freq_3', packageKey: 'social', choiceGroup: 'social_frequency', label: '3/wk' },
      { key: 'soc_freq_5', packageKey: 'social', choiceGroup: 'social_frequency', label: '5/wk' },
    ];
    expect(choiceProblems(['soc_src_client', 'soc_freq_3'], items, ['social'])).toEqual([]);
    expect(choiceProblems(['soc_src_client', 'soc_src_film', 'soc_freq_3'], items, ['social'])).toHaveLength(1);
    expect(choiceProblems(['soc_src_client'], items, ['social'])).toEqual(['Pick exactly one of: 3/wk / 5/wk']);
    expect(choiceProblems([], items, ['website'])).toEqual([]);
  });

  it('promises a preview in 2–3 weeks, or 7 days with rush; late invoices pause work after 7 days with no fee', () => {
    const normal = renderAgreement(base).text;
    expect(normal).toContain('within 2 to 3 weeks after this agreement is signed and the deposit is paid');
    expect(normal).toContain('more than 7 days past due, Designer may pause work');
    expect(normal).toContain('no late fee is charged');
    expect(normal).not.toMatch(/late fee of|\$\d+ late/);
    const rushed = renderAgreement({
      ...base,
      lines: [...base.lines, { key: 'web_rush', packageKey: 'website', contractText: 'rush delivery', unit: 'one_time', priceCents: 20000 }],
    });
    expect(rushed.text).toContain('within 7 calendar days after this agreement is signed, the deposit is paid, and complete materials are received');
    expect(totals({ ...base, lines: [...base.lines, { key: 'web_rush', packageKey: 'website', contractText: 'x', unit: 'one_time', priceCents: 20000 }] }).total).toBe(100000);
  });

  it('a domain JP registers is added at cost on top', () => {
    const withDomain: AgreementInput = {
      ...base,
      lines: [...base.lines, { key: 'web_domain_buy', packageKey: 'website', contractText: "registration of a new domain in Client's name", unit: 'one_time', priceCents: 1800 }],
    };
    expect(totals(withDomain)).toMatchObject({ total: 81800, deposit: 40900 });
  });

  it('a shoot is listed in scope but quoted later: no price, and a production section explains it', () => {
    const input: AgreementInput = {
      ...base,
      lines: [...base.lines, { key: 'web_photos_shoot', packageKey: 'website', contractText: 'a professional photo and/or video shoot', unit: 'one_time', priceCents: 0 }],
    };
    expect(totals(input).total).toBe(80000);
    const { text } = renderAgreement(input);
    expect(text).toContain('PHOTO & VIDEO PRODUCTION');
    expect(text).toContain('nothing is booked until Client approves it');
    expect(text).toContain('approving a quote in the client portal');
  });

  it('a shoot with a known price goes into the total instead of a later quote', () => {
    const input: AgreementInput = {
      ...base,
      lines: [...base.lines, { key: 'web_photos_shoot', packageKey: 'website', contractText: 'a professional photo and/or video shoot', unit: 'one_time', priceCents: 50000 }],
    };
    expect(totals(input).total).toBe(130000);
    const { text } = renderAgreement(input);
    expect(text).toContain('included at the agreed price above');
    expect(text).not.toContain('nothing is booked until Client approves it');
  });

  it('shoot cadence is required only when a hired crew films', () => {
    const items = [
      { key: 'soc_src_client', packageKey: 'social', choiceGroup: 'social_content', label: 'Client sends' },
      { key: 'soc_src_film', packageKey: 'social', choiceGroup: 'social_content', label: 'Hired crew' },
      { key: 'soc_shoot_q3', packageKey: 'social', choiceGroup: 'social_shoot_cadence', label: 'Every 3 months', requiresItem: 'soc_src_film' },
      { key: 'soc_shoot_q1', packageKey: 'social', choiceGroup: 'social_shoot_cadence', label: 'Monthly', requiresItem: 'soc_src_film' },
    ];
    expect(choiceProblems(['soc_src_client'], items, ['social'])).toEqual([]);
    expect(choiceProblems(['soc_src_film'], items, ['social'])).toEqual(['Pick exactly one of: Every 3 months / Monthly']);
    expect(choiceProblems(['soc_src_film', 'soc_shoot_q3'], items, ['social'])).toEqual([]);
  });

  it('a social plan with a hired crew says each shoot is quoted separately', () => {
    const { text } = renderAgreement({
      ...base,
      packages: [{ key: 'social', name: 'Social', setupCents: 15000, monthlyCents: 30000, minMonths: 3 }],
      lines: [
        { key: 'soc_src_film', packageKey: 'social', contractText: 'on-site filming by a third-party videographer', unit: 'monthly', priceCents: 30000 },
        { key: 'soc_shoot_q3', packageKey: 'social', contractText: 'one third-party content shoot every 3 months', unit: 'monthly', priceCents: 0 },
      ],
    });
    expect(text).toContain('PHOTO & VIDEO PRODUCTION');
    expect(text).toContain('nothing is booked until Client approves it');
  });

  it('ads state the minimum ad budget: Google $900, Meta $500', () => {
    const both = renderAgreement({
      ...base,
      packages: [
        { key: 'both_edit', name: 'Posting + Ads', setupCents: 50000, monthlyCents: 150000, minMonths: 3, unlocks: ['social', 'meta_ads'], contractText: 'posting and Meta advertising' },
      ],
      lines: [{ key: 'ads_google_manage', packageKey: 'meta_ads', contractText: 'monthly Google Ads management alongside Meta', unit: 'monthly', priceCents: 60000 }],
    }).text;
    expect(both).toContain('minimum monthly ad budget of $500 on Meta, and $900 on Google');
    expect(both).toContain('SOCIAL MEDIA');
    expect(both).toContain('Included each month: posting and Meta advertising, and monthly Google Ads management alongside Meta.');
    const googleOnly = renderAgreement({
      ...base,
      packages: [{ key: 'google_ads', name: 'Google Ads', setupCents: 50000, monthlyCents: 90000, minMonths: 3 }],
      lines: [],
    }).text;
    expect(googleOnly).toContain('minimum monthly ad budget of $900 on Google;');
    expect(googleOnly).not.toContain('on Meta');
    const postingOnly = renderAgreement({
      ...base,
      packages: [{ key: 'post_finished', name: 'Posting', setupCents: 25000, monthlyCents: 30000, minMonths: 3, unlocks: ['social'] }],
      lines: [],
    }).text;
    expect(postingOnly).not.toContain('ADVERTISING');
  });
});

// Renders JP Silva Digital's master Website Design Agreement from a per-client config.
//
// Sections 01–09 follow the agreement JP issued in November 2026 (fixed terms), with the
// scope sentence built from the ticked catalog items and every money figure computed here.
// The output is plain text: it is what gets frozen (and fingerprinted) when the agreement
// is sent, and what the client signs.
//
// "MONTHLY SERVICES" is NEW wording drafted for the care plan / marketing retainers and has
// not yet been reviewed by JP — see DRAFT_SECTIONS.

export interface ScopeLine {
  key: string;
  packageKey: string;
  contractText: string;
  unit: 'one_time' | 'monthly';
  /** Extra charge for this line on top of package prices (0 when included). */
  priceCents: number;
}

export interface AgreementInput {
  clientName: string;
  businessName: string;
  issuedOn: string; // YYYY-MM-DD
  /** Packages selected, with the prices agreed for this client. */
  packages: PackageChoice[];
  lines: ScopeLine[];
  /** Free-text scope lines JP typed for this client. */
  customLines: string[];
  /** Overrides; when omitted the totals are the sum of packages + priced lines. */
  totalOverrideCents?: number | null;
  monthlyOverrideCents?: number | null;
  depositPercent: number; // 0–100, default 50
  /** Per-client overrides of MIN_AD_BUDGET_CENTS. */
  minAdBudgetCents?: { meta?: number; google?: number };
  hourlyRateCents: number; // default 6000
  revisionRounds: number; // default 2
}

export interface PackageChoice {
  key: string;
  name: string;
  setupCents: number;
  monthlyCents: number;
  /** Minimum paid months for the monthly part (ads: 3). */
  minMonths: number;
  /** Checklist families the package opens (defaults to [key]). Drives which contract
   *  sections apply: 'website', 'social', 'meta_ads', 'google_ads'. */
  unlocks?: string[];
  /** Scope sentence for the package itself (social/ads plans describe what is included). */
  contractText?: string;
}

/** Minimum monthly ad budgets, paid by Client directly to the platform (JP 2026-12-01:
 *  Google $900; Meta $500 is Claude's recommendation pending JP's confirmation). */
export const MIN_AD_BUDGET_CENTS = { meta: 50000, google: 90000 };


export const DRAFT_SECTIONS = ['MONTHLY SERVICES', 'ADVERTISING', 'SOCIAL MEDIA', 'PHOTO & VIDEO PRODUCTION'] as const;

/** Third-party shoot items. With a price entered, the shoot is part of the contract total;
 *  left at 0 it is quoted later through a portal change order. JP decides per client. */
export const QUOTE_LATER = ['web_photos_shoot', 'soc_src_film', 'soc_shoot_q3', 'soc_shoot_q2', 'soc_shoot_q1'];

/** Items that share a choice_group are alternatives: exactly one must be ticked when any
 *  item of the group's package is in play. Returns a message per broken group. */
export function choiceProblems(
  ticked: string[],
  items: { key: string; packageKey: string; choiceGroup: string | null; label: string; requiresItem?: string | null }[],
  packages: string[],
): string[] {
  const groups = new Map<string, { pkg: string; labels: string[]; picked: number }>();
  for (const it of items) {
    if (!it.choiceGroup || !packages.includes(it.packageKey)) continue;
    if (it.requiresItem && !ticked.includes(it.requiresItem)) continue;
    const g = groups.get(it.choiceGroup) ?? { pkg: it.packageKey, labels: [], picked: 0 };
    g.labels.push(it.label);
    if (ticked.includes(it.key)) g.picked += 1;
    groups.set(it.choiceGroup, g);
  }
  const out: string[] = [];
  for (const g of groups.values()) {
    if (g.picked !== 1) out.push(`Pick exactly one of: ${g.labels.join(' / ')}`);
  }
  return out;
}

/**
 * Swaps individual packages for a bundle that combines them all (Meta Ads + Google Ads →
 * Ads Duo). Returns the new selection and the bundles applied, so the CRM can tell JP.
 */
export function applyBundles(
  selected: string[],
  catalog: { key: string; replaces: string[] }[],
): { selected: string[]; applied: string[] } {
  let out = [...new Set(selected)];
  const applied: string[] = [];
  for (const b of catalog) {
    if (b.replaces.length && b.replaces.every((k) => out.includes(k))) {
      out = out.filter((k) => !b.replaces.includes(k));
      if (!out.includes(b.key)) out.push(b.key);
      applied.push(b.key);
    }
  }
  return { selected: out, applied };
}

export function totals(input: AgreementInput) {
  const sum = (unit: 'one_time' | 'monthly') =>
    input.packages.reduce((n, p) => n + (unit === 'one_time' ? p.setupCents : p.monthlyCents), 0) +
    input.lines.filter((l) => l.unit === unit).reduce((n, l) => n + l.priceCents, 0);
  const total = input.totalOverrideCents ?? sum('one_time');
  const monthly = input.monthlyOverrideCents ?? sum('monthly');
  const pct = Math.min(100, Math.max(0, Math.round(input.depositPercent)));
  const deposit = Math.round((total * pct) / 100);
  return { total, monthly, deposit, final: total - deposit, depositPercent: pct };
}

export const usd = (cents: number) =>
  `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'];
const numberWord = (n: number) => WORDS[n] ?? String(n);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function longDate(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`);
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function list(items: string[]) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

export function renderAgreement(input: AgreementInput): { title: string; text: string } {
  const t = totals(input);
  const families = new Set(input.packages.flatMap((p) => p.unlocks ?? [p.key]));
  const hasWebsite = families.has('website');
  const meta = families.has('meta_ads');
  const google = families.has('google_ads') || input.lines.some((l) => l.key === 'ads_google_manage');
  const ads = meta || google;
  const social = families.has('social');
  const work = hasWebsite ? 'site' : ads ? 'campaigns' : 'work';
  const minMonths = Math.max(0, ...input.packages.filter((p) => p.monthlyCents > 0).map((p) => p.minMonths));
  const pkgText = (monthly: boolean) =>
    input.packages.filter((p) => p.contractText && p.monthlyCents > 0 === monthly).map((p) => p.contractText as string);
  const oneTime = [
    ...pkgText(false),
    ...input.lines.filter((l) => l.unit === 'one_time').map((l) => l.contractText),
    ...input.customLines.map((s) => s.trim()).filter(Boolean),
  ];
  const monthlyLines = [...pkgText(true), ...input.lines.filter((l) => l.unit === 'monthly').map((l) => l.contractText)];
  const hasMonthly = t.monthly > 0 || monthlyLines.length > 0;
  const title = hasWebsite ? 'Website Design Agreement' : 'Client Services Agreement';
  const rate = usd(input.hourlyRateCents);
  const s: string[] = [];
  let n = 0;
  const section = (heading: string, body: string) => {
    n += 1;
    s.push(`${String(n).padStart(2, '0')}  ${heading}\n${body}`);
  };

  const payTerms =
    t.total > 0
      ? t.depositPercent === 100
        ? 'Paid in full upfront'
        : `${t.depositPercent}% upfront • ${100 - t.depositPercent}% before launch`
      : 'Monthly';

  s.push(
    [
      title.toUpperCase(),
      `ISSUED • ${longDate(input.issuedOn)}`,
      '',
      `CLIENT / BUSINESS: ${input.clientName} | ${input.businessName}`,
      'DESIGNER: JP Silva Digital',
      ...(t.total > 0 ? [`TOTAL FIXED FEE: ${usd(t.total)}`] : []),
      ...(hasMonthly ? [`MONTHLY FEE: ${usd(t.monthly)} per month`] : []),
      `PAYMENT TERMS: ${payTerms}`,
    ].join('\n'),
  );

  section(
    'PROJECT SCOPE',
    `Designer will ${hasWebsite ? 'design and build the agreed responsive website from the approved preview and confirmed written change list' : ads ? 'set up and manage the agreed advertising campaigns' : social ? 'manage the agreed social media services' : 'deliver the agreed services'}. ` +
      (oneTime.length ? `Included: ${list(oneTime)}. ` : '') +
      'Work not listed or approved in writing is outside the fixed fee.',
  );

  if (t.total > 0) {
    section(
      'PRICE & PAYMENT',
      t.depositPercent >= 100
        ? `Total project fee is ${usd(t.total)} USD, due after signing and before paid work begins. If any invoice is more than 7 days past due, Designer may pause work and withhold launch/handoff until it is paid; no late fee is charged.`
        : `Total project fee is ${usd(t.total)} USD. ${usd(t.deposit)} (${t.depositPercent}%) is due after signing and before remaining paid development begins; it is credited toward the total. ` +
            `The final ${usd(t.final)} (${100 - t.depositPercent}%) is due after delivery of a materially complete ${work}, the agreed review and correction of in-scope issues, and before public launch, source transfer, or handoff. ` +
            'The final invoice is due within 7 calendar days unless a different due date is agreed in writing. If any invoice is more than 7 days past due, Designer may pause work and withhold launch/handoff until it is paid; no late fee is charged.',
    );
  }

  section(
    'REVISIONS & CHANGE REQUESTS',
    `${cap(numberWord(input.revisionRounds))} consolidated round${input.revisionRounds === 1 ? '' : 's'} of reasonable in-scope design/content revisions ${input.revisionRounds === 1 ? 'is' : 'are'} included after this agreement; earlier free-demo feedback does not count. ` +
      'Within 7 business days of each review request, Client will send one clear, combined list of changes. Corrections needed to deliver the written scope or fix reproducible defects are not charged or counted as a revision round. ' +
      'Additional rounds, major redesigns, new pages, integrations or changed objectives require a written change order. ' +
      `Optional extra work is quoted in advance (standard rate ${rate}/hour unless otherwise agreed), and proceeds only after Client approves the cost.`,
  );

  const rush = input.lines.some((l) => l.key === 'web_rush');
  section(
    'CLIENT INPUT & SCHEDULE',
    'Client will supply accurate service details, brand files, authorized images/videos, approved reviews, links, relevant business copy, and necessary domain/service-provider access. ' +
      'Client confirms it has rights to content supplied. Use provider invitations or delegated access rather than emailing passwords. ' +
      (hasWebsite
        ? rush
          ? 'Rush delivery: Designer will deliver a ready-for-approval preview within 7 calendar days after this agreement is signed, the deposit is paid, and complete materials are received. '
          : 'Designer will deliver a ready-for-approval preview within 2 to 3 weeks after this agreement is signed and the deposit is paid. '
        : 'Project timing begins after signing and the initial payment. ') +
      'Delays in Client materials, access or feedback extend the schedule by the same amount of time. ' +
      'If a later photo shoot or other delivery date is agreed in writing, inactivity deadlines begin only after that date or a new specific materials request.',
  );

  section(
    'INACTIVITY, PAUSE & RESTART',
    'If Client fails to respond to a specific request for required materials or feedback, Designer may send a reminder after 7 calendar days and a written pause notice after 14 calendar days; the project may then pause and its schedule is suspended. ' +
      'If the same inactivity reaches 30 calendar days, a $100 administrative reactivation/rescheduling fee is payable only if Client elects to resume, reflecting the anticipated restart effort, subject to applicable law. ' +
      'After 60 calendar days of inactivity, Designer may issue a final 7-day notice and close the project if no response follows. A closed project requires a new quote to restart. ' +
      'No uncompleted final balance becomes automatically due merely because of inactivity. Agreed future asset dates do not count as inactivity.',
  );

  section(
    'FINAL REVIEW & COMPLETION',
    'Designer will send a ready-for-approval preview and describe what was completed. Client has 7 business days to report specific missing in-scope deliverables or defects in writing. ' +
      'Designer will correct substantiated in-scope deficiencies at no additional cost. If Client does not respond, Designer will send a further written reminder and allow 5 additional business days. ' +
      `If the agreed scope is materially complete and no specific unresolved in-scope deficiencies are identified, the work may be treated as accepted for invoicing; launch or transfer still requires full payment and agreed authorization. ` +
      'Aesthetic preference alone does not create unlimited revisions. Correctable defects reported within 14 days after launch remain covered.',
  );

  if (t.total > 0 && t.depositPercent > 0) {
    section(
      'DEPOSIT, CANCELLATION & NONPAYMENT',
      `The ${t.depositPercent}% initial payment reserves production capacity and covers project planning and design work. ` +
        'After Designer begins the agreed paid work, that deposit is earned and nonrefundable if Client cancels, changes direction, stops responding or simply prefers a different style, except to the extent a refund is required by law or because Designer materially fails to perform. ' +
        'Client may cancel by written notice; the unpaid final balance is not automatically due for unfinished work. ' +
        'If agreed work has been materially completed and the final payment obligation has matured under the Final Review section, that amount remains due. No part of this section waives rights or remedies that cannot lawfully be waived.',
    );
  }

  section(
    'OWNERSHIP, THIRD PARTIES & LIMITS',
    `After payment in full, Client receives the agreed final ${work} and the right to use it. Client keeps its own branding, materials and domain; Designer retains pre-existing templates, reusable tools/code and know-how, licensing the embedded components needed to operate the delivered ${work}. ` +
      'Hosting, domain renewals, email services, booking subscriptions, advertising spend, ongoing edits, and ongoing SEO are separate unless expressly included. SEO setup does not guarantee rankings or leads. ' +
      'Material site delivery and ownership/hosting arrangement will be confirmed before launch. Public portfolio use of Client media requires permission.',
  );

  if (hasMonthly) {
    section(
      'MONTHLY SERVICES',
      `Monthly services cost ${usd(t.monthly)} per month, billed monthly in advance, beginning at launch or on the start date agreed in writing. ` +
        (minMonths > 0
          ? `Monthly services have a minimum term of ${minMonths} paid months, after which they continue month to month. `
          : '') +
        (monthlyLines.length ? `Included each month: ${list(monthlyLines)}. ` : '') +
        'Requests beyond the monthly allowance are quoted in advance at the standard rate before work begins. ' +
        'Advertising spend and third-party fees (domain, email, phone/text, booking or other subscriptions) are paid directly by Client. ' +
        `Either party may end monthly services by written notice before the next billing date${minMonths > 0 ? ' once the minimum term is complete' : ''}; a month already billed is not refunded. If a monthly payment is more than 7 days late, Designer may pause monthly services until it is paid; no late fee is charged.`,
    );
  }

  const shoot = input.lines.filter((l) => QUOTE_LATER.includes(l.key));
  if (shoot.length) {
    // Monthly cadence lines are always quoted per shoot; a one-time website shoot may be priced now.
    const priced = shoot.every((l) => l.priceCents > 0 || l.unit === 'monthly') && shoot.some((l) => l.priceCents > 0 && l.unit === 'one_time');
    section(
      'PHOTO & VIDEO PRODUCTION',
      'Photo and video shoots are produced by a third-party photographer or videographer that Designer arranges and directs. ' +
        (priced
          ? 'The shoot described in the scope is included at the agreed price above, which is paid in full before the shoot is booked. Additional shoots are quoted separately in writing. '
          : 'Their cost is not included in any fee above: once the crew and date are known, Designer sends a written shoot quote (through the client portal or by email), and nothing is booked until Client approves it. An approved shoot quote is paid in full before the shoot. ') +
        'A shoot cancelled or rescheduled by Client with less than 48 hours\' notice may forfeit the crew\'s fees under their terms. ' +
        'Client arranges access to the location and any permissions or releases from people who appear on camera. Designer delivers the edited selections agreed in the quote; raw files are delivered only if the quote says so.',
    );
  }

  if (social) {
    section(
      'SOCIAL MEDIA',
      'Client keeps ownership of its social media accounts and grants Designer access through each platform\'s partner or manager tools; Designer will not ask for passwords. ' +
        'Accounts that Designer creates for Client are registered to Client and handed over on request. ' +
        'Client supplies content, approvals and business information in time for the agreed schedule; a post that cannot go out because content or an approval was not received does not carry over. ' +
        'Posts follow a content plan Client may review; Client is responsible for the accuracy of offers, prices and claims, and for permission to show people, products and locations in supplied media. ' +
        'Designer does not guarantee followers, reach, engagement, leads or sales, and paid promotion is separate unless expressly included. Platforms control delivery and policies.',
    );
  }

  if (ads) {
    const budget = { ...MIN_AD_BUDGET_CENTS, ...input.minAdBudgetCents };
    const mins = [
      ...(meta ? [`${usd(budget.meta)} on Meta`] : []),
      ...(google ? [`${usd(budget.google)} on Google`] : []),
    ];
    section(
      'ADVERTISING',
      'Advertising spend is paid by Client directly to the platform (Meta and/or Google) using Client\'s own payment method and is separate from Designer\'s fees. ' +
        `Client agrees to a minimum monthly ad budget of ${list(mins)}; below that, campaigns cannot gather enough data to be managed meaningfully, and Designer may pause management until the budget is restored. ` +
        'Client owns its ad accounts and grants Designer partner/manager access; Designer will not ask for passwords. ' +
        'Client approves the monthly ad budget and may change it with written notice. Ads must follow each platform\'s policies, and approval, delivery and costs are controlled by the platform. ' +
        'Campaigns need time to learn and optimize; Designer does not guarantee clicks, leads, sales, rankings or a return on ad spend. ' +
        'Client is responsible for the accuracy of offers, prices and claims shown in its ads, and for answering the leads they generate.',
    );
  }

  section(
    'AGREEMENT & ELECTRONIC ACCEPTANCE',
    "This agreement and the agreed written scope are the parties' project terms. Changes must be approved in writing, including by email or by approving a quote in the client portal. " +
      'Massachusetts law governs, subject to applicable mandatory protections. Client accepts the stated terms by signing below or electronically; ' +
      'Designer offers these terms by issuing this agreement and accepts by beginning paid work after receipt of the signed agreement' +
      (t.total > 0 && t.depositPercent > 0 ? ' and deposit' : '') +
      '. These terms do not retroactively alter payments or work governed by a different earlier agreement without Client consent.',
  );

  s.push(
    'CLIENT ACCEPTANCE\nI have read and agree to the described scope, payment terms' +
      (t.total > 0 && t.depositPercent > 0 ? ', nonrefundable deposit policy' : '') +
      ', revisions, and project pause/restart rules.',
  );

  return { title, text: s.join('\n\n') };
}

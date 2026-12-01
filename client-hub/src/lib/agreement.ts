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
  /** Package keys selected, e.g. ['website', 'care']. */
  packages: { key: string; name: string; unit: 'one_time' | 'monthly'; priceCents: number }[];
  lines: ScopeLine[];
  /** Free-text scope lines JP typed for this client. */
  customLines: string[];
  /** Overrides; when omitted the totals are the sum of packages + priced lines. */
  totalOverrideCents?: number | null;
  monthlyOverrideCents?: number | null;
  depositPercent: number; // 0–100, default 50
  hourlyRateCents: number; // default 6000
  revisionRounds: number; // default 2
}

export const DRAFT_SECTIONS = ['MONTHLY SERVICES'] as const;

export function totals(input: AgreementInput) {
  const sum = (unit: 'one_time' | 'monthly') =>
    input.packages.filter((p) => p.unit === unit).reduce((n, p) => n + p.priceCents, 0) +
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
  const hasWebsite = input.packages.some((p) => p.key === 'website');
  const work = hasWebsite ? 'site' : 'work';
  const oneTime = [
    ...input.lines.filter((l) => l.unit === 'one_time').map((l) => l.contractText),
    ...input.customLines.map((s) => s.trim()).filter(Boolean),
  ];
  const monthlyLines = input.lines.filter((l) => l.unit === 'monthly').map((l) => l.contractText);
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
    `Designer will ${hasWebsite ? 'design and build the agreed responsive website from the approved preview and confirmed written change list' : 'deliver the agreed services'}. ` +
      (oneTime.length ? `Included: ${list(oneTime)}. ` : '') +
      'Work not listed or approved in writing is outside the fixed fee.',
  );

  if (t.total > 0) {
    section(
      'PRICE & PAYMENT',
      t.depositPercent >= 100
        ? `Total project fee is ${usd(t.total)} USD, due after signing and before paid work begins. Designer may pause unpaid work and withhold launch/handoff until all due amounts are paid.`
        : `Total project fee is ${usd(t.total)} USD. ${usd(t.deposit)} (${t.depositPercent}%) is due after signing and before remaining paid development begins; it is credited toward the total. ` +
            `The final ${usd(t.final)} (${100 - t.depositPercent}%) is due after delivery of a materially complete ${work}, the agreed review and correction of in-scope issues, and before public launch, source transfer, or handoff. ` +
            'The final invoice is due within 7 calendar days unless a different due date is agreed in writing. Designer may pause unpaid work and withhold launch/handoff until all due amounts are paid.',
    );
  }

  section(
    'REVISIONS & CHANGE REQUESTS',
    `${cap(numberWord(input.revisionRounds))} consolidated round${input.revisionRounds === 1 ? '' : 's'} of reasonable in-scope design/content revisions ${input.revisionRounds === 1 ? 'is' : 'are'} included after this agreement; earlier free-demo feedback does not count. ` +
      'Within 7 business days of each review request, Client will send one clear, combined list of changes. Corrections needed to deliver the written scope or fix reproducible defects are not charged or counted as a revision round. ' +
      'Additional rounds, major redesigns, new pages, integrations or changed objectives require a written change order. ' +
      `Optional extra work is quoted in advance (standard rate ${rate}/hour unless otherwise agreed), and proceeds only after Client approves the cost.`,
  );

  section(
    'CLIENT INPUT & SCHEDULE',
    'Client will supply accurate service details, brand files, authorized images/videos, approved reviews, links, relevant business copy, and necessary domain/service-provider access. ' +
      'Client confirms it has rights to content supplied. Use provider invitations or delegated access rather than emailing passwords. ' +
      'Project timing begins after signing, deposit, and needed materials; delays in these items extend the schedule. ' +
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
        (monthlyLines.length ? `Included each month: ${list(monthlyLines)}. ` : '') +
        'Requests beyond the monthly allowance are quoted in advance at the standard rate before work begins. ' +
        'Advertising spend and third-party fees (domain, email, phone/text, booking or other subscriptions) are paid directly by Client. ' +
        'Either party may end monthly services by written notice before the next billing date; a month already billed is not refunded. If a monthly payment is more than 14 days late, Designer may pause monthly services until it is paid.',
    );
  }

  section(
    'AGREEMENT & ELECTRONIC ACCEPTANCE',
    "This agreement and the agreed written scope are the parties' project terms. Changes must be approved in writing (including email or the client portal). " +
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

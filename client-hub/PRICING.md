# JP Silva Digital — pricing & contract decisions

Source of truth for the service catalog seeded in `supabase/migrations/0002_service_catalog.sql`.
Every price is a **default**: the CRM lets JP override it per client before the contract is sent.

## Set by JP (2026-12-01)
| Package | Setup | Monthly | Min. term |
|---|---|---|---|
| Website | $800 | — | — |
| Basic Automation | $500 | — | — |
| Care Plan (hosting + 3 edits/month) | — | $25 | — |
| Meta Ads management | $500 | $900 | 3 months* |
| Google Ads management | $500 | $900 | 3 months* |

Contract terms: JP's Website Design Agreement (Nov 2026) — 50/50 payment, 2 revision rounds,
$60/hour extra work, 7/14/30/60-day inactivity rules, Massachusetts law. Encoded in
`src/lib/agreement.ts`.

## Set by JP (2026-12-01, second pass)
| Item | Decision |
|---|---|
| Website text | No extra charge. Required choice: client provides it, or JP writes it from their bio/info |
| Logo design | $200 |
| Photos | Required choice: client's photos, stock photos, or a professional shoot |

## Set by JP (2026-12-01, third pass)
| Item | Decision |
|---|---|
| Domain | Client already owns one: no charge. JP registers it: actual registrar cost added on top (registered in the client's name; renewals paid by client) |
| Delivery | Ready-for-approval preview within 2–3 weeks after signing (+ deposit, which is due on signing); client delays extend it |
| Rush | 7 days, +$200; the 7 days start once complete materials are in |
| Late invoices | Work pauses after 7 days past due; no late fee, ever |
| Card processing fees | Absorbed by JP for now; nothing about them in the contract |

## Photo & video shoots (JP + Claude, 2026-12-01)
JP hires the photographer/videographer, so the price is unknown when the contract is signed.
**Decision: no contract amendment, and JP chooses per client.** If the price is known when the contract is built, he enters it and it is part of the signed total. If not (the default), the agreement lists the shoot and its PHOTO & VIDEO
PRODUCTION section says it is quoted separately. When the crew's price is known, JP sends a
shoot quote in the portal (a `production` request with a quote); the client's Approve is the
written approval, bills it, and the quote is paid before booking. JP prices each quote
(crew cost + his own coordination — Claude suggests about $100, JP's call per job).

## Social media content from a hired crew (Claude's recommendation, JP 2026-12-01 asked)
Crews cost roughly $500–$1,500+ per shoot, so shoots are **batched into a content bank**:
one ~2-hour shoot aims for 10–15 short videos + 25–40 photos, which covers 2–3 months at
3 posts/week. Cadence is a required choice when "Hired crew films" is ticked: every 3 months
(default), every 2 months, or monthly. Every shoot is quoted separately (price blank).
The $300/month covers JP's editing and posting: 3 posts/week ≈ 12/month (≤ 8 videos + photo
posts); 5 posts/week ≈ 21/month (≤ 12 videos), +$150. Budget alternative: the client films on
their phone from JP's shot list ("client sends raw footage", $300/month, no crew cost).

## Minimum ad budgets (paid by the client directly to the platform)
| Platform | Minimum per month | Status |
|---|---|---|
| Google Ads | $900 | JP, 2026-12-01 |
| Meta (Facebook + Instagram) | $500 | Claude's recommendation, awaiting JP |
The ADVERTISING section states them; below the minimum JP may pause management.

## Recommended by Claude — awaiting JP's confirmation
| Item | Default | Why |
|---|---|---|
| **Ads Duo** (Meta + Google) | $800 setup, $1,500/month | 17% off monthly; one shared strategy and report keeps margin |
| *3-month minimum on ads and social | — | campaigns need 4–8 weeks to learn |
| Social Media Management | $150 setup, $300/month incl. Instagram + Facebook | cross-posting makes IG+FB one job |
| Each extra platform | +$100/month | TikTok, LinkedIn, YouTube Shorts, Google Business, Pinterest, X |
| Content: client sends finished posts | +$0 | |
| Content: JP edits client's raw footage (≤ 8/month) | +$300/month | |
| Content: hired crew films (each shoot quoted) + JP edits (≤ 8/month) | +$300/month + shoot quotes | JP hires the videographer |
| 5 posts/week instead of 3 | +$150/month | |
| Reply to comments + DMs | +$150/month | |
| Website: pages included | 5 | extra page $100 |
| Second language | $300 each | |
| Embedded booking widget | $100 | |
| Online store | from $1,200 | |
| Site handoff when leaving Care Plan | $100 | |

Open question (not yet decided): redesign of an existing site priced as a new build (recommended).

## Contract sections drafted by Claude, not yet reviewed by JP
MONTHLY SERVICES, ADVERTISING, SOCIAL MEDIA (`DRAFT_SECTIONS` in `src/lib/agreement.ts`).
Have them read before the first real contract goes out.

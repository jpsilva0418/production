# JP Silva Digital — Client Hub (plan)

Forked 2026-12-01 from Leti Silva Beauty's Bridal Atelier portal
(`jpsilva0418/leti-silva-beauty`, branch `claude/leti-silva-bridal-crm-ym7w5j`, `portal/`).
Baseline at import: 137/137 Worker tests passing. Separate app — shares no data, account
or deploy with Leti's portal.

## Keep (the backbone)
Passwordless magic-link sign-in, invitation-only client accounts, sessions + CSRF, rate limits,
server-enforced per-client isolation, private R2 file storage, versioned immutable agreements with
typed e-signature, Stripe hosted checkout (verified webhooks only), messages, email via Resend,
audit trail, self-applying D1 migrations, deploy guard, CI checks.

## Replace (the domain)
| Leti's portal            | Client Hub                                             |
|--------------------------|--------------------------------------------------------|
| Wedding (one per bride)  | Client account (business) → many Projects              |
| Stages inquiry→complete  | Lead → Proposal → Contract → In build → Live → Care plan |
| Inspiration & Files      | Brand assets & uploads (logo, photos, copy)            |
| Bridal agreement         | Proposal / service agreement / care-plan agreement     |
| Payments                 | Deposits, milestones, monthly retainers (Stripe)       |
| —                        | Change requests (ticket queue with status)             |
| —                        | Websites: live URL, preview URL, launch date, analytics link |
| —                        | Portfolio: client's delivered work, shareable          |

## Remove (Leti-only)
Academy, makeup timeline, guides, extras/vendor recommends, GlossGenius tools, bridal seed data.

## Build order
1. Rebrand shell (name, colors, type) + strip Leti-only modules — tests green.
2. Domain swap: clients + projects + stages; admin dashboard and client home.
3. Change requests (client submits, JP triages, status + messages).
4. Websites & portfolio cards per project.
5. Proposals → agreement signing → deposit (reuse existing flows).
6. Recurring care plans (Stripe subscriptions) — needs JP decision on pricing.
7. Deploy: JP's own Cloudflare account, `portal.<domain>`.

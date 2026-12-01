# The Bridal Atelier — Leti Silva Beauty's private bridal CRM and client portal

A small, private workspace for one administrator (Leti) and the brides she invites.

- **Leti** — Dashboard · Local Brides · Destination Brides · Payments · Analytics · Settings.
  Each bride has one profile with four tabs: Wedding · Inspiration & Files · Agreement · Payments.
- **An invited bride** — her own wedding only, read-only: My wedding · Inspiration · My agreement ·
  Payments · My profile. The only things she can ever *do* are sign an agreement Leti sent her
  (when signing is switched on) and, later, pay through Stripe's hosted checkout.

This folder is a **separate application** from the public website in the repository root. It has
its own dependencies, its own Worker, its own database and its own pipeline. Nothing here is
imported by, deployed with, or shared with the public site — and nothing here references any
other project.

---

## Status

| | |
|---|---|
| Preview (sample data) | Worker `leti-bridal-portal-preview`, deployed automatically after every passing check run |
| Production | Worker `leti-bridal-portal` at **https://portal.letisilvabeauty.com**, deployed after the preview passes its live smoke test. Holds no sample data |
| Email | Preview never sends. Production records messages until a `RESEND_API_KEY` secret is added, then sends |
| Agreement signing | Preview: demonstration only, clearly labelled. Production: **live** typed e-signature (owner-approved 27 Nov 2026 with Leti's agreement) |
| Card payments (Stripe) | Built and tested, **switched off**. No card data is collected anywhere |
| File storage | Private R2 buckets (activated by the owner 27 Nov 2026): `leti-bridal-portal-files` for production, `leti-bridal-portal-preview-files` for the preview |

## Architecture

```
letisilvabeauty.com            existing public Worker "leti-silva-beauty"   ← not touched
portal (this folder)           separate Worker "leti-bridal-portal[-preview]"
  ├─ D1 database               records, sessions, audit trail
  ├─ private file storage      R2 bucket (interim private store in preview until R2 is activated)
  └─ Resend                    invitation / sign-in / confirmation emails (off in preview)
```

- **Server-rendered** pages from one Worker; a single small script adds live search and uploads.
  **Zero runtime dependencies** — everything shipped is in `src/` and `public/`.
- **No passwords.** Brides and Leti sign in with single-use, expiring links sent to their email.
  Only the SHA-256 hash of each link is stored.
- **No public registration.** A client account can only be created by accepting an invitation
  Leti sent for one specific wedding. An invitation has no "role" — it can never create an admin.
- **Server-enforced permissions.** One dispatcher (`src/index.ts`) checks who may reach each route
  before any handler runs. Bride routes never accept a wedding id: her wedding is always looked
  up from her own session (`weddingForClient`), and every file / agreement / payment query is
  also constrained to that wedding.
- **Private files.** Nothing in storage has a public URL; every byte is served by an
  authenticated route after an ownership check.
- **Immutable agreements.** Each upload is a numbered version with its SHA-256 fingerprint.
  Database triggers refuse to change a version's content, delete a sent version, alter a signed
  one, or touch signature evidence.
- **Honest money.** A payment entered by hand is always "unverified"; the database rejects any
  manual entry marked verified. Only a signature-verified, de-duplicated Stripe settlement event
  can create a verified receipt.

Source map: `src/index.ts` (dispatcher) · `src/auth.ts` · `src/routes/{public,admin,records,client}.ts`
· `src/stripe.ts` · `src/email.ts` · `src/files.ts` · `migrations/` · `test/` · `e2e/` · `scripts/`.

## Run it locally

Node 22+. Everything is simulated on your machine — no Cloudflare account or network needed.

```bash
cd portal
npm ci
npm run dev          # http://127.0.0.1:8787/preview?key=local-preview-key
```

The database tables are created automatically on first request. Sample brides are created the
first time you press **Leti · Admin** or **Bride · Client**.

## Automated checks

Nobody creates tables, test records or runs tests by hand. `npm run check` and CI do it all:

| Layer | Command | What it proves |
|---|---|---|
| Types | `npm run typecheck` | Strict TypeScript over app and tests |
| Lint / format | `npm run lint` | Biome |
| Dependencies | `npm run audit:runtime` | Nothing vulnerable ships (the app has no runtime dependencies) |
| Deploy guard | `npm run test:deploy-guard` | The deploy script refuses the public site, other projects, other accounts |
| Worker + database | `npm test` | 71 tests in the real Workers runtime against throw-away local D1 + R2: invitations (expiry, replay, revocation), sign-in, sessions, CSRF, rate limits, bride-to-bride isolation, read-only clients, scoped search, uploads, agreement immutability, signing, reminders, Stripe webhook verification and idempotency, migrations up/down, email safety |
| Build | `npm run build` | The Worker bundles exactly as it would deploy |
| Browser | `npm run test:e2e` | 27 Playwright tests at desktop, phone and small-phone widths: scoped search, dropdown, profile tabs, create → invite → accept, read-only portal, contract view and signing, upload, payments, no console errors, images load, no horizontal overflow |

The five must-pass negative tests from the implementation packet live in
`test/isolation.test.ts`, `test/invitations.test.ts`, `test/payments.test.ts`, `test/schema.test.ts`
(email safety) and the workflow's "Public website untouched" job.

**Release gate.** `.github/workflows/portal.yml` deploys the preview only if every check passes,
then runs the smoke suite against the live preview URL and confirms the public site is healthy.

## Preview

- Worker: `leti-bridal-portal-preview` → `https://leti-bridal-portal-preview.jpsilva0418.workers.dev`
- Database: D1 `leti-bridal-portal-preview-db`
- Entry: the private review link is printed in the workflow run summary
  (`PREVIEW_REVIEW_LINK`). It stores a reviewer key in your browser, then offers two sample
  sign-ins: **Leti · Admin** and **Bride · Client**. On a phone, switch persona under **More**.
- Everything in the preview is fictional (addresses are `@example.com`, which cannot receive
  mail). Email is recorded, never sent. **Settings → Reset sample data** restores the originals.

The preview tools (`/preview/*`) do not exist in production: `readConfig` forces them off, and a
test asserts it.

## Database migrations and rollback

- `migrations/NNNN_name.sql` is the single source of truth. The Worker applies pending files
  itself, each in one transaction, and records them in `d1_migrations` — the same table
  `wrangler d1 migrations apply` uses, so both tools stay in step.
- Every migration has a tested reverse script in `migrations-down/`.
- **Back up before any production migration:** `npx wrangler d1 export <database> --remote --output backup.sql`.
  D1 also keeps point-in-time recovery ("Time Travel") for 30 days:
  `npx wrangler d1 time-travel restore <database> --timestamp <ISO time>`.
- **Roll back code:** Cloudflare dashboard → Workers → the portal Worker → Deployments → Rollback
  (or `npx wrangler rollback --name <worker>`). Rolling back the portal never affects the public site.
- **Export on request:** Settings → *Download all records*, or a single bride from her Wedding tab.

## Cost

Target: **$0/month** incremental while usage stays inside Cloudflare's free allowances. Figures
below are the ones recorded in the implementation packet (17 Nov 2026) — recheck current pricing
before go-live, as the packet instructs.

| Service | Free allowance (per packet) | Realistic use here | When it would cost |
|---|---|---|---|
| Workers | 100,000 requests/day | A few hundred/day | Workers Paid starts around $5/month per account |
| D1 | Daily row-read/write quotas, 5 GB | A few MB | Only far beyond this scale |
| R2 (private files) | 10 GB-month Standard storage | Photos, PDFs, short videos | Above 10 GB stored — **R2 must be activated by the owner, which requires a payment method on the account even at $0** |
| Resend (email) | Already used by the public site's inquiry form | A handful of emails per bride | Only at volumes far above this |
| Stripe | No monthly fee | — | Per-transaction fees once live payments are enabled |

Built-in spend controls: per-file size caps, an allow-listed set of file types, rate limits on
every sign-in path, at most one reminder per agreement, and no background jobs beyond one daily
housekeeping run.

**Nothing paid was created or activated by this work.** R2 is not activated on the account, so
the preview uses interim private storage (files up to 20 MB each) inside the preview Worker.

## What is live, and what still needs the owner

Already done by the pipeline: the production Worker, its database, the
`portal.letisilvabeauty.com` address, automatic migrations, and a one-time owner setup link
(printed in the *Deploy portal.letisilvabeauty.com* job summary).

Still needed — each one is an account action only the owner can take:

1. **Create the owner account** — open the one-time setup link from the workflow summary and
   enter Leti's name and email. `/setup` disappears for good once an owner exists.
2. **Email** — in Leti's own Resend account, verify the domain `letisilvabeauty.com`, create an
   API key, and store it on the portal Worker: `npx wrangler secret put RESEND_API_KEY --name leti-bridal-portal`.
   Until then invitations and sign-in links are recorded (Settings → Email log) but not sent.
   Do **not** reuse an API key from any other project's Resend account.
3. **R2 activation** (billing authorisation) — Cloudflare dashboard → R2 → enable. The next
   deploy creates the private bucket `leti-bridal-portal-files` and switches uploads on.
4. **Legal gate (hard stop)** — agreement wording, retention policy, electronic-consent wording
   and the signature method must be reviewed before `SIGNING_MODE=live`. Until then brides can
   read a sent agreement but cannot sign. Any third-party e-sign cost needs owner approval.
5. **Stripe (final stage)** — connect the account, set `STRIPE_SECRET_KEY` and
   `STRIPE_WEBHOOK_SECRET`, point a webhook at `/webhooks/stripe`
   (`checkout.session.completed`, `checkout.session.async_payment_succeeded`), run in
   `STRIPE_MODE=test` first, then `live`.
6. *(Optional)* add *D1: Edit* to the GitHub `CLOUDFLARE_API_TOKEN` so backups
   (`wrangler d1 export`) can run from CI. Deploys and migrations do not need it.

## Business rules deliberately *not* automated

The bridal guide's collections (Signature Bridal $1,350; Luxe Bride $1,000 bride-only; à la carte)
are reference labels only. The portal never sets a price, never rejects a booking for size or
distance, never infers destination eligibility, and never sends a quote. The quote on a wedding
is whatever Leti typed after reviewing it. "Date reserved" is a box Leti ticks.

## Isolation

- This work changed only `portal/**`, `.github/workflows/portal.yml`, and — at the owner's
  request — one "Client Portal" link in the public site's footer. CI fails if a portal change
  set touches anything else.
- The deploy script can only write to Cloudflare resources named `leti-bridal-portal*` in
  Leti's account, from this repository; it explicitly refuses the public Worker.
- HOA Max: no code, database, environment, deployment, secret or setting of HOA Max was read
  or written, and nothing here depends on it.

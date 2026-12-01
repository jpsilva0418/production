# JP Silva Digital — Client Hub

Private CRM for JP Silva Digital plus a portal for clients. Next.js (App Router) on Vercel,
Supabase for the database, sign-in and private file storage.

- **JP (admin):** dashboard, inquiries → one-click convert, clients, projects, change requests and
  quotes, contract builder (packages + checklists → the master agreement), billing, prices & services.
- **Clients:** their projects with live/preview links and progress, request changes, approve
  quotes, upload brand files, read and sign contracts, see bills, see delivered work.

Pricing decisions: `PRICING.md`. Contract wording: `src/lib/agreement.ts`.

## Security model
- No public sign-up. Clients only get in through an invitation JP sends from their page.
- Sign-in by emailed link; no passwords. Session cookies are HttpOnly (no browser Supabase client).
- Row Level Security on every table: a client can only ever read their own business's rows;
  JP-only data (inquiries, private notes, the price list) is in tables clients cannot read.
- A sent contract is frozen by database triggers and fingerprinted (SHA-256); signing goes only
  through `sign_agreement()`, which records name, email, time, IP and device.
- Files live in a private bucket under `<client_id>/…`; downloads use 60-second signed links.
- The service-role key is used for exactly one thing: sending an invitation email, after the
  admin check.

## Run locally
```bash
npm ci
cp .env.example .env.local   # fill in the Supabase values
npm run dev
```
Tests (`TEST_DATABASE_URL` runs the database suite against a real PostgreSQL; without it those
tests are skipped):
```bash
TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres npm test
npm run typecheck && npm run build
```

## Supabase setup (one time)
1. Create a project; apply `supabase/migrations/0001…0003` in order.
2. **Authentication → Providers → Email:** turn OFF "Allow new users to sign up".
3. **Authentication → URL Configuration:** Site URL = the portal's URL; add
   `<site>/auth/callback` and `<site>/auth/confirm` to Redirect URLs.
4. **Authentication → Email Templates** (so links work on any device):
   - Invite user: link `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/portal`
   - Magic link: link `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=magiclink`
5. Invite yourself once from the Supabase dashboard (Authentication → Users → Invite), sign in,
   then make that account the admin — the app can never do this itself:
   ```sql
   update public.profiles set role = 'admin' where email = 'YOUR-EMAIL';
   ```
6. Production email: Supabase's built-in mailer is rate-limited; connect an SMTP provider
   (e.g. Resend) under Authentication → SMTP before inviting real clients.

7. **Storage → Settings:** the per-file upload limit is the only cap on uploads (Supabase Free
   allows up to 50 MB per file; Pro raises it). Uploads go browser → storage directly.

## Vercel
Root Directory `client-hub`, framework Next.js. Environment variables: see `.env.example`.

## Email alerts
Sent through Resend from jpsilvadigital.com (already verified in JP's Resend account for the
website). Create a sending key for the hub there and set `RESEND_API_KEY`, `EMAIL_FROM`,
`ADMIN_EMAIL`. Without a key, alerts are skipped and logged — nothing else breaks.
- To JP: new request (flagged URGENT when marked), client reply, quote approved/declined,
  contract signed, client upload, card payment.
- To clients: reply from JP, quote to approve, request started/done/waiting, contract ready to
  sign, signed confirmation, new invoice, payment received, new delivered file.

## Card payments (Stripe)
1. Stripe Dashboard → Developers → API keys: copy the secret key into `STRIPE_SECRET_KEY`
   (use the test key first).
2. Developers → Webhooks → Add endpoint `https://<hub-domain>/api/stripe/webhook`, events
   `checkout.session.completed` and `checkout.session.async_payment_succeeded`; copy its
   signing secret into `STRIPE_WEBHOOK_SECRET`.
3. Pay buttons appear on clients' due invoices once both are set. A bill is marked paid only
   by the verified webhook, only for the exact amount, and only once.

## Website inquiries
See `docs/website-inquiry-forward.md` (not applied to the live site yet).

## Not built yet
Monthly retainers as automatic Stripe subscriptions (today each month is an invoice JP sends),
a PDF copy of signed contracts.

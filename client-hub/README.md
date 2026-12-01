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

## Vercel
Root Directory `client-hub`, framework Next.js. Environment variables: see `.env.example`.

## Not built yet
Card payments (Stripe), email notifications for new requests/messages, a PDF copy of signed
contracts, the website inquiry form posting straight into Inquiries.

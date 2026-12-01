// Stripe — PREPARED, NOT ACTIVE. Nothing in this file runs unless STRIPE_MODE is set to
// "test" or "live" AND both Stripe secrets are configured (see readConfig). Until then
// the webhook answers 503 and no checkout can be started. The portal never sees card
// numbers: payment happens on Stripe's own hosted checkout page.
import { brideLink } from './auth';
import { hmacSha256Hex, safeEqual } from './crypto';
import { newId, now, stmt } from './db';
import { afterPayment } from './deposit';
import { receiptMail, sendMail } from './email';
import { firstName, money, todayIso } from './format';
import { type AuthedCtx, type Ctx, json } from './http';
import { balanceLeft, ledgerFor } from './model';
import { receiptPdf } from './receipt';

const TOLERANCE_SECONDS = 300;

export async function createCheckout(
  ctx: AuthedCtx,
  o: { weddingId: string; chargeId: string; label: string; amountCents: number; email: string },
): Promise<string | null> {
  if (ctx.cfg.stripeMode === 'disabled' || !ctx.env.STRIPE_SECRET_KEY) return null;
  const body = new URLSearchParams({
    mode: 'payment',
    success_url: `${ctx.url.origin}/my/payments?m=paid`,
    cancel_url: `${ctx.url.origin}/my/payments`,
    customer_email: o.email,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(o.amountCents),
    'line_items[0][price_data][product_data][name]': `Leti Silva Beauty — ${o.label}`,
    'metadata[wedding_id]': o.weddingId,
    'metadata[charge_id]': o.chargeId,
  });
  try {
    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${ctx.env.STRIPE_SECRET_KEY}`,
        'content-type': 'application/x-www-form-urlencoded',
        // Same charge + amount + day → the same checkout session, never two.
        'idempotency-key': `checkout:${o.chargeId}:${o.amountCents}:${todayIso()}`,
      },
      body,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { url?: string };
    return typeof data.url === 'string' && data.url.startsWith('https://') ? data.url : null;
  } catch {
    return null;
  }
}

/** Verifies the `Stripe-Signature` header (HMAC-SHA256 over "<timestamp>.<raw body>"). */
export async function verifyStripeSignature(
  raw: string,
  header: string | null,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
) {
  if (!header) return false;
  let t = '';
  const v1: string[] = [];
  for (const part of header.split(',')) {
    const [k, v] = part.split('=', 2);
    if (k?.trim() === 't') t = (v ?? '').trim();
    if (k?.trim() === 'v1') v1.push((v ?? '').trim());
  }
  if (!/^\d+$/.test(t) || v1.length === 0) return false;
  if (Math.abs(nowSeconds - Number(t)) > TOLERANCE_SECONDS) return false;
  const expected = await hmacSha256Hex(secret, `${t}.${raw}`);
  for (const candidate of v1) if (await safeEqual(candidate, expected)) return true;
  return false;
}

interface StripeEvent {
  id?: string;
  type?: string;
  livemode?: boolean;
  data?: {
    object?: {
      id?: string;
      payment_status?: string;
      payment_intent?: string | null;
      amount_total?: number;
      currency?: string;
      metadata?: Record<string, string>;
    };
  };
}

/**
 * The ONLY code path that can create a verified payment. It runs only for an event that
 * (1) carries a valid Stripe signature, (2) has not been processed before, and
 * (3) reports a settled payment for a charge that exists on that wedding.
 */
export async function stripeWebhook(ctx: Ctx): Promise<Response> {
  const secret = ctx.env.STRIPE_WEBHOOK_SECRET;
  if (ctx.cfg.stripeMode === 'disabled' || !secret) return json({ ok: false, reason: 'not_configured' }, 503);
  const raw = await ctx.req.text();
  if (raw.length > 512_000) return json({ ok: false, reason: 'too_large' }, 413);
  if (!(await verifyStripeSignature(raw, ctx.req.headers.get('stripe-signature'), secret))) {
    return json({ ok: false, reason: 'bad_signature' }, 400);
  }
  let event: StripeEvent;
  try {
    event = JSON.parse(raw) as StripeEvent;
  } catch {
    return json({ ok: false, reason: 'bad_json' }, 400);
  }
  if (!event.id || !event.type) return json({ ok: false, reason: 'bad_event' }, 400);
  // A test-mode event must never credit a live portal, and vice versa.
  if (Boolean(event.livemode) !== (ctx.cfg.stripeMode === 'live')) return json({ ok: true, ignored: 'mode' });
  if (
    event.type !== 'checkout.session.completed' &&
    event.type !== 'checkout.session.async_payment_succeeded'
  ) {
    return json({ ok: true, ignored: 'type' });
  }
  const s = event.data?.object ?? {};
  if (s.payment_status !== 'paid') return json({ ok: true, ignored: 'unpaid' });
  const weddingId = s.metadata?.wedding_id ?? '';
  const chargeId = s.metadata?.charge_id ?? '';
  const amount = Number(s.amount_total);
  const ref = s.payment_intent || s.id || '';
  if (!ref || !Number.isInteger(amount) || amount <= 0 || s.currency !== 'usd')
    return json({ ok: true, ignored: 'unusable' });
  const charge = await ctx.db.first<{ id: string }>(
    `SELECT id FROM charges WHERE id = ? AND wedding_id = ? AND status = 'open'`,
    chargeId,
    weddingId,
  );
  if (!charge) return json({ ok: true, ignored: 'unknown_charge' });

  const t = now();
  try {
    // One transaction. A replayed event violates the primary key on stripe_events and
    // rolls the whole thing back; a second event for the same payment is absorbed by the
    // unique provider_ref. Either way a payment is credited exactly once.
    await ctx.db.batch([
      stmt(
        'INSERT INTO stripe_events (id, type, outcome, received_at) VALUES (?, ?, ?, ?)',
        event.id,
        event.type,
        'credited',
        t,
      ),
      stmt(
        `INSERT INTO receipts (id, wedding_id, charge_id, amount_cents, source, verified, provider_ref, method, received_on, created_at)
         VALUES (?, ?, ?, ?, 'stripe', 1, ?, 'Card (Stripe)', ?, ?) ON CONFLICT (provider_ref) DO NOTHING`,
        newId(),
        weddingId,
        chargeId,
        amount,
        ref,
        todayIso(),
        t,
      ),
    ]);
  } catch {
    const seen = await ctx.db.first('SELECT 1 AS x FROM stripe_events WHERE id = ?', event.id);
    if (seen) return json({ ok: true, duplicate: true });
    return json({ ok: false, reason: 'retry' }, 500);
  }
  const w = await ctx.db.first<{ bride_name: string; bride_email: string; client_user_id: string | null }>(
    'SELECT bride_name, bride_email, client_user_id FROM weddings WHERE id = ?',
    weddingId,
  );
  ctx.defer(afterPayment(ctx, ctx.env.PUBLIC_ORIGIN || ctx.url.origin, weddingId, amount));
  if (w) {
    const link = await brideLink(ctx, w.client_user_id, '/my/payments');
    const rec = await ctx.db.first<{ id: string; label: string | null }>(
      `SELECT r.id, c.label FROM receipts r LEFT JOIN charges c ON c.id = r.charge_id WHERE r.provider_ref = ?`,
      ref,
    );
    const l = await ledgerFor(ctx.db, weddingId);
    const pdf = rec ? await receiptPdf(ctx.db, rec.id, weddingId) : null;
    ctx.defer(
      sendMail(
        ctx,
        receiptMail(w.bride_email, firstName(w.bride_name), money(amount), link, weddingId, ref, {
          forWhat: rec?.label?.split(' · ')[0] ?? undefined,
          remaining: money(
            balanceLeft(
              l,
              (
                await ctx.db.first<{ q: number | null }>(
                  'SELECT quote_cents AS q FROM weddings WHERE id = ?',
                  weddingId,
                )
              )?.q ?? null,
            ),
          ),
          pdf,
        }),
      ),
    );
  }
  return json({ ok: true, credited: true });
}

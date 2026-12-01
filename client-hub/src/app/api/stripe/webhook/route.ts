import { after, NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { adminEmail, businessName, memberEmails, sendEmail } from '@/lib/email';
import { usd } from '@/lib/format';
import { stripe } from '@/lib/stripe';
import { serviceClient } from '@/lib/supabase/service';

/**
 * Stripe → Client Hub. The only caller with no signed-in user, so it uses the service role,
 * and only to call record_stripe_payment() (amount-checked, idempotent per event) and to look
 * up who to email. Nothing happens until Stripe's signature is verified.
 */
export async function POST(request: Request) {
  const s = stripe();
  const db = serviceClient();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!s || !db || !secret) return NextResponse.json({ error: 'Not configured.' }, { status: 503 });
  const signature = request.headers.get('stripe-signature');
  if (!signature) return NextResponse.json({ error: 'Invalid signature.' }, { status: 400 });
  let event: Stripe.Event;
  try {
    event = await s.webhooks.constructEventAsync(await request.text(), signature, secret);
  } catch {
    return NextResponse.json({ error: 'Invalid signature.' }, { status: 400 });
  }

  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const session = event.data.object as Stripe.Checkout.Session;
    const billId = session.metadata?.bill_id;
    if (session.payment_status === 'paid' && billId && session.amount_total !== null) {
      const { data, error } = await db.rpc('record_stripe_payment', {
        p_event: event.id,
        p_type: event.type,
        p_bill: billId,
        p_session: session.id,
        p_amount: session.amount_total,
      });
      if (error) {
        console.error('stripe webhook: payment not recorded', event.id, error.message);
        return NextResponse.json({ error: 'Not recorded.' }, { status: 500 }); // Stripe retries
      }
      if (data === 'paid') {
        const { data: bill } = await db.from('billing_items').select('client_id, label, amount_cents').eq('id', billId).single();
        if (bill) {
          const [biz, to] = await Promise.all([businessName(db, bill.client_id), memberEmails(db, bill.client_id)]);
          after(() => sendEmail(adminEmail(), `Paid by card: ${biz} — ${usd(bill.amount_cents)}`, [`${bill.label}`], `/admin/clients/${bill.client_id}`));
          after(() => sendEmail(to, `Payment received — ${usd(bill.amount_cents)}`, [`Thank you! Your payment for ${bill.label} went through.`], '/portal/billing'));
        }
      }
    }
  }
  return NextResponse.json({ received: true });
}

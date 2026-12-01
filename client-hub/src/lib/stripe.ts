import 'server-only';
import Stripe from 'stripe';

/**
 * Stripe, server-side only. Returns null until STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET
 * are set, so Pay buttons simply don't appear before JP connects his account. Test keys
 * (sk_test_…) and live keys both work; start with test keys.
 */
export function stripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || !process.env.STRIPE_WEBHOOK_SECRET) return null;
  return new Stripe(key, { maxNetworkRetries: 2, appInfo: { name: 'JP Silva Digital Client Hub' } });
}

export const stripeReady = () => Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);

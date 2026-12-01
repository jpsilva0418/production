// Runtime configuration. Everything risky is OFF unless a variable explicitly turns it
// on, and unknown values fall back to the safe choice.
import type { PortalStore } from './store';

export interface Env {
  ASSETS: Fetcher;
  DB?: D1Database;
  FILES?: R2Bucket;
  STORE?: DurableObjectNamespace<PortalStore>;

  PORTAL_ENV?: string; // dev | preview | production
  FILE_BACKEND?: string; // r2 | interim | none
  EMAIL_MODE?: string; // capture | live
  SIGNING_MODE?: string; // disabled | demo | live
  STRIPE_MODE?: string; // disabled | test | live
  PUBLIC_ORIGIN?: string; // canonical https origin, used for links in scheduled emails
  EMAIL_FROM?: string;
  EMAIL_ALLOWLIST?: string;
  BUILD_COMMIT?: string;

  // Secrets (never committed; set with `wrangler secret put`)
  RESEND_API_KEY?: string;
  /** Resend webhook signing secret (whsec_…) for delivery status + inbound replies (Academy). */
  RESEND_WEBHOOK_SECRET?: string;
  SETUP_TOKEN?: string;
  INTAKE_SECRET?: string; // shared with the public website Worker for inquiry copies
  PREVIEW_ACCESS_KEY?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
}

export interface Config {
  env: 'dev' | 'preview' | 'production';
  /** Synthetic-data tooling (persona sign-in, sample reset). Never available in production. */
  previewTools: boolean;
  emailMode: 'capture' | 'live';
  signingMode: 'disabled' | 'demo' | 'live';
  stripeMode: 'disabled' | 'test' | 'live';
  fileBackend: 'r2' | 'interim' | 'none';
  commit: string;
}

export function readConfig(env: Env): Config {
  const e = env.PORTAL_ENV === 'dev' || env.PORTAL_ENV === 'preview' ? env.PORTAL_ENV : 'production';
  const signing = env.SIGNING_MODE === 'demo' || env.SIGNING_MODE === 'live' ? env.SIGNING_MODE : 'disabled';
  const stripe = env.STRIPE_MODE === 'test' || env.STRIPE_MODE === 'live' ? env.STRIPE_MODE : 'disabled';
  const stripeReady = Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);
  const fileBackend =
    env.FILE_BACKEND === 'r2' && env.FILES
      ? 'r2'
      : env.FILE_BACKEND === 'interim' && env.STORE && e !== 'production'
        ? 'interim'
        : 'none';
  return {
    env: e,
    previewTools: e !== 'production' && Boolean(env.PREVIEW_ACCESS_KEY),
    // Live email needs both the switch and a key; anything else is captured, never sent.
    emailMode: env.EMAIL_MODE === 'live' && env.RESEND_API_KEY ? 'live' : 'capture',
    // A demonstration signature must never be collected in production.
    signingMode: e === 'production' && signing === 'demo' ? 'disabled' : signing,
    stripeMode: stripeReady ? stripe : 'disabled',
    fileBackend,
    commit: env.BUILD_COMMIT || 'dev',
  };
}

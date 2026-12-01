#!/usr/bin/env node
/**
 * Deploys the bridal portal.
 *
 *   node scripts/deploy.mjs preview       sample data, email never sent
 *   node scripts/deploy.mjs production    portal.letisilvabeauty.com, real data
 *
 * What it does, in order:
 *   1. Builds the exact Wrangler config for the target, with real resource ids.
 *   2. Runs the target assertions (scripts/assert-target.mjs) — aborts on any doubt.
 *   3. Deploys ONLY the Worker "leti-bridal-portal-preview" or "leti-bridal-portal".
 *   4. Preview: sets the reviewer key and seeds sample data (no-op if present).
 *      Production: sets the one-time owner setup code and verifies the portal answers
 *      as production with the preview tools absent. No sample data ever goes there.
 *
 * Database migrations need no step here: the Worker applies /migrations itself, in a
 * transaction, the first time it starts on a new version (see src/db.ts).
 *
 * File storage: uses the private R2 bucket when R2 is activated on the account AND the
 * token may use it; otherwise the preview falls back to interim private storage and says
 * so in Settings. This script never activates R2 or any other paid feature.
 */
import { spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { checkTarget, currentRepo, EXPECTED } from './assert-target.mjs';

const target = process.argv[2];
if (target !== 'preview' && target !== 'production') {
  console.error('usage: node scripts/deploy.mjs preview|production');
  process.exit(2);
}
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) {
  console.error('CLOUDFLARE_API_TOKEN is not set — nothing deployed.');
  process.exit(1);
}

const TARGETS = {
  preview: {
    worker: 'leti-bridal-portal-preview',
    d1: { name: 'leti-bridal-portal-preview-db', id: 'd3b10f81-c2cb-4886-a495-7f90dfcd6af0' },
    r2: 'leti-bridal-portal-preview-files',
    url: 'https://leti-bridal-portal-preview.jpsilva0418.workers.dev',
  },
  production: {
    worker: 'leti-bridal-portal',
    d1: { name: 'leti-bridal-portal-db', id: '91f1fc63-cd65-41eb-aaba-de09986cec2f' },
    r2: 'leti-bridal-portal-files',
    domain: 'portal.letisilvabeauty.com',
    url: 'https://portal.letisilvabeauty.com',
    fallbackUrl: 'https://leti-bridal-portal.jpsilva0418.workers.dev',
  },
};
const T = TARGETS[target];
const isProd = target === 'production';

const wrangler = (args, opts = {}) => spawnSync('npx', ['wrangler', ...args], { encoding: 'utf8', ...opts });
const derive = (label) => createHmac('sha256', token).update(label).digest('hex').slice(0, 32);
const out = (line) =>
  process.env.GITHUB_OUTPUT && writeFileSync(process.env.GITHUB_OUTPUT, `${line}\n`, { flag: 'a' });
const summary = (text) =>
  process.env.GITHUB_STEP_SUMMARY &&
  writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`, { flag: 'a' });

// R2 is optional. Listing is read-only and fails cleanly when R2 has not been activated
// on the account — this script never activates R2 or any other paid feature.
let useR2 = false;
const list = wrangler(['r2', 'bucket', 'list']);
if (list.status === 0) {
  useR2 = list.stdout.includes(T.r2) || wrangler(['r2', 'bucket', 'create', T.r2]).status === 0;
}
// Without R2: the preview uses interim private storage; production simply has uploads
// switched off (real client files only ever go to private R2).
const fileBackend = useR2 ? 'r2' : isProd ? 'none' : 'interim';
console.log(
  useR2
    ? `✓ Private R2 bucket "${T.r2}" available.`
    : `• R2 is not activated on this account — file storage: ${fileBackend}.`,
);

function buildConfig(withDomain) {
  return {
    name: T.worker,
    main: 'src/index.ts',
    account_id: EXPECTED.accountId,
    compatibility_date: '2026-06-01',
    workers_dev: !withDomain,
    preview_urls: false,
    ...(withDomain ? { routes: [{ pattern: T.domain, custom_domain: true }] } : {}),
    assets: { directory: './public', binding: 'ASSETS' },
    rules: [{ type: 'Data', globs: ['**/*.pdf'], fallthrough: true }],
    observability: { enabled: true },
    vars: {
      PORTAL_ENV: target,
      FILE_BACKEND: fileBackend,
      // Production: "live" only takes effect once a RESEND_API_KEY secret exists; until
      // then every message is recorded and nothing is sent. The preview never sends.
      EMAIL_MODE: isProd ? 'live' : 'capture',
      // Production: real typed e-signature. Approved by the owner on 27 Nov 2026 together
      // with Leti's Bridal Services Agreement. The preview stays demonstration-only.
      SIGNING_MODE: isProd ? 'live' : 'demo',
      // Card payments. Production takes LIVE payments (live keys + live webhook set by the
      // owner on 30 Nov 2026). Keys, webhook and this mode must always match.
      // The preview never takes payments.
      STRIPE_MODE: isProd ? 'live' : 'disabled',
      PUBLIC_ORIGIN: withDomain || !isProd ? T.url : T.fallbackUrl,
      BUILD_COMMIT: (process.env.GITHUB_SHA || 'local').slice(0, 7),
    },
    d1_databases: [{ binding: 'DB', database_name: T.d1.name, database_id: T.d1.id }],
    ...(useR2 ? { r2_buckets: [{ binding: 'FILES', bucket_name: T.r2 }] } : {}),
    durable_objects: { bindings: [{ name: 'STORE', class_name: 'PortalStore' }] },
    migrations: [{ tag: 'v1', new_sqlite_classes: ['PortalStore'] }],
    // Every 5 minutes (deposit reminders ~10 min after signing); daily work runs at 14:00 UTC.
    triggers: { crons: ['*/5 * * * *'] },
  };
}

const file = `wrangler.generated.${target}.jsonc`;
function deployWith(withDomain) {
  const config = buildConfig(withDomain);
  const problems = checkTarget(config, { repo: currentRepo() });
  if (problems.length) {
    console.error(
      `✗ TARGET CHECK FAILED — nothing was deployed:\n${problems.map((p) => `  - ${p}`).join('\n')}`,
    );
    process.exit(1);
  }
  console.log('✓ Target check passed: every resource belongs to the bridal portal.');
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  return wrangler(['deploy', '--config', file], { stdio: 'inherit' }).status === 0;
}

let url = T.url;
if (isProd) {
  if (!deployWith(true)) {
    console.log(
      '• Could not attach portal.letisilvabeauty.com with this token — deploying on workers.dev instead.',
    );
    if (!deployWith(false)) process.exit(1);
    url = T.fallbackUrl;
  }
} else if (!deployWith(false)) process.exit(1);

const putSecret = (name, value) => {
  const res = wrangler(['secret', 'put', name, '--config', file], { input: value });
  if (res.status !== 0) {
    console.error(res.stdout, res.stderr);
    process.exit(res.status ?? 1);
  }
};

// Keys are derived from the deploy token: stable across deploys, impossible to guess,
// and they reveal nothing about the token itself.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * GET a path and report { status, body }. Uses curl with DNS-over-HTTPS: a brand-new
 * hostname is often cached as "does not exist" by the runner's own resolver for many
 * minutes after its first lookup, which says nothing about whether the site is up.
 */
function probe(path) {
  const res = spawnSync(
    'curl',
    [
      '-sS',
      '-m',
      '15',
      '--doh-url',
      'https://cloudflare-dns.com/dns-query',
      '-w',
      '\n%{http_code}',
      `${url}${path}`,
    ],
    { encoding: 'utf8' },
  );
  if (res.status !== 0) return { status: 0, body: (res.stderr || '').trim().slice(0, 120) };
  const cut = res.stdout.lastIndexOf('\n');
  return { status: Number(res.stdout.slice(cut + 1)), body: res.stdout.slice(0, cut) };
}

// A brand-new custom domain needs a few minutes for DNS and its certificate the first time.
async function reachable(path, expect) {
  for (let attempt = 1; attempt <= 45; attempt++) {
    const res = probe(path);
    if (expect(res)) return true;
    console.log(`  waiting for ${url}${path} (attempt ${attempt}: ${res.status || res.body})`);
    await wait(10_000);
  }
  return false;
}

if (!isProd) {
  const key = derive('leti-bridal-portal-preview-access-v1');
  putSecret('PREVIEW_ACCESS_KEY', key);
  let seeded = false;
  for (let attempt = 1; attempt <= 8 && !seeded; attempt++) {
    await wait(5000);
    try {
      const res = await fetch(`${url}/preview/seed`, { method: 'POST', headers: { 'x-preview-key': key } });
      console.log(`seed attempt ${attempt}: ${res.status} ${(await res.text()).slice(0, 120)}`);
      seeded = res.ok;
    } catch (err) {
      console.log(`seed attempt ${attempt}: ${err}`);
    }
  }
  if (!seeded) {
    console.error('✗ The preview deployed but did not answer the seed request.');
    process.exit(1);
  }
  const entry = `${url}/preview?key=${key}`;
  console.log(`\n✓ Preview deployed.\nPREVIEW_URL=${url}\nPREVIEW_REVIEW_LINK=${entry}`);
  out(`url=${url}`);
  out(`key=${key}`);
  summary(
    `### Bridal portal preview\n\n- Review link (private — sample data only): ${entry}\n- File storage: ${fileBackend}\n`,
  );
} else {
  const code = derive('leti-bridal-portal-owner-setup-v1');
  putSecret('SETUP_TOKEN', code);
  const live = await reachable(
    '/healthz',
    (res) => res.status === 200 && res.body.includes('"env":"production"'),
  );
  if (!live) {
    console.error(`✗ ${url} did not answer as the production portal.`);
    process.exit(1);
  }
  // Production must never expose the preview tools.
  const noPreview = await reachable('/preview?key=anything', (res) => res.status === 404);
  if (!noPreview) {
    console.error('✗ Preview tools answered in production — this must never happen.');
    process.exit(1);
  }
  const ownerNeeded = probe('/setup').status === 200;
  console.log(
    `\n✓ Production portal deployed.\nPORTAL_URL=${url}\nOWNER_ACCOUNT=${ownerNeeded ? 'not created yet' : 'exists'}`,
  );
  if (ownerNeeded) console.log(`OWNER_SETUP_LINK=${url}/setup?code=${code}`);
  out(`url=${url}`);
  summary(
    `### Bridal portal (production)\n\n- Address: ${url}\n- File storage: ${fileBackend}\n- Owner account: ${
      ownerNeeded
        ? `not created yet — one-time setup link (keep private): ${url}/setup?code=${code}`
        : 'exists'
    }\n`,
  );
}

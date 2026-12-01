#!/usr/bin/env node
/**
 * TARGET ASSERTIONS — runs before anything is written to Cloudflare.
 *
 * Verifies that the repository, account, Worker, D1 database and R2 bucket about to be
 * touched all belong to Leti's bridal portal, and aborts on any doubt. In particular it
 * refuses to touch the public website Worker ("leti-silva-beauty") or anything whose
 * name suggests another project.
 *
 * Usage: node scripts/assert-target.mjs <generated-wrangler-config.json>
 * Exported as a function too, so deploy.mjs and the tests share one implementation.
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const EXPECTED = {
  repo: 'jpsilva0418/leti-silva-beauty',
  accountId: 'da0473336f9bf87219e0789b40cf25d0',
  prefix: 'leti-bridal-portal',
  /** Names that must never be a deploy target of this pipeline. */
  forbiddenExact: ['leti-silva-beauty', 'lsb-instagram-sync'],
  forbiddenPattern: /hoa|behold|supabase|vercel/i,
};

/** Returns a list of problems; empty means the target is safe. */
export function checkTarget(config, context = {}) {
  const problems = [];
  const names = [
    ['Worker', config.name],
    ...(config.d1_databases ?? []).map((d) => ['D1 database', d.database_name]),
    ...(config.r2_buckets ?? []).map((b) => ['R2 bucket', b.bucket_name]),
  ];
  if (config.account_id !== EXPECTED.accountId)
    problems.push(`account_id is "${config.account_id}", expected Leti's account`);
  for (const [kind, name] of names) {
    if (typeof name !== 'string' || !name) problems.push(`${kind} has no name`);
    else if (EXPECTED.forbiddenExact.includes(name))
      problems.push(`${kind} "${name}" is the public website / another service — refusing`);
    else if (EXPECTED.forbiddenPattern.test(name))
      problems.push(`${kind} "${name}" looks like another project — refusing`);
    else if (!name.startsWith(EXPECTED.prefix))
      problems.push(`${kind} "${name}" does not start with "${EXPECTED.prefix}"`);
  }
  for (const d of config.d1_databases ?? []) {
    if (!/^[0-9a-f-]{36}$/.test(d.database_id ?? '') || /^0+(-0+)*$/.test(d.database_id))
      problems.push(`D1 database "${d.database_name}" has no real id`);
  }
  for (const route of config.routes ?? []) {
    const pattern = typeof route === 'string' ? route : route.pattern;
    if (!/^portal\.letisilvabeauty\.com(\/|$)/.test(pattern ?? ''))
      problems.push(`route "${pattern}" is not the portal subdomain`);
  }
  if (config.route) problems.push('use "routes" (portal subdomain only), not "route"');
  if (config.env) problems.push('generated deploy configs must be flat (no "env" blocks)');
  if (context.repo !== undefined && context.repo !== EXPECTED.repo)
    problems.push(`repository is "${context.repo}", expected ${EXPECTED.repo}`);
  return problems;
}

export function currentRepo() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  try {
    const url = execSync('git config --get remote.origin.url', { encoding: 'utf8' }).trim();
    return /([\w.-]+\/[\w.-]+?)(\.git)?$/.exec(url)?.[1] ?? url;
  } catch {
    return '';
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: node scripts/assert-target.mjs <generated-config.json>');
    process.exit(2);
  }
  const problems = checkTarget(JSON.parse(readFileSync(file, 'utf8')), { repo: currentRepo() });
  if (problems.length) {
    console.error(
      `✗ TARGET CHECK FAILED — nothing was deployed:\n${problems.map((p) => `  - ${p}`).join('\n')}`,
    );
    process.exit(1);
  }
  console.log('✓ Target check passed: every resource belongs to the bridal portal.');
}

// node --test scripts/   — the deploy guard itself is tested.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkTarget, EXPECTED } from './assert-target.mjs';

const good = () => ({
  name: 'leti-bridal-portal-preview',
  account_id: EXPECTED.accountId,
  d1_databases: [
    {
      binding: 'DB',
      database_name: 'leti-bridal-portal-preview-db',
      database_id: 'd3b10f81-c2cb-4886-a495-7f90dfcd6af0',
    },
  ],
  r2_buckets: [{ binding: 'FILES', bucket_name: 'leti-bridal-portal-preview-files' }],
});
const repo = { repo: EXPECTED.repo };

test('accepts the bridal portal preview', () => {
  assert.deepEqual(checkTarget(good(), repo), []);
});

test('refuses the public website Worker', () => {
  assert.notEqual(checkTarget({ ...good(), name: 'leti-silva-beauty' }, repo).length, 0);
  assert.notEqual(checkTarget({ ...good(), name: 'lsb-instagram-sync' }, repo).length, 0);
});

test('refuses anything that looks like another project', () => {
  for (const name of ['hoa-max', 'leti-bridal-portal-hoa', 'hoamax-api', 'behold-feed', 'portal']) {
    assert.notEqual(checkTarget({ ...good(), name }, repo).length, 0, name);
  }
  const d1 = {
    ...good(),
    d1_databases: [{ database_name: 'hoa-max-db', database_id: 'd3b10f81-c2cb-4886-a495-7f90dfcd6af0' }],
  };
  assert.notEqual(checkTarget(d1, repo).length, 0);
  const r2 = { ...good(), r2_buckets: [{ bucket_name: 'lsb-portfolio' }] };
  assert.notEqual(checkTarget(r2, repo).length, 0);
});

test('refuses another account, another repository, placeholder ids and foreign routes', () => {
  assert.notEqual(checkTarget({ ...good(), account_id: '0'.repeat(32) }, repo).length, 0);
  assert.notEqual(checkTarget(good(), { repo: 'someone/hoa-max' }).length, 0);
  const placeholder = {
    ...good(),
    d1_databases: [
      { database_name: 'leti-bridal-portal-preview-db', database_id: '00000000-0000-0000-0000-000000000000' },
    ],
  };
  assert.notEqual(checkTarget(placeholder, repo).length, 0);
  assert.notEqual(checkTarget({ ...good(), routes: [{ pattern: 'letisilvabeauty.com/*' }] }, repo).length, 0);
  assert.notEqual(checkTarget({ ...good(), routes: ['www.letisilvabeauty.com/*'] }, repo).length, 0);
  assert.deepEqual(
    checkTarget(
      { ...good(), routes: [{ pattern: 'portal.letisilvabeauty.com', custom_domain: true }] },
      repo,
    ),
    [],
  );
});

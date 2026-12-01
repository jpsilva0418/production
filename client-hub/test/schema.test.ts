import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import down0001 from '../migrations-down/0001_init.down.sql';
import down0002 from '../migrations-down/0002_inquiries.down.sql';
import down0003 from '../migrations-down/0003_avatars.down.sql';
import down0004 from '../migrations-down/0004_guides.down.sql';
import down0005 from '../migrations-down/0005_messages.down.sql';
import down0006 from '../migrations-down/0006_provider_signatures.down.sql';
import down0007 from '../migrations-down/0007_academy.down.sql';
import down0008 from '../migrations-down/0008_profile_delete.down.sql';
import down0009 from '../migrations-down/0009_journey_payments.down.sql';
import down0010 from '../migrations-down/0010_receipt_proof.down.sql';
import down0011 from '../migrations-down/0011_timeline.down.sql';

/** Every rollback script, newest first. */
const downSql = `${down0011}\n${down0010}\n${down0009}\n${down0008}\n${down0007}\n${down0006}\n${down0005}\n${down0004}\n${down0003}\n${down0002}\n${down0001}`;

import { ensureMigrated, MIGRATIONS, resetMigrationMemo, splitSql } from '../src/db';
import { sendMail } from '../src/email';
import { readConfig } from '../src/env';
import { seedSample, wipeAll } from '../src/seed';
import { db, freshState, store } from './helpers';

freshState();

const DB = () => env.DB as D1Database;
const objects = async () =>
  (
    await DB()
      .prepare(
        `SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations' ORDER BY type, name`,
      )
      .all<{ type: string; name: string }>()
  ).results.map((r) => `${r.type}:${r.name}`);

const TABLES = [
  'agreements',
  'audit_log',
  'charges',
  'email_outbox',
  'inquiries',
  'inquiry_events',
  'files',
  'guide_chunks',
  'guides',
  'invitations',
  'login_tokens',
  'rate_limits',
  'receipts',
  'sessions',
  'settings',
  'signatures',
  'stripe_events',
  'users',
  'weddings',
];

describe('migrations', () => {
  it('apply automatically and create the whole schema', async () => {
    const all = await objects();
    for (const t of TABLES) expect(all).toContain(`table:${t}`);
    expect(all.filter((o) => o.startsWith('trigger:')).length).toBe(7);
    const applied = await DB().prepare('SELECT name FROM d1_migrations').all<{ name: string }>();
    expect(applied.results.map((r) => r.name)).toEqual(MIGRATIONS.map((m) => m.name));
  });

  it('are idempotent and recorded the same way `wrangler d1 migrations apply` records them', async () => {
    resetMigrationMemo();
    expect(await ensureMigrated(DB())).toEqual([]);
    // The app's statement splitter and Wrangler's agree on what each file contains.
    expect(env.TEST_MIGRATIONS.map((m) => m.name)).toEqual(MIGRATIONS.map((m) => m.name));
    for (const [i, m] of MIGRATIONS.entries()) {
      expect(splitSql(m.sql).length).toBe(env.TEST_MIGRATIONS[i]?.queries.length);
    }
  });

  it('are reversible: down removes everything, up restores it', async () => {
    const before = await objects();
    await DB().batch(splitSql(downSql).map((s) => DB().prepare(s)));
    expect(await objects()).toEqual([]);
    await DB().prepare('DELETE FROM d1_migrations').run();
    resetMigrationMemo();
    expect(await ensureMigrated(DB())).toEqual(MIGRATIONS.map((m) => m.name));
    expect(await objects()).toEqual(before);
  });

  it('enforce data integrity', async () => {
    const run = (sql: string) => db().run(sql);
    await expect(
      run(
        `INSERT INTO users (id, email, name, role, created_at) VALUES ('1', 'a@b.co', 'A', 'superuser', 'x')`,
      ),
    ).rejects.toThrow(/CHECK/);
    await run(
      `INSERT INTO users (id, email, name, role, created_at) VALUES ('1', 'a@b.co', 'A', 'client', 'x')`,
    );
    await expect(
      run(`INSERT INTO users (id, email, name, role, created_at) VALUES ('2', 'a@b.co', 'B', 'client', 'x')`),
    ).rejects.toThrow(/UNIQUE/);
    await expect(
      run(
        `INSERT INTO weddings (id, category, bride_name, bride_email, created_at, updated_at) VALUES ('w', 'somewhere', 'A', 'a@b.co', 'x', 'x')`,
      ),
    ).rejects.toThrow(/CHECK/);
    await expect(
      run(
        `INSERT INTO files (id, wedding_id, kind, title, uploaded_by, created_at) VALUES ('f', 'missing', 'link', 't', '1', 'x')`,
      ),
    ).rejects.toThrow();
    await expect(
      run(
        `INSERT INTO files (id, kind, title, storage_key, uploaded_by, created_at) VALUES ('f', 'link', 't', 'k', '1', 'x')`,
      ),
    ).rejects.toThrow(/CHECK/);
  });
});

describe('sample data', () => {
  it('seeds fictional brides once, and reset restores them', async () => {
    const files = store();
    expect(await seedSample(env, db(), files)).toBe('seeded');
    expect(await seedSample(env, db(), files)).toBe('skipped');
    const emails = await db().all<{ bride_email: string }>('SELECT bride_email FROM weddings');
    expect(emails.length).toBe(4);
    // Every sample address is on example.com, which can never receive mail.
    for (const e of emails) expect(e.bride_email).toMatch(/@example\.com$/);
    expect((await db().all(`SELECT 1 AS x FROM files WHERE kind = 'photo'`)).length).toBe(6);
    expect(await db().first(`SELECT status FROM agreements`)).toEqual({ status: 'sent' });
    await wipeAll(env, files);
    expect(await db().first('SELECT 1 AS x FROM weddings')).toBeNull();
  });
});

describe('email safety', () => {
  afterEach(() => vi.restoreAllMocks());
  const mail = {
    kind: 'invite' as const,
    to: 'real.bride@gmail.test',
    subject: 's',
    text: 'Open {link}',
    link: 'https://portal.test/invite/SECRET-TOKEN',
  };
  const outbox = () =>
    db().first<{ status: string; body_text: string }>('SELECT status, body_text FROM email_outbox');

  it('capture mode never contacts an email provider', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const cfg = readConfig(env);
    expect(cfg.emailMode).toBe('capture');
    expect(await sendMail({ env, cfg, db: db() }, mail)).toBe('captured');
    expect(spy).not.toHaveBeenCalled();
    expect((await outbox())?.status).toBe('captured');
  });

  it('live mode without an API key still sends nothing', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const e = { ...env, EMAIL_MODE: 'live' };
    expect(await sendMail({ env: e, cfg: readConfig(e), db: db() }, mail)).toBe('captured');
    expect(spy).not.toHaveBeenCalled();
  });

  it('an allow-list blocks every other recipient, and sent links are never stored', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ id: 'email_1' }));
    const e = { ...env, EMAIL_MODE: 'live', RESEND_API_KEY: 're_test', EMAIL_ALLOWLIST: 'qa@studio.test' };
    const ctx = { env: e, cfg: readConfig(e), db: db() };
    expect(await sendMail(ctx, mail)).toBe('blocked');
    expect(spy).not.toHaveBeenCalled();
    expect(await sendMail(ctx, { ...mail, to: 'qa@studio.test', dedupeKey: 'once' })).toBe('sent');
    expect(await sendMail(ctx, { ...mail, to: 'qa@studio.test', dedupeKey: 'once' })).toBe('duplicate');
    expect(spy).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(String(spy.mock.calls[0]?.[1]?.body)) as { to: string[]; text: string };
    expect(sent.to).toEqual(['qa@studio.test']);
    expect(sent.text).toContain('SECRET-TOKEN');
    const stored = await db().all<{ body_text: string }>('SELECT body_text FROM email_outbox');
    for (const row of stored) expect(row.body_text).not.toContain('SECRET-TOKEN');
  });
});

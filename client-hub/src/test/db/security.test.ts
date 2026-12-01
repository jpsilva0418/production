import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, DB_URL, freshDatabase } from './harness';

const ADMIN = '00000000-0000-0000-0000-00000000000a';
const ANA = '00000000-0000-0000-0000-0000000000a1'; // member of Alpha Bakery
const BEN = '00000000-0000-0000-0000-0000000000b1'; // member of Beta Plumbing
let pool: pg.Pool;
let alpha: string;
let beta: string;
let alphaProject: string;
let betaProject: string;

describe.skipIf(!DB_URL)('database security', () => {
  beforeAll(async () => {
    pool = await freshDatabase();
    await pool.query(
      `insert into auth.users (id, email) values ($1,'jp@example.com'),($2,'ana@example.com'),($3,'ben@example.com')`,
      [ADMIN, ANA, BEN],
    );
    await pool.query(`update profiles set role = 'admin' where id = $1`, [ADMIN]);
    alpha = (await pool.query(`insert into clients (business_name) values ('Alpha Bakery') returning id`)).rows[0].id;
    beta = (await pool.query(`insert into clients (business_name) values ('Beta Plumbing') returning id`)).rows[0].id;
    await pool.query(`insert into client_members (client_id, user_id) values ($1,$2),($3,$4)`, [alpha, ANA, beta, BEN]);
    alphaProject = (await pool.query(`insert into projects (client_id, name) values ($1,'Alpha site') returning id`, [alpha])).rows[0].id;
    betaProject = (await pool.query(`insert into projects (client_id, name) values ($1,'Beta site') returning id`, [beta])).rows[0].id;
    await pool.query(`insert into private_notes (client_id, body) values ($1, 'slow payer')`, [alpha]);
    await pool.query(`insert into inquiries (name, email) values ('Lead', 'lead@example.com')`);
  }, 30_000);
  afterAll(async () => pool?.end());

  it('a new auth user is always a client', async () => {
    const r = await pool.query(`select role from profiles where id = $1`, [ANA]);
    expect(r.rows[0].role).toBe('client');
  });

  it('a client sees only their own business, projects and nothing JP-only', async () => {
    await as(pool, ANA, async (q) => {
      expect((await q('select id from clients')).rows.map((r) => r.id)).toEqual([alpha]);
      expect((await q('select id from projects')).rows.map((r) => r.id)).toEqual([alphaProject]);
      expect((await q('select * from private_notes')).rowCount).toBe(0);
      expect((await q('select * from inquiries')).rowCount).toBe(0);
      expect((await q('select * from profiles')).rowCount).toBe(1);
    });
  });

  it('the admin sees everything', async () => {
    await as(pool, ADMIN, async (q) => {
      expect((await q('select id from clients')).rowCount).toBe(2);
      expect((await q('select id from private_notes')).rowCount).toBe(1);
    });
  });

  it('a client cannot make themselves admin or join another business', async () => {
    await as(pool, ANA, async (q) => {
      await q(`update profiles set role = 'admin' where id = $1`, [ANA]);
      expect((await q(`select app.is_admin() as a`)).rows[0].a).toBe(false);
    });
    await expect(
      as(pool, ANA, (q) => q(`insert into client_members (client_id, user_id) values ($1,$2)`, [beta, ANA])),
    ).rejects.toThrow(/row-level security/);
  });

  it('a client can file a request for their own project only', async () => {
    await as(pool, ANA, async (q) => {
      await q(`insert into requests (client_id, project_id, title, created_by) values ($1,$2,'New photo',$3)`, [
        alpha,
        alphaProject,
        ANA,
      ]);
    });
    // Someone else's business:
    await expect(
      as(pool, ANA, (q) =>
        q(`insert into requests (client_id, title, created_by) values ($1,'x',$2)`, [beta, ANA]),
      ),
    ).rejects.toThrow(/row-level security/);
    // Their own business id but someone else's project:
    await expect(
      as(pool, ANA, (q) =>
        q(`insert into requests (client_id, project_id, title, created_by) values ($1,$2,'x',$3)`, [
          alpha,
          betaProject,
          ANA,
        ]),
      ),
    ).rejects.toThrow(/foreign key/);
    // Pre-setting a quote or status is JP's job:
    await expect(
      as(pool, ANA, (q) =>
        q(`insert into requests (client_id, title, created_by, status) values ($1,'x',$2,'done')`, [alpha, ANA]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('a client cannot change a request status', async () => {
    const id = (
      await pool.query(`insert into requests (client_id, title) values ($1,'Fix footer') returning id`, [alpha])
    ).rows[0].id;
    await as(pool, ANA, async (q) => {
      const r = await q(`update requests set status = 'done' where id = $1`, [id]);
      expect(r.rowCount).toBe(0);
    });
  });

  it('a client cannot read another business’s files', async () => {
    await pool.query(
      `insert into files (client_id, storage_path, name) values ($1, $2, 'logo.png')`,
      [beta, `${beta}/logo.png`],
    );
    await as(pool, ANA, async (q) => {
      expect((await q('select * from files')).rowCount).toBe(0);
    });
    await expect(
      as(pool, ANA, (q) =>
        q(`insert into files (client_id, storage_path, name, uploaded_by) values ($1, $2, 'a.png', $3)`, [
          alpha,
          `${beta}/a.png`,
          ANA,
        ]),
      ),
    ).rejects.toThrow(/check constraint/);
  });

  describe('agreements', () => {
    let agreement: string;
    beforeAll(async () => {
      agreement = (
        await pool.query(
          `insert into agreements (client_id, project_id, total_cents, deposit_cents) values ($1,$2,60000,30000) returning id`,
          [alpha, alphaProject],
        )
      ).rows[0].id;
      await pool.query(
        `insert into billing_items (client_id, project_id, agreement_id, label, amount_cents, kind, status)
         values ($1,$2,$3,'Deposit (50%)',30000,'deposit','scheduled')`,
        [alpha, alphaProject, agreement],
      );
    });

    it('a draft is invisible to the client and cannot be signed', async () => {
      await as(pool, ANA, async (q) => {
        expect((await q('select * from agreements')).rowCount).toBe(0);
        expect((await q('select * from billing_items')).rowCount).toBe(0);
      });
      await expect(
        as(pool, ANA, (q) => q(`select sign_agreement($1, 'Ana Example', '', '')`, [agreement])),
      ).rejects.toThrow(/not open for signing/);
    });

    it('once sent, the text is frozen', async () => {
      await pool.query(
        `update agreements set status = 'sent', body = 'TERMS', body_sha256 = 'abc', sent_at = now(), issued_on = current_date where id = $1`,
        [agreement],
      );
      await expect(pool.query(`update agreements set body = 'OTHER' where id = $1`, [agreement])).rejects.toThrow(
        /frozen/,
      );
      await expect(pool.query(`delete from agreements where id = $1`, [agreement])).rejects.toThrow(/cannot be deleted/);
    });

    it('another business cannot sign it', async () => {
      await expect(
        as(pool, BEN, (q) => q(`select sign_agreement($1, 'Ben Example', '', '')`, [agreement])),
      ).rejects.toThrow(/not found/);
    });

    it('the client signs; deposit becomes due; evidence is locked', async () => {
      await as(pool, ANA, (q) => q(`select sign_agreement($1, 'Ana Example', '203.0.113.5', 'test')`, [agreement]), true);
      const a = (await pool.query(`select * from agreements where id = $1`, [agreement])).rows[0];
      expect(a.status).toBe('signed');
      expect(a.signer_email).toBe('ana@example.com');
      const bill = (await pool.query(`select status from billing_items where agreement_id = $1`, [agreement])).rows[0];
      expect(bill.status).toBe('due');
      const stage = (await pool.query(`select stage from projects where id = $1`, [alphaProject])).rows[0];
      expect(stage.stage).toBe('build');
      await expect(
        pool.query(`update agreements set signer_name = 'Someone Else' where id = $1`, [agreement]),
      ).rejects.toThrow(/cannot be changed/);
      await expect(
        as(pool, ANA, (q) => q(`select sign_agreement($1, 'Ana Example', '', '')`, [agreement])),
      ).rejects.toThrow(/not open/);
    });
  });

  it('a client can accept a quoted change order, which bills it', async () => {
    const id = (
      await pool.query(
        `insert into requests (client_id, project_id, title, status, quote_cents) values ($1,$2,'Add a page','quoted',12000) returning id`,
        [alpha, alphaProject],
      )
    ).rows[0].id;
    await expect(as(pool, BEN, (q) => q(`select answer_quote($1, true)`, [id]))).rejects.toThrow(/not found/);
    await as(pool, ANA, (q) => q(`select answer_quote($1, true)`, [id]), true);
    const bill = await pool.query(`select amount_cents, kind from billing_items where kind = 'change_order'`);
    expect(bill.rows[0]).toMatchObject({ amount_cents: '12000', kind: 'change_order' });
  });

  it('a client sees only their own social accounts, read-only', async () => {
    await pool.query(`insert into social_accounts (client_id, platform, handle) values ($1,'instagram','@alpha'),($2,'tiktok','@beta')`, [alpha, beta]);
    await as(pool, ANA, async (q) => {
      expect((await q('select handle from social_accounts')).rows).toEqual([{ handle: '@alpha' }]);
      expect((await q(`update social_accounts set handle = '@x'`)).rowCount).toBe(0);
    });
  });

  it('JP can quote a shoot on a client’s behalf; the client approves it and it is billed', async () => {
    const id = await as(pool, ADMIN, async (q) =>
      (await q(`insert into requests (client_id, project_id, title, kind, status, quote_cents) values ($1,$2,'Photo shoot — 2 hours','production','quoted',45000) returning id`, [alpha, alphaProject])).rows[0].id,
    true);
    await as(pool, ANA, (q) => q(`select answer_quote($1, true)`, [id]), true);
    const bill = await pool.query(`select amount_cents, status from billing_items where label like 'Change order: Photo shoot%'`);
    expect(bill.rows[0]).toEqual({ amount_cents: '45000', status: 'due' });
  });

  describe('card payments', () => {
    let bill: string;
    beforeAll(async () => {
      bill = (await pool.query(`insert into billing_items (client_id, label, amount_cents, status) values ($1,'Deposit',40000,'due') returning id`, [alpha])).rows[0].id;
    });

    it('clients and JP cannot mark a bill paid by card — only the service role can', async () => {
      await expect(as(pool, ANA, (q) => q(`select record_stripe_payment('evt_1','checkout.session.completed',$1,'cs_1',40000)`, [bill]))).rejects.toThrow(/permission denied/);
      await expect(as(pool, ADMIN, (q) => q(`select record_stripe_payment('evt_1','checkout.session.completed',$1,'cs_1',40000)`, [bill]))).rejects.toThrow(/permission denied/);
    });

    it('rejects a wrong amount, then records the payment exactly once', async () => {
      const svc = async (evt: string, amount: number) => {
        const c = await pool.connect();
        try {
          await c.query('begin'); await c.query('set local role service_role');
          const r = await c.query(`select record_stripe_payment($1,'checkout.session.completed',$2,'cs_1',$3) as r`, [evt, bill, amount]);
          await c.query('commit'); return r.rows[0].r;
        } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
      };
      await expect(svc('evt_bad', 100)).rejects.toThrow(/amount mismatch/);
      expect(await svc('evt_ok', 40000)).toBe('paid');
      expect(await svc('evt_ok', 40000)).toBe('duplicate');
      expect(await svc('evt_other', 40000)).toBe('duplicate');
      const row = (await pool.query(`select status, paid_method, paid_amount_cents from billing_items where id = $1`, [bill])).rows[0];
      expect(row).toEqual({ status: 'paid', paid_method: 'card', paid_amount_cents: '40000' });
    });
  });

  it('the activity log is append-only', async () => {
    await expect(pool.query(`delete from activity`)).rejects.toThrow(/append-only/);
  });
});

describe.skipIf(!DB_URL)('service catalog', () => {
  it('is JP-only and carries the default prices', async () => {
    const p = await freshDatabase();
    await p.query(`insert into auth.users (id, email) values ($1,'c@example.com')`, [ANA]);
    await as(p, ANA, async (q) => {
      expect((await q('select * from catalog_items')).rowCount).toBe(0);
      expect((await q('select * from catalog_packages')).rowCount).toBe(0);
    });
    const prices = (await p.query(`select key, setup_cents, monthly_cents from catalog_packages order by sort`)).rows;
    expect(prices.slice(0, 9)).toEqual([
      { key: 'website', setup_cents: '80000', monthly_cents: null },
      { key: 'automation', setup_cents: '50000', monthly_cents: null },
      { key: 'care', setup_cents: null, monthly_cents: '2500' },
      { key: 'post_finished', setup_cents: '25000', monthly_cents: '30000' },
      { key: 'post_edit', setup_cents: '25000', monthly_cents: '60000' },
      { key: 'ads_finished', setup_cents: '50000', monthly_cents: '90000' },
      { key: 'ads_edit', setup_cents: '50000', monthly_cents: '120000' },
      { key: 'both_finished', setup_cents: '50000', monthly_cents: '110000' },
      { key: 'both_edit', setup_cents: '50000', monthly_cents: '150000' },
    ]);
    // Every checklist family is opened by at least one package.
    const orphans = await p.query(
      `select distinct package_key from catalog_items i where not exists (select 1 from catalog_packages c where i.package_key = any(c.unlocks))`,
    );
    expect(orphans.rows).toEqual([]);
    await p.end();
  });
});

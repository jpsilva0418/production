// Includes MUST-PASS negative test 4: an unverified or duplicated Stripe webhook can
// never mark a payment paid or credit it twice.
import { describe, expect, it } from 'vitest';
import { hmacSha256Hex } from '../src/crypto';
import { buildLedger, type Charge, type Receipt } from '../src/model';
import { verifyStripeSignature } from '../src/stripe';
import { Agent, adminAgent, callWith, createWedding, db, freshState, inviteAndAccept } from './helpers';

freshState();

const SECRET = 'whsec_test_secret';

async function world() {
  const admin = await adminAgent();
  const wedding = await createWedding(admin, 'local', 'Olivia Bennett', 'olivia@example.com', {
    quote: '1350',
  });
  await admin.post(`/admin/weddings/${wedding}/charges`, {
    kind: 'retainer',
    label: 'Retainer',
    amount: '337.50',
    due_date: '2026-11-01',
  });
  const charge = (await db().first<{ id: string }>('SELECT id FROM charges'))?.id ?? '';
  return { admin, wedding, charge };
}

function checkoutEvent(
  id: string,
  o: {
    wedding: string;
    charge: string;
    amount?: number;
    status?: string;
    intent?: string;
    livemode?: boolean;
  },
) {
  return JSON.stringify({
    id,
    type: 'checkout.session.completed',
    livemode: o.livemode ?? false,
    data: {
      object: {
        id: `cs_${id}`,
        payment_status: o.status ?? 'paid',
        payment_intent: o.intent ?? 'pi_123',
        amount_total: o.amount ?? 33750,
        currency: 'usd',
        metadata: { wedding_id: o.wedding, charge_id: o.charge },
      },
    },
  });
}

async function deliver(body: string, opts: { secret?: string; t?: number; header?: string | null } = {}) {
  const t = opts.t ?? Math.floor(Date.now() / 1000);
  const header =
    opts.header === undefined
      ? `t=${t},v1=${await hmacSha256Hex(opts.secret ?? SECRET, `${t}.${body}`)}`
      : opts.header;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (header) headers['stripe-signature'] = header;
  return new Agent().fetch('/webhooks/stripe', { method: 'POST', headers, body });
}

const receipts = () =>
  db().all<{ amount_cents: number; source: string; verified: number; provider_ref: string | null }>(
    'SELECT amount_cents, source, verified, provider_ref FROM receipts ORDER BY created_at',
  );

describe('manual payments', () => {
  it('are always recorded as unverified, whatever is submitted', async () => {
    const { admin, wedding, charge } = await world();
    await admin.post(`/admin/weddings/${wedding}/receipts`, {
      amount: '337.50',
      received_on: '2026-10-28',
      method: 'Venmo',
      charge_id: charge,
      verified: '1',
      source: 'stripe',
      provider_ref: 'pi_fake',
    });
    expect(await receipts()).toEqual([
      { amount_cents: 33750, source: 'manual', verified: 0, provider_ref: null },
    ]);
    const page = await (await admin.get(`/admin/weddings/${wedding}/payments`)).text();
    expect(page).toContain('Paid');
    expect(page).not.toContain('Paid · verified</span>');
  });

  it('cannot be stored as verified — the database refuses', async () => {
    const { wedding } = await world();
    const insert = (source: string, verified: number, ref: string | null) =>
      db().run(
        `INSERT INTO receipts (id, wedding_id, amount_cents, source, verified, provider_ref, received_on, created_at) VALUES (?, ?, 100, ?, ?, ?, '2026-11-01', '2026-11-01')`,
        crypto.randomUUID(),
        wedding,
        source,
        verified,
        ref,
      );
    await expect(insert('manual', 1, null)).rejects.toThrow(/CHECK/);
    await expect(insert('manual', 1, 'pi_x')).rejects.toThrow(/CHECK/);
    await expect(insert('stripe', 0, 'pi_x')).rejects.toThrow(/CHECK/);
    await expect(insert('stripe', 1, null)).rejects.toThrow(/CHECK/);
    await expect(db().run(`UPDATE receipts SET verified = 1`)).resolves.toBeUndefined();
    expect(await receipts()).toEqual([]);
  });

  it('reject nonsense amounts and charges from another wedding', async () => {
    const { admin, wedding } = await world();
    const other = await createWedding(admin, 'local', 'Emma Hart', 'emma@example.com');
    await admin.post(`/admin/weddings/${other}/charges`, { kind: 'retainer', amount: '250' });
    const foreign =
      (await db().first<{ id: string }>('SELECT id FROM charges WHERE wedding_id = ?', other))?.id ?? '';
    const attempts: Record<string, string>[] = [
      { amount: '-5' },
      { amount: '0' },
      { amount: 'abc' },
      { amount: '10', charge_id: foreign },
      { amount: '10', received_on: 'tomorrow' },
    ];
    for (const fields of attempts) {
      await admin.post(`/admin/weddings/${wedding}/receipts`, { received_on: '2026-11-01', ...fields });
    }
    expect(await receipts()).toEqual([]);
    await admin.post(`/admin/weddings/${wedding}/charges`, { kind: 'retainer', amount: '-100' }); // only adjustments may be negative
    expect((await db().all('SELECT 1 AS x FROM charges WHERE wedding_id = ?', wedding)).length).toBe(1);
  });
});

describe('ledger', () => {
  const charge = (id: string, amount: number, due: string | null = null): Charge => ({
    id,
    wedding_id: 'w',
    kind: 'balance',
    label: id,
    amount_cents: amount,
    due_date: due,
    status: 'open',
    created_at: '',
  });
  const receipt = (chargeId: string | null, amount: number, verified: 0 | 1, voided = false): Receipt => ({
    id: crypto.randomUUID(),
    wedding_id: 'w',
    charge_id: chargeId,
    amount_cents: amount,
    source: verified ? 'stripe' : 'manual',
    verified,
    provider_ref: verified ? 'pi' : null,
    method: '',
    note: '',
    received_on: '2026-01-01',
    created_at: '',
    voided_at: voided ? 'x' : null,
  });

  it('never presents an unverified payment as verified', () => {
    const l = buildLedger(
      [
        charge('retainer', 33750),
        charge('balance', 101250, '2020-01-01'),
        charge('later', 5000, '2999-01-01'),
      ],
      [receipt('retainer', 33750, 0), receipt('balance', 100, 0, true)],
    );
    expect(l.charges.map((c) => c.state)).toEqual(['unverified', 'overdue', 'due']);
    expect(l).toMatchObject({ due: 140000, verified: 0, unverified: 33750, outstanding: 106250 });
  });

  it('marks a charge verified only with verified money, and counts adjustments', () => {
    const l = buildLedger(
      [
        charge('retainer', 33750),
        { ...charge('discount', -5000), kind: 'adjustment' },
        charge('part', 10000),
      ],
      [receipt('retainer', 33750, 1), receipt('part', 2500, 0)],
    );
    expect(l.charges.map((c) => c.state)).toEqual(['verified', 'adjustment', 'partial']);
    expect(l).toMatchObject({ due: 38750, verified: 33750, unverified: 2500, outstanding: 2500 });
  });
});

describe('Stripe webhook', () => {
  it('rejects unsigned, wrongly signed, stale and malformed deliveries — nothing is credited', async () => {
    const { wedding, charge } = await world();
    const body = checkoutEvent('evt_1', { wedding, charge });
    expect((await deliver(body, { header: null })).status).toBe(400);
    expect((await deliver(body, { secret: 'whsec_wrong' })).status).toBe(400);
    expect((await deliver(body, { header: 't=1,v1=deadbeef' })).status).toBe(400);
    expect((await deliver(body, { header: 'garbage' })).status).toBe(400);
    expect((await deliver(body, { t: Math.floor(Date.now() / 1000) - 3600 })).status).toBe(400); // replayed old delivery
    // Signature computed over a different body (tampered amount).
    const t = Math.floor(Date.now() / 1000);
    const sig = await hmacSha256Hex(SECRET, `${t}.${body}`);
    expect(
      (await deliver(checkoutEvent('evt_1', { wedding, charge, amount: 1 }), { header: `t=${t},v1=${sig}` }))
        .status,
    ).toBe(400);
    expect(await receipts()).toEqual([]);
    expect(await db().first('SELECT 1 AS x FROM stripe_events')).toBeNull();
  });

  it('credits a verified payment exactly once, however often it is delivered', async () => {
    const { admin, wedding, charge } = await world();
    await inviteAndAccept(admin, wedding, 'olivia@example.com');
    const body = checkoutEvent('evt_1', { wedding, charge });
    const first = await deliver(body);
    expect(await first.json()).toMatchObject({ ok: true, credited: true });
    for (let i = 0; i < 3; i++)
      expect(await (await deliver(body)).json()).toMatchObject({ ok: true, duplicate: true });
    // A different event about the same payment (e.g. async success) does not credit twice either.
    await deliver(checkoutEvent('evt_2', { wedding, charge }));
    expect(await receipts()).toEqual([
      { amount_cents: 33750, source: 'stripe', verified: 1, provider_ref: 'pi_123' },
    ]);
    const page = await (await admin.get(`/admin/weddings/${wedding}/payments`)).text();
    expect(page).toContain('Paid');
    const mails = await db().all(`SELECT to_email, status FROM email_outbox WHERE kind = 'receipt'`);
    expect(mails).toEqual([{ to_email: 'olivia@example.com', status: 'captured' }]);
    // A verified receipt cannot be voided by hand.
    const r = await db().first<{ id: string }>('SELECT id FROM receipts');
    expect((await admin.post(`/admin/receipts/${r?.id}/void`)).status).toBe(404);
  });

  it('ignores unpaid sessions, the wrong mode, other currencies and unknown charges', async () => {
    const { admin, wedding, charge } = await world();
    const other = await createWedding(admin, 'local', 'Emma Hart', 'emma@example.com');
    await deliver(checkoutEvent('evt_a', { wedding, charge, status: 'unpaid' }));
    await deliver(checkoutEvent('evt_b', { wedding, charge, livemode: true })); // live event against a test-mode portal
    await deliver(checkoutEvent('evt_c', { wedding: other, charge })); // charge does not belong to that wedding
    await deliver(checkoutEvent('evt_d', { wedding, charge: 'nope' }));
    await deliver(checkoutEvent('evt_e', { wedding, charge, amount: -5 }));
    await deliver(checkoutEvent('evt_f', { wedding, charge }).replace('"usd"', '"eur"'));
    await deliver(
      JSON.stringify({
        id: 'evt_g',
        type: 'payment_intent.succeeded',
        livemode: false,
        data: { object: {} },
      }),
    );
    expect(await receipts()).toEqual([]);
  });

  it('is switched off entirely until Stripe is configured and enabled', async () => {
    const { wedding, charge } = await world();
    const body = checkoutEvent('evt_1', { wedding, charge });
    const t = Math.floor(Date.now() / 1000);
    const signature = `t=${t},v1=${await hmacSha256Hex(SECRET, `${t}.${body}`)}`;
    const offStates: Partial<Cloudflare.Env>[] = [
      { STRIPE_MODE: 'disabled' },
      { STRIPE_WEBHOOK_SECRET: undefined },
      { STRIPE_SECRET_KEY: undefined },
    ];
    for (const off of offStates) {
      const res = await callWith(off, '/webhooks/stripe', {
        method: 'POST',
        headers: { 'stripe-signature': signature },
        body,
      });
      expect(res.status).toBe(503);
    }
    expect(await receipts()).toEqual([]);
  });

  it('signature check is exact', async () => {
    const now = 1_800_000_000;
    const sig = await hmacSha256Hex(SECRET, `${now}.{}`);
    expect(await verifyStripeSignature('{}', `t=${now},v1=${sig}`, SECRET, now)).toBe(true);
    expect(await verifyStripeSignature('{}', `t=${now},v1=bad,v1=${sig}`, SECRET, now)).toBe(true); // key rotation
    expect(await verifyStripeSignature('{} ', `t=${now},v1=${sig}`, SECRET, now)).toBe(false);
    expect(await verifyStripeSignature('{}', `t=${now},v1=${sig}`, SECRET, now + 301)).toBe(false);
    expect(await verifyStripeSignature('{}', `t=${now},v0=${sig}`, SECRET, now)).toBe(false);
    expect(await verifyStripeSignature('{}', null, SECRET, now)).toBe(false);
  });
});

describe('the bride’s payment page', () => {
  it('shows her schedule read-only, with no card fields', async () => {
    const { admin, wedding } = await world();
    const bride = await inviteAndAccept(admin, wedding, 'olivia@example.com');
    const page = await (await bride.get('/my/payments')).text();
    expect(page).toContain('Retainer');
    expect(page).toContain('$337.50');
    // Card details are only ever typed on Stripe; she may choose an amount to pay.
    expect(page).not.toMatch(/card.?number|cvc/i);
  });
});

describe('every payment counts toward the balance', () => {
  const charge = (id: string, amount: number, due: string | null, kind = 'balance') =>
    ({
      id,
      wedding_id: 'w',
      kind,
      label: id,
      amount_cents: amount,
      due_date: due,
      status: 'open',
      created_by: 'u',
      created_at: '2026-01-01',
    }) as never;
  const receipt = (amount: number, chargeId: string | null, verified = 0) =>
    ({
      id: `r${amount}${chargeId}`,
      wedding_id: 'w',
      charge_id: chargeId,
      amount_cents: amount,
      source: verified ? 'stripe' : 'manual',
      verified,
      provider_ref: null,
      method: '',
      note: '',
      received_on: '2026-01-02',
      created_by: 'u',
      created_at: '2026-01-02',
      voided_at: null,
    }) as never;

  it('a deposit recorded "not linked" pays the deposit line, not left as overdue', () => {
    const l = buildLedger(
      [charge('deposit', 50000, '2020-01-01', 'retainer'), charge('balance', 150000, '2099-01-01')],
      [receipt(50000, null)],
    );
    expect(l.charges.find((c) => c.id === 'deposit')?.state).toBe('unverified');
    expect(l.charges.find((c) => c.id === 'balance')?.state).toBe('due');
    expect(l.outstanding).toBe(150000);
  });

  it('extra money flows on to the next line, earliest due first', () => {
    const l = buildLedger(
      [charge('balance', 150000, '2099-06-01'), charge('deposit', 50000, '2099-01-01', 'retainer')],
      [receipt(80000, 'deposit'), receipt(20000, null)],
    );
    const bal = l.charges.find((c) => c.id === 'balance');
    expect(l.charges.find((c) => c.id === 'deposit')?.state).toBe('unverified');
    expect((bal?.paidUnverified ?? 0) + (bal?.paidVerified ?? 0)).toBe(50000);
    expect(bal?.state).toBe('partial');
    expect(l.outstanding).toBe(100000);
  });
});

describe('card checkout can actually leave for Stripe', () => {
  it('the page security rules allow the Pay form to continue to checkout.stripe.com', async () => {
    const admin = await adminAgent();
    const csp = (await admin.get('/admin')).headers.get('content-security-policy') ?? '';
    expect(csp).toMatch(/form-action 'self' https:\/\/checkout\.stripe\.com/);
  });
});

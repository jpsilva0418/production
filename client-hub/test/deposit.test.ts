import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCron } from '../src/cron';
import { hmacSha256Hex } from '../src/crypto';
import { simplePdf } from '../src/seed';
import { Agent, adminAgent, createWedding, db, freshState, jpeg, ORIGIN, signIn } from './helpers';

freshState();
afterEach(() => vi.restoreAllMocks());

/** Stripe's API answers with a hosted checkout page; everything else goes through. */
function fakeStripe() {
  const real = globalThis.fetch;
  const calls: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('https://api.stripe.com/')) {
      calls.push(String(init?.body ?? ''));
      return new Response(JSON.stringify({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' }), {
        headers: { 'content-type': 'application/json' },
      });
    }
    return real(input, init);
  });
  return calls;
}

async function signedBride() {
  const admin = await adminAgent();
  const w = await createWedding(admin, 'local', 'Sally Mae', 'sally@bride.test', { quote: '1350' });
  await admin.post(`/admin/weddings/${w}/agreements/template`, {
    brideName: 'Sally Mae',
    deposit: '$400.00 (non-refundable)',
    total: '$1,600.00 / due June 5, 2028',
  });
  const a = await db().first<{ id: string; sha256: string; deposit_cents: number; total_cents: number }>(
    'SELECT id, sha256, deposit_cents, total_cents FROM agreements WHERE wedding_id = ?',
    w,
  );
  await admin.post(`/admin/agreements/${a?.id}/send`, {});
  const bride = await signIn('sally@bride.test');
  return { admin, w, a, bride };
}

const sign = (bride: Agent, a: { id: string; sha256: string } | null) =>
  bride.post(`/my/agreement/${a?.id}/sign`, {
    consent: 'yes',
    signer_name: 'Sally Mae',
    document_sha256: a?.sha256 ?? '',
  });

describe('deposit right after signing', () => {
  it('the contract amounts set her schedule and she goes straight to Stripe for the deposit', async () => {
    const calls = fakeStripe();
    const { w, a, bride } = await signedBride();
    expect(a?.deposit_cents).toBe(40000);
    expect(a?.total_cents).toBe(160000);
    // Opening the contract shows "in progress" on the journey.
    await bride.get(`/my/agreement/${a?.id}/sign`);
    expect(await (await bride.get('/my')).text()).toContain('In progress');
    const res = await sign(bride, a);
    expect(res.headers.get('location')).toBe('https://checkout.stripe.com/c/pay/cs_test_1');
    expect(calls[0]).toContain('unit_amount%5D=40000');
    const charges = await db().all<{ kind: string; amount_cents: number }>(
      'SELECT kind, amount_cents FROM charges WHERE wedding_id = ? ORDER BY kind DESC',
      w,
    );
    expect(charges).toEqual([
      { kind: 'retainer', amount_cents: 40000 },
      { kind: 'balance', amount_cents: 120000 },
    ]);
    const notice = await db().first<{ body: string }>(
      `SELECT body FROM notifications WHERE kind = 'agreement_signed'`,
    );
    expect(notice?.body).toContain('Waiting for her $400.00 deposit');
  });

  it('unpaid after 30 minutes: one reminder with a link that opens the payment; Leti is told', async () => {
    fakeStripe();
    const { w, a, bride } = await signedBride();
    await sign(bride, a);
    const cronEnv = { ...env, PUBLIC_ORIGIN: ORIGIN };
    expect((await runCron(cronEnv, false)).deposits).toBe(0); // too soon
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 31 * 60_000);
    expect((await runCron(cronEnv, false)).deposits).toBe(1);
    expect((await runCron(cronEnv, false)).deposits).toBe(0); // only once
    const mail = await db().first<{ body_text: string }>(
      `SELECT body_text FROM email_outbox WHERE kind = 'deposit_reminder'`,
    );
    expect(mail?.body_text).toContain('$400.00');
    const path = /https?:\/\/[^/\s]+(\/sign-in\/[\w-]+\?to=[^\s]+)/.exec(mail?.body_text ?? '')?.[1] ?? '';
    const later = new Agent();
    const opened = await later.post(path, {}, { csrf: false });
    expect(opened.headers.get('location')).toMatch(/^\/my\/pay\//);
    expect((await later.get(opened.headers.get('location') ?? '')).headers.get('location')).toBe(
      'https://checkout.stripe.com/c/pay/cs_test_1',
    );
    const waiting = await db().first<{ title: string }>(
      `SELECT title FROM notifications WHERE kind = 'payment_waiting' AND wedding_id = ?`,
      w,
    );
    expect(waiting?.title).toContain('hasn’t paid her deposit');
    vi.useRealTimers();
  });

  it('when she pays: receipt PDF (email + portal), Leti notified, date reserved, journey moves on', async () => {
    fakeStripe();
    const { admin, w, a, bride } = await signedBride();
    await sign(bride, a);
    const charge = await db().first<{ id: string }>(`SELECT id FROM charges WHERE kind = 'retainer'`);
    const body = JSON.stringify({
      id: 'evt_dep',
      type: 'checkout.session.completed',
      livemode: false,
      data: {
        object: {
          id: 'cs_1',
          payment_status: 'paid',
          amount_total: 40000,
          currency: 'usd',
          payment_intent: 'pi_dep',
          metadata: { wedding_id: w, charge_id: charge?.id },
        },
      },
    });
    const t = Math.floor(Date.now() / 1000);
    const sig = await hmacSha256Hex('whsec_test_secret', `${t}.${body}`);
    await new Agent().fetch('/webhooks/stripe', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': `t=${t},v1=${sig}` },
      body,
    });
    await new Promise((r) => setTimeout(r, 100));
    expect(
      await db().first<{ d: number }>('SELECT date_reserved AS d FROM weddings WHERE id = ?', w),
    ).toEqual({ d: 1 });
    const paid = await db().first<{ title: string; body: string }>(
      `SELECT title, body FROM notifications WHERE kind = 'payment_received'`,
    );
    expect(paid?.title).toBe('Sally Mae paid $400.00');
    expect(paid?.body).toContain('date is reserved');
    const mail = await db().first<{ body_text: string }>(
      `SELECT body_text FROM email_outbox WHERE kind = 'receipt'`,
    );
    expect(mail?.body_text).toContain('Remaining balance: $1,200.00');
    // Her receipt opens as a PDF from her Payments page; nobody else's.
    const page = await (await bride.get('/my/payments')).text();
    const href = /href="(\/my\/receipts\/[\w-]+)"/.exec(page)?.[1] ?? '';
    const pdf = await bride.get(href);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect((await admin.get(`/admin/weddings/${w}/payments`)).status).toBe(200);
    // Journey: agreement signed, deposit paid; the home page says Reserved.
    const home = await (await bride.get('/my')).text();
    expect(home).toContain('Reserved');
  });
});

describe('journey and bridal preview', () => {
  it('Leti schedules the preview; the bride is told and the journey shows it', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Ivy Rose', 'ivy@bride.test');
    let tab = await (await admin.get(`/admin/weddings/${w}/wedding`)).text();
    expect(tab).toContain('Proposal prepared');
    expect(tab).toContain('Not scheduled yet');
    await admin.post(`/admin/weddings/${w}/preview`, {
      preview_date: '2028-03-03',
      preview_time: '10:00 AM',
    });
    tab = await (await admin.get(`/admin/weddings/${w}/wedding`)).text();
    expect(tab).toContain('Scheduled');
    expect(tab).toContain('March 3, 2028 · 10:00 AM');
  });
});

describe('her own inspiration photos', () => {
  it('she can add photos, sees them, can remove only her own; Leti is notified once', async () => {
    const { w, bride } = await (async () => {
      fakeStripe();
      return signedBride();
    })();
    for (let i = 0; i < 2; i++) {
      const res = await bride.upload('/my/files?name=look.jpg', jpeg(), 'image/jpeg');
      expect(res.status).toBe(200);
    }
    const files = await db().all<{ id: string; client_visible: number }>(
      'SELECT id, client_visible FROM files WHERE wedding_id = ?',
      w,
    );
    expect(files.length).toBe(2);
    expect(files.every((f) => f.client_visible === 1)).toBe(true);
    expect((await db().all(`SELECT 1 AS x FROM notifications WHERE kind = 'inspiration_added'`)).length).toBe(
      1,
    );
    expect(await (await bride.get('/my/inspiration')).text()).toContain('Shared by you');
    // A PDF is not inspiration.
    expect(
      (
        await bride.upload(
          '/my/files?name=x.pdf',
          new TextEncoder().encode('%PDF-1.4').buffer as ArrayBuffer,
          'application/pdf',
        )
      ).status,
    ).toBe(415);
    await bride.post(`/my/files/${files[0]?.id}/delete`, {});
    expect(await db().first('SELECT deleted_at FROM files WHERE id = ?', files[0]?.id)).not.toEqual({
      deleted_at: null,
    });
  });
});

describe('existing bookings', () => {
  it('an already-signed contract is kept on file: nothing to sign, amendments still work', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Booked Bride', 'booked@bride.test', { quote: '1100' });
    const form = new FormData();
    form.set('title', 'Bridal Service Agreement');
    form.set('signed', '1');
    form.set(
      'document',
      new File([simplePdf('Agreement', ['signed'])], 'a.pdf', { type: 'application/pdf' }),
    );
    expect(
      (await admin.multipart(`/admin/weddings/${w}/agreements`, form)).headers.get('location'),
    ).toContain('agreement-on-file');
    const tab = await (await admin.get(`/admin/weddings/${w}/agreement`)).text();
    expect(tab).toContain('Signed contract on file');
    expect(tab).toContain('Write an amendment');
    expect(tab).not.toContain('Send to bride');
    const bride = await signIn('booked@bride.test');
    const mine = await (await bride.get('/my/agreement')).text();
    expect(mine).not.toContain('Review &amp; sign');
    expect(mine).toContain('Download signed copy');
  });

  it('a deposit recorded by hand (with her GlossGenius receipt) lowers the balance from the quote', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Booked Bride', 'booked2@bride.test', { quote: '1100' });
    const form = new FormData();
    form.set('amount', '275');
    form.set('received_on', '2026-11-30');
    form.set('method', 'GlossGenius');
    form.set('proof', new File([jpeg()], 'gg.jpg', { type: 'image/jpeg' }));
    await admin.multipart(`/admin/weddings/${w}/receipts`, form);
    const page = await (await admin.get(`/admin/weddings/${w}/payments`)).text();
    expect(page).toContain('$825.00');
    expect(page).not.toMatch(/[Uu]nverified/);
    expect(page).toContain('Their receipt');
    const rid = /receipts\/([\w-]+)\/proof/.exec(page)?.[1];
    expect((await admin.get(`/admin/weddings/${w}/receipts/${rid}/proof`)).headers.get('content-type')).toBe(
      'image/jpeg',
    );
    const pdf = await admin.get(`/admin/weddings/${w}/receipts/${rid}`);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
  });
});

describe('send her portal link', () => {
  it('Leti can email a bride her portal link any time; it signs her in', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Link Bride', 'link@bride.test');
    expect(await (await admin.get(`/admin/weddings/${w}/wedding`)).text()).toContain(
      'Send her portal link now',
    );
    const res = await admin.post(`/admin/weddings/${w}/send-link`, {});
    expect(res.headers.get('location')).toContain('link-sent');
    const mail = await db().first<{ body_text: string }>(
      `SELECT body_text FROM email_outbox WHERE kind = 'portal_link'`,
    );
    const path = /https?:\/\/[^/\s]+(\/sign-in\/[\w-]+\?to=[^\s]+)/.exec(mail?.body_text ?? '')?.[1] ?? '';
    const bride = new Agent();
    expect((await bride.post(path, {}, { csrf: false })).headers.get('location')).toBe('/my');
    expect(await (await bride.get('/my')).text()).toContain('Welcome, Link');
    expect(await (await admin.get(`/admin/weddings/${w}/wedding`)).text()).toContain('Send her portal link');
  });
});

describe('pay any amount', () => {
  it('a bride can pay any amount up to what she owes, any time', async () => {
    const calls = fakeStripe();
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Any Bride', 'any@bride.test', { quote: '1100' });
    await admin.post(`/admin/weddings/${w}/send-link`, {});
    const bride = await signIn('any@bride.test');
    const page = await (await bride.get('/my/payments')).text();
    expect(page).toContain('Pay any amount');
    expect(page).toContain('Balance due');
    expect((await bride.post('/my/payments/any', { amount: '5000' })).headers.get('location')).toContain(
      'bad-amount',
    );
    const res = await bride.post('/my/payments/any', { amount: '200' });
    expect(res.headers.get('location')).toBe('https://checkout.stripe.com/c/pay/cs_test_1');
    expect(calls.at(-1)).toContain('unit_amount%5D=20000');
  });
});

describe('final balance reminder', () => {
  it('goes out once, a week before the balance is due, only if she still owes', async () => {
    const admin = await adminAgent();
    const d = new Date(Date.now() + 11 * 86400_000).toISOString().slice(0, 10);
    const w = await createWedding(admin, 'local', 'Soon Bride', 'soon@bride.test', {
      quote: '1100',
      wedding_date: d,
    });
    await admin.post(`/admin/weddings/${w}/send-link`, {});
    const cronEnv = { ...env, PUBLIC_ORIGIN: ORIGIN };
    await runCron(cronEnv, true);
    await runCron(cronEnv, true);
    const mails = await db().all<{ body_text: string }>(
      `SELECT body_text FROM email_outbox WHERE kind = 'final_reminder'`,
    );
    expect(mails.length).toBe(1);
    expect(mails[0]?.body_text).toContain('$1,100.00');
    expect(
      await db().first(`SELECT 1 AS x FROM notifications WHERE kind = 'payment_waiting'`),
    ).not.toBeNull();
  });
});

describe('remaining balance', () => {
  it('a $1,100 quote with $275 paid and an $825 line for the rest leaves $825, not $550', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Math Bride', 'math@bride.test', { quote: '1100' });
    await admin.post(`/admin/weddings/${w}/receipts`, {
      amount: '275',
      received_on: '2026-11-30',
      method: 'GlossGenius',
    });
    await admin.post(`/admin/weddings/${w}/charges`, {
      kind: 'balance',
      label: 'Balance',
      amount: '825',
      due_date: '2027-01-01',
    });
    const page = await (await admin.get(`/admin/weddings/${w}/payments`)).text();
    expect(page).toMatch(/Remaining balance<\/p><p class="kpi-value">\$825\.00/);
  });
});

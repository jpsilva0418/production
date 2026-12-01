import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { runCron } from '../src/cron';
import { classify } from '../src/inquiries';
import {
  type Agent,
  adminAgent,
  Agent as BrowserAgent,
  db,
  freshState,
  inviteAndAccept,
  ORIGIN,
} from './helpers';

freshState();

const SECRET = 'test-intake-secret-0123456789abcdef';

function intake(fields: Record<string, string>, id = crypto.randomUUID(), secret = SECRET) {
  return new BrowserAgent().fetch('/intake/inquiry', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-intake-secret': secret },
    body: JSON.stringify({ id, fields }),
  });
}

const bride = (over: Record<string, string> = {}) => ({
  inquiryType: 'Bridal',
  fullName: 'Grace Lee',
  email: 'grace@example.com',
  phone: '555-0101',
  eventDate: '2027-09-12',
  venue: 'Wachusett Village Inn',
  city: 'Westminster',
  region: 'MA',
  bridalScope: 'Bride and bridal party',
  partySize: '4',
  styleNotes: 'Soft glam',
  ...over,
});

async function setUp(admin: Agent, auto = true) {
  await admin.post('/admin/settings/inquiries', {
    ...(auto ? { inquiry_auto_reply: 'on' } : {}),
    pricing_local_url: 'https://example.com/local-pricing.pdf',
    pricing_destination_url: 'https://example.com/destination-pricing.pdf',
    zoom_url: 'https://meet.google.com/abc-defg-hij',
    followup_days: '3,7',
  });
}

const mails = (kind: string) =>
  db().all<{ to_email: string; body_text: string }>(
    'SELECT to_email, body_text FROM email_outbox WHERE kind = ? ORDER BY rowid',
    kind,
  );
const only = async () =>
  (await db().first<Record<string, unknown>>('SELECT * FROM inquiries')) as Record<string, unknown>;

describe('classification', () => {
  it('answers only when the form is clear', () => {
    const c = (o: Partial<Record<'scope' | 'region' | 'travel' | 'city', string>>) =>
      classify({ scope: '', region: '', travel: '', city: '', ...o });
    expect(c({ region: 'MA' })).toBe('local');
    expect(c({ region: 'Massachusetts' })).toBe('local');
    expect(c({ region: 'MA', scope: 'Destination wedding' })).toBe('destination');
    expect(c({ region: 'Italy' })).toBe('destination');
    expect(c({ region: 'FL' })).toBe('destination');
    expect(c({ region: 'RI' })).toBeNull(); // close by: only Leti can tell
    expect(c({ region: 'CT' })).toBeNull();
    expect(c({})).toBeNull();
    expect(c({ travel: 'No' })).toBe('local');
  });
});

describe('website intake', () => {
  it('needs the shared secret, and creates nothing without it', async () => {
    expect((await intake(bride(), undefined, 'wrong-secret-wrong-secret-xx')).status).toBe(403);
    expect((await new BrowserAgent().fetch('/intake/inquiry', { method: 'POST', body: '{}' })).status).toBe(
      403,
    );
    expect(await db().first('SELECT 1 AS x FROM inquiries')).toBeNull();
  });

  it('records the inquiry once, even if the website sends it twice', async () => {
    await adminAgent();
    const id = crypto.randomUUID();
    const first = await intake(bride(), id);
    expect(await first.json()).toMatchObject({ ok: true, duplicate: false });
    expect(await (await intake(bride(), id)).json()).toMatchObject({ ok: true, duplicate: true });
    expect((await db().all('SELECT 1 AS x FROM inquiries')).length).toBe(1);
    expect(await only()).toMatchObject({
      bride_name: 'Grace Lee',
      email: 'grace@example.com',
      status: 'new',
      category: 'local',
      source: 'website',
    });
  });

  it('auto-replies with the right pricing guide and Zoom link, then moves to pending', async () => {
    const admin = await adminAgent();
    await setUp(admin);
    await intake(bride());
    await intake(bride({ fullName: 'Ana Costa', email: 'ana@example.com', region: 'Portugal' }));
    const pricing = await mails('inquiry_pricing');
    expect(pricing.map((m) => m.to_email)).toEqual(['grace@example.com', 'ana@example.com']);
    expect(pricing[0]?.body_text).toContain('local-pricing.pdf');
    expect(pricing[1]?.body_text).toContain('destination-pricing.pdf');
    expect(pricing[0]?.body_text).toContain('https://meet.google.com/abc-defg-hij');
    expect(
      (await db().all(`SELECT status FROM inquiries`)).every(
        (r) => (r as { status: string }).status === 'pending',
      ),
    ).toBe(true);
  });

  it('sends nothing while auto-reply is off or the pricing links are missing', async () => {
    const admin = await adminAgent();
    await intake(bride()); // links not set up yet (auto-reply on by default)
    await setUp(admin, false);
    await intake(bride({ email: 'two@example.com' }));
    expect(await mails('inquiry_pricing')).toEqual([]);
    expect(await mails('inquiry_choice')).toEqual([]);
  });

  it('asks local or destination when unclear, and the bride’s one-tap answer sends the right guide once', async () => {
    const admin = await adminAgent();
    await setUp(admin);
    await intake(bride({ region: 'RI' }));
    const [ask] = await mails('inquiry_choice');
    expect(await mails('inquiry_pricing')).toEqual([]);
    const link = /\/choose\/[\w-]+\/destination/.exec(ask?.body_text ?? '')?.[0] ?? '';
    expect(link).not.toBe('');
    const visitor = new BrowserAgent();
    expect((await visitor.get(link)).status).toBe(200); // opening it (or an email scanner) changes nothing
    expect((await only()).category).toBeNull();
    expect((await visitor.post(link, {}, { csrf: false })).status).toBe(200);
    expect(await only()).toMatchObject({
      category: 'destination',
      category_source: 'bride',
      status: 'pending',
    });
    expect((await mails('inquiry_pricing'))[0]?.body_text).toContain('destination-pricing.pdf');
    expect((await visitor.post(link, {}, { csrf: false })).status).toBe(410);
    expect((await mails('inquiry_pricing')).length).toBe(1);
  });
});

describe('follow-ups', () => {
  it('follow up on the schedule, at most twice, and stop when Leti decides', async () => {
    const admin = await adminAgent();
    await setUp(admin);
    await intake(bride());
    await intake(bride({ fullName: 'Ana Costa', email: 'ana@example.com' }));
    const cron = () => runCron({ ...env, PUBLIC_ORIGIN: ORIGIN });
    await cron();
    expect(await mails('inquiry_followup')).toEqual([]); // not due yet
    const past = (d: number) => new Date(Date.now() - d * 86400_000).toISOString();
    await db().run('UPDATE inquiries SET pricing_sent_at = ?, next_followup_at = ?', past(10), past(7));
    await cron();
    expect((await mails('inquiry_followup')).length).toBe(2);
    // Leti accepts Ana: her follow-ups stop. Grace gets the final one, then nothing more.
    const ana = await db().first<{ id: string }>(`SELECT id FROM inquiries WHERE email = 'ana@example.com'`);
    await admin.post(`/admin/inquiries/${ana?.id}/accept`, { category: 'local' });
    await db().run('UPDATE inquiries SET next_followup_at = ? WHERE next_followup_at IS NOT NULL', past(1));
    await cron();
    await cron();
    const sent = await mails('inquiry_followup');
    expect(sent.map((m) => m.to_email)).toEqual([
      'grace@example.com',
      'ana@example.com',
      'grace@example.com',
    ]);
    expect(sent[2]?.body_text).toContain("I won't follow up again");
  });

  it('can be paused per bride', async () => {
    const admin = await adminAgent();
    await setUp(admin);
    await intake(bride());
    const i = await only();
    await admin.post(`/admin/inquiries/${i.id}/followups`, { to: 'off' });
    await db().run('UPDATE inquiries SET next_followup_at = ?', new Date(Date.now() - 1000).toISOString());
    await runCron({ ...env, PUBLIC_ORIGIN: ORIGIN });
    expect(await mails('inquiry_followup')).toEqual([]);
  });
});

describe('Leti’s decisions', () => {
  it('accept creates a filled-in bride profile and invites her', async () => {
    const admin = await adminAgent();
    await intake(bride());
    const i = await only();
    const res = await admin.post(`/admin/inquiries/${i.id}/accept`, { category: 'local', invite: '1' });
    expect(res.headers.get('location')).toMatch(
      /\/admin\/weddings\/[\w-]+\/wedding\?m=inquiry-booked-invited/,
    );
    const w = await db().first<Record<string, unknown>>('SELECT * FROM weddings');
    expect(w).toMatchObject({
      category: 'local',
      bride_name: 'Grace Lee',
      bride_email: 'grace@example.com',
      wedding_date: '2027-09-12',
      venue: 'Wachusett Village Inn',
      location: 'Westminster, MA',
      party_size: 4,
    });
    expect(await only()).toMatchObject({ status: 'booked', wedding_id: w?.id });
    expect((await mails('invite')).map((m) => m.to_email)).toEqual(['grace@example.com']);
    // Cannot be accepted twice.
    await admin.post(`/admin/inquiries/${i.id}/accept`, { category: 'local' });
    expect((await db().all('SELECT 1 AS x FROM weddings')).length).toBe(1);
  });

  it('decline emails her reason and closes the inquiry', async () => {
    const admin = await adminAgent();
    await intake(bride());
    const i = await only();
    expect(
      (await admin.post(`/admin/inquiries/${i.id}/decline`, { reason: '' })).headers.get('location'),
    ).toContain('bad-input');
    await admin.post(`/admin/inquiries/${i.id}/decline`, {
      reason: 'My calendar is already fully booked on your wedding date.',
    });
    expect(await only()).toMatchObject({ status: 'declined' });
    const [m] = await mails('inquiry_decline');
    expect(m?.to_email).toBe('grace@example.com');
    // Leticia's own message, with the date filled in; "fully booked" needs no extra reason.
    expect(m?.body_text).toContain('Hi Grace,');
    expect(m?.body_text).toContain(
      "I'm unable to accommodate your bridal makeup booking for September 12, 2027.",
    );
    expect(m?.body_text).not.toContain('fully booked');
    expect(m?.body_text).toContain(
      'With love,\nLeticia Silva\nLeti Silva Beauty\nbridal@letisilvabeauty.com',
    );
    expect(m?.body_text).not.toContain('[');
  });

  it('search finds inquiries across every status', async () => {
    const admin = await adminAgent();
    await intake(bride());
    await intake(bride({ fullName: 'Ana Costa', email: 'ana@example.com', venue: 'Quinta do Lago' }));
    const ana = await db().first<{ id: string }>(`SELECT id FROM inquiries WHERE email = 'ana@example.com'`);
    await admin.post(`/admin/inquiries/${ana?.id}/decline`, {
      reason: 'Outside the area I am able to travel to.',
    });
    const page = await (await admin.get('/admin/inquiries?q=quinta')).text();
    expect(page).toContain('Ana Costa');
    expect(page).not.toContain('Grace Lee');
    expect(await (await admin.get('/admin/inquiries')).text()).toContain('Grace Lee');
  });

  it('brides and signed-out visitors cannot see or touch inquiries', async () => {
    const admin = await adminAgent();
    await intake(bride());
    const i = await only();
    const wedding = await (async () => {
      await admin.post('/admin/brides/local/new', {
        category: 'local',
        bride_name: 'Olivia',
        bride_email: 'olivia@example.com',
        party_size: '1',
      });
      return (await db().first<{ id: string }>(`SELECT id FROM weddings`))?.id ?? '';
    })();
    const client = await inviteAndAccept(admin, wedding, 'olivia@example.com');
    for (const path of ['/admin/inquiries', `/admin/inquiries/${i.id}`])
      expect((await client.get(path)).status).toBe(404);
    expect((await client.post(`/admin/inquiries/${i.id}/decline`, { reason: 'xxxxxxxx' })).status).toBe(404);
    expect((await new BrowserAgent().get('/admin/inquiries')).status).toBe(303);
    expect((await only()).status).toBe('new');
  });
});

describe('pasting links into Settings', () => {
  it('cleans up pasted links and keeps everything else when one is wrong', async () => {
    const { normalizeLink } = await import('../src/inquiries');
    expect(normalizeLink('  https://drive.google.com/file/d/abc/view?usp=sharing  ')).toBe(
      'https://drive.google.com/file/d/abc/view?usp=sharing',
    );
    expect(normalizeLink('drive.google.com/file/d/abc/view')).toBe(
      'https://drive.google.com/file/d/abc/view',
    );
    expect(normalizeLink('http://canva.com/design/x.')).toBe('https://canva.com/design/x');
    expect(normalizeLink('"https://meet.google.com/abc-defg-hij"')).toBe(
      'https://meet.google.com/abc-defg-hij',
    );
    expect(normalizeLink('<https://calendar.app.google/xyz>')).toBe('https://calendar.app.google/xyz');
    expect(normalizeLink('my pricing guide')).toBe('');
    expect(normalizeLink('javascript:alert(1)')).toBe('');
    const admin = await adminAgent();
    const res = await admin.post('/admin/settings/inquiries', {
      inquiry_auto_reply: 'on',
      pricing_local_url: ' drive.google.com/file/d/local ',
      pricing_destination_url: 'not a link',
      zoom_url: 'https://meet.google.com/abc-defg-hij',
      followup_days: '3,7',
    });
    expect(res.headers.get('location')).toContain('m=bad-link');
    const s = Object.fromEntries(
      (await db().all<{ key: string; value: string }>('SELECT key, value FROM settings')).map((r) => [
        r.key,
        r.value,
      ]),
    );
    expect(s.pricing_local_url).toBe('https://drive.google.com/file/d/local');
    expect(s.zoom_url).toBe('https://meet.google.com/abc-defg-hij');
    expect(s.pricing_destination_url).toBeUndefined();
    const page = await (await admin.get(res.headers.get('location') ?? '')).text();
    expect(page).toContain('destination pricing guide');
    // Arbitrary text in the address bar is never shown.
    expect(
      await (await admin.get('/admin/settings?m=bad-link&what=Call%20555-0000%20now')).text(),
    ).not.toContain('555-0000');
  });
});

describe('pricing guide PDFs', () => {
  it('upload, serve byte-for-byte on a private link, and feed the automatic reply', async () => {
    const { simplePdf } = await import('../src/seed');
    const { sha256Hex } = await import('../src/crypto');
    const admin = await adminAgent();
    // A multi-megabyte PDF, to exercise the chunked storage.
    const head = new Uint8Array(simplePdf('Local pricing', ['Signature Bridal']));
    const big = new Uint8Array(2_300_000);
    big.set(head);
    crypto.getRandomValues(big.subarray(head.length, head.length + 60_000));
    const pdf = big.buffer as ArrayBuffer;
    expect(
      (await admin.upload('/admin/settings/guides/local?name=Local%20Pricing.pdf', pdf, 'application/pdf'))
        .status,
    ).toBe(200);
    expect(
      (
        await admin.upload(
          '/admin/settings/guides/destination',
          simplePdf('Destination', ['x']),
          'application/pdf',
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await admin.upload(
          '/admin/settings/guides/local',
          new TextEncoder().encode('hello').buffer as ArrayBuffer,
          'application/pdf',
        )
      ).status,
    ).toBe(415);
    expect((await admin.upload('/admin/settings/guides/elsewhere', pdf, 'application/pdf')).status).toBe(404);

    const g = await db().first<{ token: string }>(`SELECT token FROM guides WHERE kind = 'local'`);
    const res = await new BrowserAgent().get(`/guide/${g?.token}`);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(await sha256Hex(await res.arrayBuffer())).toBe(await sha256Hex(pdf));
    expect((await new BrowserAgent().get('/guide/not-a-real-token')).status).toBe(404);

    // With both guides uploaded, a new inquiry gets Leticia's welcome email with the PDF
    // attached and her booking link under "Schedule Your Bridal Consultation".
    await db().run(
      `INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('zoom_url', 'https://calendar.app.google/book-leti', 'x')`,
    );
    await intake(bride());
    const [mail] = await mails('inquiry_pricing');
    expect(mail?.body_text).toContain("I've attached my Bridal Services & Pricing Guide");
    // Greeted by her own first name, not a generic "Hi beautiful".
    expect(mail?.body_text?.startsWith('Hi Grace,')).toBe(true);
    expect(mail?.body_text).toContain(
      'Schedule Your Bridal Consultation:\nhttps://calendar.app.google/book-leti',
    );
    expect(mail?.body_text).not.toContain('[Insert');
    // Only Leti can upload.
    expect(
      (await new BrowserAgent().fetch('/admin/settings/guides/local', { method: 'POST', body: pdf })).status,
    ).toBe(401);
  });
});

describe('catch-up replies', () => {
  it('an inquiry that arrived before setup gets its email automatically once setup is saved', async () => {
    const admin = await adminAgent();
    // Auto-reply on, but no pricing links yet: the inquiry waits.
    await admin.post('/admin/settings/inquiries', { inquiry_auto_reply: 'on', followup_days: '3,7' });
    await intake(bride());
    expect(await mails('inquiry_pricing')).toEqual([]);
    expect((await only()).status).toBe('new');
    // Finishing setup sends it — nobody presses "Send pricing".
    await setUp(admin);
    await new Promise((r) => setTimeout(r, 50));
    const [mail] = await mails('inquiry_pricing');
    expect(mail?.to_email).toBe('grace@example.com');
    expect(mail?.body_text).toContain(
      'Schedule Your Bridal Consultation:\nhttps://meet.google.com/abc-defg-hij',
    );
    expect((await only()).status).toBe('pending');
    // Saving again never sends a second copy.
    await setUp(admin);
    await new Promise((r) => setTimeout(r, 50));
    expect((await mails('inquiry_pricing')).length).toBe(1);
  });
});

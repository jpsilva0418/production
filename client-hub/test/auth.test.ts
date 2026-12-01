import { describe, expect, it } from 'vitest';
import { readConfig } from '../src/env';
import {
  Agent,
  adminAgent,
  createWedding,
  db,
  freshState,
  insertUser,
  inviteAndAccept,
  lastMail,
  signIn,
  store,
} from './helpers';

freshState();

describe('signed-out visitors', () => {
  it('are sent to sign-in for every private page and never see data', async () => {
    const a = new Agent();
    for (const path of [
      '/admin',
      '/admin/brides/local',
      '/admin/payments',
      '/admin/export',
      '/my',
      '/my/agreement',
      '/my/payments',
    ]) {
      const res = await a.get(path);
      expect(res.status, path).toBe(303);
      expect(res.headers.get('location')).toBe('/login');
    }
    expect((await a.post('/admin/settings', {}, { csrf: false })).status).toBe(401);
  });

  it('get strict security headers', async () => {
    const res = await new Agent().get('/login');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-robots-tag')).toContain('noindex');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('strict-transport-security')).toContain('max-age');
  });
});

describe('sign-in links', () => {
  it('reveal nothing about unknown addresses and create no account or link', async () => {
    const res = await new Agent().post('/login', { email: 'stranger@nowhere.test' }, { csrf: false });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Check your email');
    expect(await db().first('SELECT 1 AS x FROM email_outbox')).toBeNull();
    expect(await db().first('SELECT 1 AS x FROM login_tokens')).toBeNull();
    expect(await db().first('SELECT 1 AS x FROM users')).toBeNull();
  });

  it('are captured, never expire, and keep working (owner decision)', async () => {
    await insertUser('admin', 'leti@studio.test', 'Leti Silva');
    const a = new Agent();
    await a.post('/login', { email: 'LETI@studio.test ' }, { csrf: false });
    const mail = await lastMail('leti@studio.test', 'login');
    expect(mail.status).toBe('captured');
    expect(mail.token.length).toBeGreaterThan(40);
    // Only the hash of the token is stored.
    expect(await db().first('SELECT 1 AS x FROM login_tokens WHERE token_hash = ?', mail.token)).toBeNull();

    // Merely opening the link (as an email scanner would) does not spend it.
    expect((await a.get(`/sign-in/${mail.token}`)).status).toBe(200);
    const first = await a.post(`/sign-in/${mail.token}`, {}, { csrf: false });
    expect(first.status).toBe(303);
    expect(first.headers.get('location')).toBe('/admin');
    expect(first.headers.get('set-cookie')).toMatch(/__Host-atelier=.+HttpOnly; Secure; SameSite=Lax/);
    expect((await a.get('/admin')).status).toBe(200);

    expect(
      await db().first('SELECT 1 AS x FROM login_tokens WHERE expires_at LIKE ?', '9999%'),
    ).not.toBeNull();
    // Tapped again later, in another browser: still signs in.
    const later = new Agent();
    expect((await later.post(`/sign-in/${mail.token}`, {}, { csrf: false })).status).toBe(303);
    expect((await later.get('/admin')).status).toBe(200);
    // Switching the account off kills every link at once.
    await db().run(`UPDATE users SET status = 'disabled'`);
    expect((await new Agent().post(`/sign-in/${mail.token}`, {}, { csrf: false })).status).toBe(410);
  });

  it('in a bride’s email open the exact page, signed in, even in another app days later', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Olivia Bennett', 'olivia@example.com');
    await inviteAndAccept(admin, w, 'olivia@example.com');
    await admin.post(`/admin/messages/${w}`, { body: 'Your trial is booked!' });
    await new Promise((r) => setTimeout(r, 60));
    const mail = await db().first<{ body_text: string }>(
      `SELECT body_text FROM email_outbox WHERE kind = 'notice' AND to_email = 'olivia@example.com'`,
    );
    const path = /https?:\/\/[^/\s]+(\/sign-in\/[\w-]+\?to=[^\s]+)/.exec(mail?.body_text ?? '')?.[1] ?? '';
    expect(path).toContain('to=%2Fmy%2Fmessages');
    // Days later, in the Gmail app's browser (not signed in there):
    await db().run(`UPDATE login_tokens SET created_at = '2020-01-01T00:00:00.000Z'`);
    const gmail = new Agent();
    expect((await gmail.get(path)).status).toBe(200);
    const open = await gmail.post(path, {}, { csrf: false });
    expect(open.headers.get('location')).toBe('/my/messages');
    expect((await gmail.get('/my/messages')).status).toBe(200);
    // Already signed in on that device: the link goes straight to the page.
    expect((await gmail.get(path)).headers.get('location')).toBe('/my/messages');
    // A link can never send her off the portal.
    const evil = path.replace(/to=[^&]+/, 'to=https%3A%2F%2Fevil.test');
    expect((await new Agent().post(evil, {}, { csrf: false })).headers.get('location')).toBe('/my');
  });

  it('stop working if they were ever given an end date', async () => {
    await insertUser('admin', 'leti@studio.test', 'Leti Silva');
    await new Agent().post('/login', { email: 'leti@studio.test' }, { csrf: false });
    const { token } = await lastMail('leti@studio.test', 'login');
    await db().run('UPDATE login_tokens SET expires_at = ?', new Date(Date.now() - 1000).toISOString());
    expect((await new Agent().get(`/sign-in/${token}`)).status).toBe(410);
    expect((await new Agent().post(`/sign-in/${token}`, {}, { csrf: false })).status).toBe(410);
  });

  it('are rate limited per address and per network', async () => {
    await insertUser('admin', 'leti@studio.test', 'Leti Silva');
    const a = new Agent();
    for (let i = 0; i < 8; i++)
      expect((await a.post('/login', { email: 'leti@studio.test' }, { csrf: false })).status).toBe(200);
    const sent = await db().first<{ n: number }>('SELECT COUNT(*) AS n FROM login_tokens');
    expect(sent?.n).toBe(5);
    let last = 200;
    for (let i = 0; i < 15; i++)
      last = (await a.post('/login', { email: `x${i}@nowhere.test` }, { csrf: false })).status;
    expect(last).toBe(429);
  });
});

describe('sessions', () => {
  it('end at sign-out, and a forged or stale cookie is worthless', async () => {
    const admin = await adminAgent();
    const old = admin.cookie;
    expect((await admin.post('/sign-out')).status).toBe(303);
    const replay = new Agent();
    replay.cookie = old;
    expect((await replay.get('/admin')).status).toBe(303);
    replay.cookie = '__Host-atelier=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    expect((await replay.get('/admin')).status).toBe(303);
  });

  it('stop working the moment an account is switched off or the session expires', async () => {
    const id = await insertUser('client', 'bride@example.com', 'A Bride');
    const bride = await signIn('bride@example.com');
    await db().run(`UPDATE users SET status = 'disabled' WHERE id = ?`, id);
    expect((await bride.get('/my')).status).toBe(303);
    await db().run(`UPDATE users SET status = 'active' WHERE id = ?`, id);
    await db().run('UPDATE sessions SET expires_at = ?', new Date(Date.now() - 1000).toISOString());
    expect((await bride.get('/my')).status).toBe(303);
  });

  it('reject state-changing requests without the CSRF token or from another site', async () => {
    const admin = await adminAgent();
    const fields = { contact_email: 'evil@attacker.test', invite_expiry_days: '7', display_name: 'Hacked' };
    expect((await admin.post('/admin/settings', fields, { csrf: false })).status).toBe(403);
    expect((await admin.post('/admin/settings', fields, { csrf: 'wrong-token' })).status).toBe(403);
    expect((await admin.post('/admin/settings', fields, { origin: 'https://attacker.test' })).status).toBe(
      403,
    );
    expect((await admin.post('/admin/settings', fields, { origin: 'null' })).status).toBe(403);
    expect(await db().first('SELECT 1 AS x FROM settings')).toBeNull();
    expect(
      (
        await admin.post('/admin/settings', {
          ...fields,
          contact_email: 'bridal@letisilvabeauty.com',
          display_name: 'Leti',
        })
      ).status,
    ).toBe(303);
  });
});

describe('one-time admin setup', () => {
  const form = { name: 'Leti Silva', email: 'leti@studio.test' };

  it('needs the secret setup code', async () => {
    const res = await new Agent().post('/setup', { ...form, token: 'guess' }, { csrf: false });
    expect(res.status).toBe(422);
    expect(await db().first('SELECT 1 AS x FROM users')).toBeNull();
  });

  it('creates the owner once, then disappears for good', async () => {
    const a = new Agent();
    const res = await a.post(
      '/setup',
      { ...form, token: 'test-setup-token-0123456789abcdef' },
      { csrf: false },
    );
    expect(res.status).toBe(303);
    expect((await a.get('/admin')).status).toBe(200);
    expect((await new Agent().get('/setup')).status).toBe(404);
    const again = await new Agent().post(
      '/setup',
      { name: 'Mallory', email: 'mallory@attacker.test', token: 'test-setup-token-0123456789abcdef' },
      { csrf: false },
    );
    expect(again.status).toBe(404);
    const admins = await db().all(`SELECT email FROM users WHERE role = 'admin'`);
    expect(admins).toEqual([{ email: 'leti@studio.test' }]);
  });
});

describe('preview tools', () => {
  it('need the reviewer key', async () => {
    expect((await new Agent().post('/preview/sign-in', { as: 'admin' }, { csrf: false })).status).toBe(404);
    expect((await new Agent().get('/preview?key=wrong')).status).toBe(404);
    expect((await new Agent().fetch('/preview/seed', { method: 'POST' })).status).toBe(404);
    expect(await db().first('SELECT 1 AS x FROM users')).toBeNull();
  });

  it('re-create the sample data when its stored files are gone (storage was swapped)', async () => {
    const seed = () =>
      new Agent()
        .fetch('/preview/seed', { method: 'POST', headers: { 'x-preview-key': 'test-preview-key' } })
        .then((r) => r.json() as Promise<{ result: string }>);
    expect((await seed()).result).toBe('seeded');
    expect((await seed()).result).toBe('skipped');
    await store().clear();
    expect((await seed()).result).toBe('seeded');
    const row = await db().first<{ storage_key: string }>(
      'SELECT storage_key FROM files WHERE storage_key IS NOT NULL LIMIT 1',
    );
    expect(await store().get(row?.storage_key ?? '')).not.toBeNull();
  });

  it('cannot exist in production, whatever is configured', () => {
    const prod = readConfig({
      ASSETS: {} as Fetcher,
      PORTAL_ENV: 'production',
      PREVIEW_ACCESS_KEY: 'k',
      SIGNING_MODE: 'demo',
      EMAIL_MODE: 'live',
      STRIPE_MODE: 'live',
      FILE_BACKEND: 'interim',
    });
    expect(prod.previewTools).toBe(false);
    expect(prod.signingMode).toBe('disabled'); // a demonstration signature is never collected in production
    expect(prod.emailMode).toBe('capture'); // "live" without a key sends nothing
    expect(prod.stripeMode).toBe('disabled'); // "live" without both secrets charges nothing
    expect(prod.fileBackend).toBe('none'); // interim storage is preview-only
    // Anything unrecognised is treated as production — the safe side.
    expect(readConfig({ ASSETS: {} as Fetcher, PORTAL_ENV: 'staging', PREVIEW_ACCESS_KEY: 'k' }).env).toBe(
      'production',
    );
  });
});

describe('staying signed in', () => {
  it('a session never expires and the cookie renews itself while in use', async () => {
    const admin = await adminAgent();
    const res = await admin.get('/admin');
    expect(res.status).toBe(200);
    const row = await db().first<{ expires_at: string }>('SELECT expires_at FROM sessions');
    expect(Date.parse(row?.expires_at ?? '') - Date.now()).toBeGreaterThan(50 * 365 * 86400_000);
    // Simulate a visit two months later: the expiry slides forward and the cookie is re-issued.
    const later = new Date(Date.now() - 60 * 86400_000).toISOString();
    await db().run(
      'UPDATE sessions SET last_seen_at = ?, expires_at = ?',
      later,
      new Date(Date.now() + 300 * 86400_000).toISOString(),
    );
    const again = await admin.get('/admin');
    expect(again.status).toBe(200);
    expect(again.headers.get('set-cookie')).toMatch(/Max-Age=34560000/); // 400 days, the browser maximum
    const renewed = await db().first<{ expires_at: string }>('SELECT expires_at FROM sessions');
    expect(Date.parse(renewed?.expires_at ?? '') - Date.now()).toBeGreaterThan(50 * 365 * 86400_000);
  });

  it('invitations never expire and keep signing her in', async () => {
    const admin = await adminAgent();
    const id = await createWedding(admin, 'local', 'Olivia Bennett', 'olivia@example.com');
    await admin.post(`/admin/weddings/${id}/invite`);
    const inv = await db().first<{ expires_at: string }>('SELECT expires_at FROM invitations');
    expect(inv?.expires_at.startsWith('9999')).toBe(true);
    const { token } = await lastMail('olivia@example.com', 'invite');
    expect((await new Agent().post(`/invite/${token}`, {}, { csrf: false })).status).toBe(303);
    const later = new Agent();
    const again = await later.post(`/invite/${token}`, {}, { csrf: false });
    expect(again.status).toBe(303);
    expect((await later.get('/my')).status).toBe(200);
    expect((await db().all('SELECT id FROM users')).length).toBe(2);
  });
});

describe('profile photos', () => {
  const jpg = (n = 3000) => {
    const a = new Uint8Array(n);
    a.set([0xff, 0xd8, 0xff, 0xe0]);
    return a.buffer as ArrayBuffer;
  };
  const upload = async (a: Agent, body: ArrayBuffer, type = 'image/jpeg') =>
    a.fetch('/account/avatar', {
      method: 'POST',
      headers: { 'content-type': type, 'x-csrf-token': await a.csrf(), origin: 'https://portal.test' },
      body,
    });

  it('each person changes only their own; brides see their own and Leti’s, never another bride’s', async () => {
    const admin = await adminAgent();
    const a = await createWedding(admin, 'local', 'Alice', 'alice@example.com');
    const b = await createWedding(admin, 'local', 'Bea', 'bea@example.com');
    const { inviteAndAccept } = await import('./helpers');
    const alice = await inviteAndAccept(admin, a, 'alice@example.com');
    const bea = await inviteAndAccept(admin, b, 'bea@example.com');
    expect((await upload(admin, jpg())).status).toBe(200);
    expect((await upload(alice, jpg())).status).toBe(200);
    const ids = Object.fromEntries(
      (await db().all<{ email: string; id: string }>('SELECT email, id FROM users')).map((u) => [
        u.email,
        u.id,
      ]),
    );
    expect((await alice.get(`/avatar/${ids['alice@example.com']}`)).status).toBe(200);
    expect((await alice.get(`/avatar/${ids['leti@studio.test']}`)).status).toBe(200);
    expect((await bea.get(`/avatar/${ids['alice@example.com']}`)).status).toBe(404);
    expect((await admin.get(`/avatar/${ids['alice@example.com']}`)).status).toBe(200);
    expect((await new Agent().get(`/avatar/${ids['alice@example.com']}`)).status).toBe(303);
    // The top bar shows the photo and links to where it can be changed.
    expect(await (await alice.get('/my')).text()).toContain(`/avatar/${ids['alice@example.com']}?v=`);
  });

  it('accepts only small real JPEGs, and needs the CSRF token', async () => {
    const admin = await adminAgent();
    expect((await upload(admin, jpg(), 'image/png')).status).toBe(415);
    expect((await upload(admin, new TextEncoder().encode('<svg/>').buffer as ArrayBuffer)).status).toBe(415);
    expect((await upload(admin, jpg(400 * 1024))).status).toBe(413);
    const noToken = await admin.fetch('/account/avatar', {
      method: 'POST',
      headers: { 'content-type': 'image/jpeg' },
      body: jpg(),
    });
    expect(noToken.status).toBe(403);
    expect(await db().first('SELECT 1 AS x FROM users WHERE avatar IS NOT NULL')).toBeNull();
  });
});

describe('remembered email', () => {
  it('a successful sign-in remembers the email; a guess typed on the page does not', async () => {
    const a = new Agent();
    expect(await (await a.get('/login')).text()).not.toContain('value="leti@studio.test"');
    const res = await a.post('/login', { email: 'wrong@studio.test' }, { csrf: false });
    // The page echoes the address so a typo or the wrong inbox is obvious…
    expect(await res.text()).toContain('wrong@studio.test');
    // …but nothing unverified is remembered.
    expect(res.headers.get('set-cookie') ?? '').not.toContain('atelier_email=');
    const admin = await adminAgent();
    const visit = await admin.get('/admin');
    const cookie =
      (visit.headers.get('set-cookie') ?? '')
        .split(/,(?=\s*\w+=)/)
        .find((c) => c.includes('atelier_email='))
        ?.split(';')[0]
        ?.trim() ?? '';
    expect(cookie).toContain('atelier_email=leti%40studio.test');
    const page = await (await a.fetch('/login', { headers: { cookie } })).text();
    expect(page).toContain('value="leti@studio.test"');
  });
});

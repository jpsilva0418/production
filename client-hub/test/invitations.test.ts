import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/crypto';
import { newId, now } from '../src/db';
import { Agent, adminAgent, createWedding, db, freshState, inviteAndAccept, lastMail } from './helpers';

freshState();

const users = () => db().all<{ email: string; role: string }>('SELECT email, role FROM users ORDER BY email');

describe('invitations', () => {
  it('create exactly one client account, bound to the invited wedding and address', async () => {
    const admin = await adminAgent();
    const id = await createWedding(admin, 'local', 'Olivia Bennett', 'olivia@example.com');
    // Creating a wedding emails nobody.
    expect(await db().first(`SELECT 1 AS x FROM email_outbox WHERE kind = 'invite'`)).toBeNull();

    const review = await admin.get(`/admin/weddings/${id}/invite`);
    expect(await review.text()).toContain('Review before sending');

    const bride = await inviteAndAccept(admin, id, 'olivia@example.com');
    const mail = await lastMail('olivia@example.com', 'invite');
    expect(mail.status).toBe('captured');
    expect((await bride.get('/my')).status).toBe(200);
    expect(await users()).toEqual([
      { email: 'leti@studio.test', role: 'admin' },
      { email: 'olivia@example.com', role: 'client' },
    ]);
    const w = await db().first<{ client_user_id: string }>(
      'SELECT client_user_id FROM weddings WHERE id = ?',
      id,
    );
    expect(w?.client_user_id).toBeTruthy();
    // An invited bride is a client: the admin workspace does not exist for her.
    expect((await bride.get('/admin')).status).toBe(404);
  });

  it('keep signing her in after she accepts, without creating anyone new', async () => {
    const admin = await adminAgent();
    const id = await createWedding(admin, 'local', 'Olivia Bennett', 'olivia@example.com');
    await inviteAndAccept(admin, id, 'olivia@example.com');
    const { token } = await lastMail('olivia@example.com', 'invite');
    const later = new Agent();
    expect((await later.get(`/invite/${token}`)).status).toBe(200);
    expect((await later.post(`/invite/${token}`, {}, { csrf: false })).status).toBe(303);
    expect((await later.get('/my')).status).toBe(200);
    expect((await users()).length).toBe(2);
    // Once her address changes, the old invitation stops working.
    await db().run(`UPDATE users SET email = 'new@example.com' WHERE role = 'client'`);
    expect((await new Agent().post(`/invite/${token}`, {}, { csrf: false })).status).toBe(410);
  });

  it('expire', async () => {
    const admin = await adminAgent();
    const id = await createWedding(admin, 'local', 'Olivia Bennett', 'olivia@example.com');
    await admin.post(`/admin/weddings/${id}/invite`);
    const { token } = await lastMail('olivia@example.com', 'invite');
    await db().run('UPDATE invitations SET expires_at = ?', new Date(Date.now() - 1000).toISOString());
    expect((await new Agent().post(`/invite/${token}`, {}, { csrf: false })).status).toBe(410);
    expect((await users()).length).toBe(1);
  });

  it('can be revoked; resending keeps the earlier email working too', async () => {
    const admin = await adminAgent();
    const id = await createWedding(admin, 'local', 'Olivia Bennett', 'olivia@example.com');
    await admin.post(`/admin/weddings/${id}/invite`);
    const first = (await lastMail('olivia@example.com', 'invite')).token;
    await admin.post(`/admin/weddings/${id}/invite`);
    const second = (await lastMail('olivia@example.com', 'invite')).token;
    expect(second).not.toBe(first);
    // Revoking withdraws every unused invitation.
    await admin.post(`/admin/weddings/${id}/invite/revoke`);
    expect((await new Agent().post(`/invite/${first}`, {}, { csrf: false })).status).toBe(410);
    expect((await new Agent().post(`/invite/${second}`, {}, { csrf: false })).status).toBe(410);
    expect((await users()).length).toBe(1);
    // A fresh invitation after that, and the bride opens an older resend later: still works.
    await admin.post(`/admin/weddings/${id}/invite`);
    const third = (await lastMail('olivia@example.com', 'invite')).token;
    await admin.post(`/admin/weddings/${id}/invite`);
    expect((await new Agent().post(`/invite/${third}`, {}, { csrf: false })).status).toBe(303);
  });

  it('cannot be guessed, and an uninvited person can never create an account', async () => {
    await adminAgent();
    for (const token of ['x', 'a'.repeat(43), '..%2F..%2Fadmin', '%00']) {
      expect((await new Agent().post(`/invite/${token}`, {}, { csrf: false })).status).toBe(410);
    }
    // There is no registration endpoint of any kind.
    for (const path of ['/register', '/signup', '/users', '/api/users']) {
      expect(
        (await new Agent().post(path, { email: 'me@attacker.test', role: 'admin' }, { csrf: false })).status,
      ).toBe(404);
    }
    expect((await users()).length).toBe(1);
  });

  it('can never grant admin, even if an invitation row pointed at the owner', async () => {
    const admin = await adminAgent();
    // The form refuses to use the studio's own sign-in address for a bride…
    const res = await admin.post('/admin/brides/local/new', {
      category: 'local',
      bride_name: 'Sneaky',
      bride_email: 'leti@studio.test',
      party_size: '1',
    });
    expect(res.status).toBe(422);
    // …and even a hand-crafted invitation row for that address is refused on acceptance.
    const id = await createWedding(admin, 'local', 'Olivia Bennett', 'olivia@example.com');
    const adminRow = await db().first<{ id: string }>(`SELECT id FROM users WHERE role = 'admin'`);
    const token = 'crafted-token-crafted-token-crafted-token-1234';
    await db().run(
      'INSERT INTO invitations (id, wedding_id, email, token_hash, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      newId(),
      id,
      'leti@studio.test',
      await sha256Hex(token),
      new Date(Date.now() + 86400_000).toISOString(),
      adminRow?.id,
      now(),
    );
    const mallory = new Agent();
    expect((await mallory.post(`/invite/${token}`, {}, { csrf: false })).status).toBe(410);
    expect((await mallory.get('/admin')).status).toBe(303);
    expect(await users()).toEqual([{ email: 'leti@studio.test', role: 'admin' }]);
    const w = await db().first<{ client_user_id: string | null }>(
      'SELECT client_user_id FROM weddings WHERE id = ?',
      id,
    );
    expect(w?.client_user_id).toBeNull();
  });

  it('access can be switched off and restored by Leti', async () => {
    const admin = await adminAgent();
    const id = await createWedding(admin, 'local', 'Olivia Bennett', 'olivia@example.com');
    const bride = await inviteAndAccept(admin, id, 'olivia@example.com');
    await admin.post(`/admin/weddings/${id}/access`, { to: 'off' });
    expect((await bride.get('/my')).status).toBe(303);
    // A switched-off account cannot request a new link either.
    await new Agent().post('/login', { email: 'olivia@example.com' }, { csrf: false });
    expect(
      await db().first(
        `SELECT 1 AS x FROM email_outbox WHERE kind = 'login' AND to_email = 'olivia@example.com'`,
      ),
    ).toBeNull();
    await admin.post(`/admin/weddings/${id}/access`, { to: 'on' });
    await new Agent().post('/login', { email: 'olivia@example.com' }, { csrf: false });
    expect(
      await db().first(
        `SELECT 1 AS x FROM email_outbox WHERE kind = 'login' AND to_email = 'olivia@example.com'`,
      ),
    ).not.toBeNull();
  });
});

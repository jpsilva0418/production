import { describe, expect, it } from 'vitest';
import { simplePdf } from '../src/seed';
import {
  adminAgent,
  createWedding,
  db,
  freshState,
  inviteAndAccept,
  jpeg,
  SIGN_AS_LETI,
  sendAgreement,
  signIn,
} from './helpers';

freshState();

describe('archive, restore, delete', () => {
  it('archive hides her, Settings lists her, restore brings her back', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Hidden Bride', 'hidden@bride.test');
    expect((await admin.post(`/admin/weddings/${w}/archive`)).headers.get('location')).toContain(
      'm=archived',
    );
    expect(await (await admin.get('/admin/brides/local')).text()).not.toContain('Hidden Bride');
    expect(await (await admin.get('/admin/settings')).text()).toContain('Hidden Bride');
    await admin.post(`/admin/weddings/${w}/restore`);
    expect(await (await admin.get('/admin/brides/local')).text()).toContain('Hidden Bride');
  });

  it('delete removes everything, including her portal access', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Gone Bride', 'gone@bride.test');
    const bride = await inviteAndAccept(admin, w, 'gone@bride.test');
    await admin.post(`/admin/messages/${w}`, { body: 'hello' });
    await admin.post(`/admin/weddings/${w}/notes`, { body: 'note' });
    await admin.upload(`/admin/weddings/${w}/files?name=a.jpg`, jpeg(), 'image/jpeg');
    expect((await admin.post(`/admin/weddings/${w}/delete`)).headers.get('location')).toContain('m=deleted');
    for (const t of ['weddings', 'messages', 'wedding_notes', 'files', 'invitations'])
      expect(await db().first(`SELECT 1 AS x FROM ${t}`)).toBeNull();
    expect(await db().first(`SELECT 1 AS x FROM users WHERE email = 'gone@bride.test'`)).toBeNull();
    expect((await bride.get('/my')).headers.get('location')).toBe('/login');
  });

  it('deletes everything at any point — even a signed contract and payments', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Gone Bride', 'gone@bride.test');
    await admin.post(`/admin/weddings/${w}/agreements/template`, { brideName: 'Gone Bride' });
    const a = await db().first<{ id: string; sha256: string }>(
      'SELECT id, sha256 FROM agreements WHERE wedding_id = ?',
      w,
    );
    await admin.post(`/admin/agreements/${a?.id}/send`, {});
    const bride = await signIn('gone@bride.test');
    await bride.post(`/my/agreement/${a?.id}/sign`, {
      consent: 'yes',
      signer_name: 'Gone Bride',
      document_sha256: a?.sha256 ?? '',
    });
    await admin.post(`/admin/agreements/${a?.id}/countersign`, SIGN_AS_LETI);
    await admin.post(`/admin/weddings/${w}/receipts`, {
      amount: '100',
      received_on: '2026-11-01',
      method: 'Zelle',
    });
    await bride.post('/my/messages', { body: 'Hi!' });
    const tab = await (await admin.get(`/admin/weddings/${w}/wedding`)).text();
    expect(tab).toContain('Delete permanently');
    expect(tab).toContain('Archive profile');
    const res = await admin.post(`/admin/weddings/${w}/delete`);
    expect(res.headers.get('location')).toContain('m=deleted');
    for (const t of [
      'weddings',
      'agreements',
      'signatures',
      'provider_signatures',
      'receipts',
      'messages',
      'invitations',
    ])
      expect(
        await db().first(`SELECT 1 AS x FROM ${t} WHERE ${t === 'weddings' ? 'id' : 'wedding_id'} = ?`, w),
      ).toBeNull();
    expect(await db().first(`SELECT 1 AS x FROM users WHERE email = 'gone@bride.test'`)).toBeNull();
    expect(await db().first(`SELECT 1 AS x FROM email_outbox WHERE to_email = 'gone@bride.test'`)).toBeNull();
    expect(await db().first('SELECT 1 AS x FROM profile_purges')).toBeNull();
    expect((await bride.get('/my')).headers.get('location')).toBe('/login');
    // Every other path still refuses to delete signed records.
    const w2 = await createWedding(admin, 'local', 'Kept Bride', 'kept@bride.test');
    const id2 = await sendAgreement(admin, w2, simplePdf('Agreement', ['x']));
    await expect(db().run('DELETE FROM agreements WHERE id = ?', id2)).rejects.toThrow();
  });

  it('an archived bride can be deleted from Settings → Archived brides', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Old Bride', 'old@bride.test');
    await admin.post(`/admin/weddings/${w}/archive`);
    const settings = await (await admin.get('/admin/settings')).text();
    expect(settings).toContain(`/admin/weddings/${w}/delete`);
    await admin.post(`/admin/weddings/${w}/delete`);
    expect(await db().first('SELECT 1 AS x FROM weddings WHERE id = ?', w)).toBeNull();
  });

  it('only Leti can archive or delete', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Safe Bride', 'safe@bride.test');
    const bride = await inviteAndAccept(admin, w, 'safe@bride.test');
    expect((await bride.post(`/admin/weddings/${w}/delete`)).status).toBe(404);
    expect((await bride.post(`/admin/weddings/${w}/archive`)).status).toBe(404);
  });
});

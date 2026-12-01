import { describe, expect, it } from 'vitest';
import { adminAgent, createWedding, db, freshState, inviteAndAccept, jpeg } from './helpers';

freshState();

async function twoBrides() {
  const admin = await adminAgent();
  const olivia = await createWedding(admin, 'local', 'Olivia Bennett', 'olivia@bride.test');
  const maya = await createWedding(admin, 'local', 'Maya Chen', 'maya@bride.test');
  const o = await inviteAndAccept(admin, olivia, 'olivia@bride.test');
  const m = await inviteAndAccept(admin, maya, 'maya@bride.test');
  return { admin, olivia, maya, o, m };
}

const settle = () => new Promise((r) => setTimeout(r, 60));

describe('messages', () => {
  it('Leti and a bride talk; each sees only their own conversation', async () => {
    const { admin, olivia, maya, o, m } = await twoBrides();
    expect((await admin.post(`/admin/messages/${olivia}`, { body: 'Hi Olivia 💍' })).status).toBe(303);
    expect((await o.post('/my/messages', { body: 'Hi Leticia!' })).status).toBe(303);
    await admin.post(`/admin/messages/${maya}`, { body: 'Hello Maya — private to you' });

    const oPage = await (await o.get('/my/messages')).text();
    expect(oPage).toContain('Hi Olivia 💍');
    expect(oPage).toContain('Hi Leticia!');
    expect(oPage).not.toContain('private to you');
    const mPage = await (await m.get('/my/messages')).text();
    expect(mPage).toContain('private to you');
    expect(mPage).not.toContain('Hi Olivia');

    // A bride can never reach Leti's side or another bride's conversation.
    expect((await o.get(`/admin/messages/${maya}`)).status).toBe(404);
    expect((await o.get('/admin/messages')).status).toBe(404);

    // Leti's inbox shows both, newest first.
    const inbox = await (await admin.get('/admin/messages')).text();
    expect(inbox.indexOf('Maya Chen')).toBeLessThan(inbox.indexOf('Olivia Bennett'));
  });

  it('reactions and attachments stay inside the conversation', async () => {
    const { admin, olivia, maya, o, m } = await twoBrides();
    await admin.post(`/admin/messages/${maya}`, { body: 'For Maya only' });
    const mayaMsg = await db().first<{ id: string }>(`SELECT id FROM messages WHERE wedding_id = ?`, maya);
    // Olivia cannot react to (or even confirm) Maya's message.
    expect((await o.post(`/my/messages/react/${mayaMsg?.id}`, { reaction: 'heart' })).status).toBe(404);
    expect((await m.post(`/my/messages/react/${mayaMsg?.id}`, { reaction: 'heart' })).status).toBe(200);
    expect(await db().first('SELECT reaction FROM message_reactions')).toEqual({ reaction: 'heart' });
    // Same tapback again removes it, like on iPhone.
    await m.post(`/my/messages/react/${mayaMsg?.id}`, { reaction: 'heart' });
    expect(await db().first('SELECT 1 AS x FROM message_reactions')).toBeNull();

    // A photo sent to Olivia can be opened by Olivia and Leti, never by Maya.
    expect((await o.upload('/my/messages/attach?name=dress.jpg', jpeg(), 'image/jpeg')).status).toBe(200);
    const photo = await db().first<{ id: string }>(
      `SELECT id FROM messages WHERE wedding_id = ? AND storage_key IS NOT NULL`,
      olivia,
    );
    expect((await o.get(`/my/messages/file/${photo?.id}`)).status).toBe(200);
    expect((await admin.get(`/admin/messages/${olivia}/file/${photo?.id}`)).status).toBe(200);
    expect((await m.get(`/my/messages/file/${photo?.id}`)).status).toBe(404);
  });

  it('notifies the other side by bell and email, without flooding the inbox', async () => {
    const { admin, olivia, o } = await twoBrides();
    await admin.post(`/admin/messages/${olivia}`, { body: 'One' });
    await settle();
    await admin.post(`/admin/messages/${olivia}`, { body: 'Two' });
    await settle();
    const bell = await db().all<{ title: string }>(
      `SELECT n.title FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.email = 'olivia@bride.test'`,
    );
    expect(bell.length).toBe(2);
    const emails = await db().all<{ body_text: string }>(
      `SELECT body_text FROM email_outbox WHERE kind = 'notice' AND to_email = 'olivia@bride.test'`,
    );
    // Two messages in a row → one email, with a link into her portal.
    expect(emails.length).toBe(1);
    expect(emails[0]?.body_text).toContain('to=%2Fmy%2Fmessages');
    // Reading the conversation clears it and marks Leti's messages read.
    await o.get('/my/messages');
    expect(
      await db().first(`SELECT 1 AS x FROM messages WHERE sender_role = 'admin' AND read_at IS NULL`),
    ).toBeNull();
    expect(await (await admin.get(`/admin/messages/${olivia}`)).text()).toContain('Read ');
  });
});

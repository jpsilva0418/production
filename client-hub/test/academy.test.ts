import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { academySender, fill, runAcademyCron } from '../src/academy/crm';
import { readConfig } from '../src/env';
import {
  Agent,
  adminAgent,
  callWith,
  createWedding,
  db,
  freshState,
  insertUser,
  inviteAndAccept,
  ORIGIN,
  signIn,
} from './helpers';

freshState();

const settle = () => new Promise((r) => setTimeout(r, 80));
const cronCtx = () => ({ env, cfg: readConfig(env), db: db() });
const personIdFrom = (res: Response) =>
  /\/academy\/people\/([0-9a-f-]{36})/.exec(res.headers.get('location') ?? '')?.[1] ?? '';

async function academyMail(to: string) {
  return db().all<{ subject: string; body_text: string; dedupe_key: string }>(
    `SELECT subject, body_text, dedupe_key FROM email_outbox WHERE to_email = ? AND kind = 'academy' ORDER BY created_at, rowid`,
    to,
  );
}

/** Leti adds a person, grants access (welcome email), and the student accepts. */
async function makeStudent(admin: Agent, email: string, name: string) {
  const res = await admin.post('/academy/people/new', { email, name, stage: 'lead' });
  const pid = personIdFrom(res);
  expect(pid).not.toBe('');
  await admin.post(`/academy/people/${pid}/grant`);
  const mails = await academyMail(email);
  const welcome = mails.at(-1);
  const token = /\/learn\/join\/([A-Za-z0-9_-]{20,})/.exec(welcome?.body_text ?? '')?.[1] ?? '';
  expect(token).not.toBe('');
  const agent = new Agent();
  const accept = await agent.post(`/learn/join/${token}`, {}, { csrf: false });
  expect(accept.headers.get('location')).toBe('/learn');
  const uid = (await db().first<{ id: string }>('SELECT id FROM users WHERE email = ?', email))?.id ?? '';
  return { agent, pid, uid };
}

async function newItem(admin: Agent, kind: string, title: string, publish = true) {
  const res = await admin.post('/academy/content/new', { kind, title });
  const id = /\/academy\/content\/([0-9a-f-]{36})/.exec(res.headers.get('location') ?? '')?.[1] ?? '';
  if (publish)
    await admin.post(`/academy/content/${id}`, {
      title,
      subtitle: 'Sub',
      description: 'Desc',
      published: '1',
    });
  return id;
}

async function signed(secret: string, body: string) {
  const id = `msg_${crypto.randomUUID()}`;
  const ts = String(Math.floor(Date.now() / 1000));
  const keyBytes = Uint8Array.from(atob(secret.slice(6)), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  const mac = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${body}`)),
  );
  const sig = btoa(String.fromCharCode(...mac));
  return {
    'svix-id': id,
    'svix-timestamp': ts,
    'svix-signature': `v1,${sig}`,
    'content-type': 'application/json',
  };
}
const SECRET = `whsec_${btoa('academy-test-signing-secret-32b!')}`;
const webhook = async (evt: unknown, secret = SECRET, headerSecret = SECRET) => {
  const body = JSON.stringify(evt);
  return callWith({ RESEND_WEBHOOK_SECRET: secret } as Partial<Cloudflare.Env>, '/webhooks/resend', {
    method: 'POST',
    headers: await signed(headerSecret, body),
    body,
  });
};

describe('academy access', () => {
  it('keeps brides, students and Leti in their own spaces', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Olivia Bennett', 'olivia@bride.test');
    const bride = await inviteAndAccept(admin, w, 'olivia@bride.test');
    const { agent: student } = await makeStudent(admin, 'sofia@student.test', 'Sofia Student');

    expect((await student.get('/learn')).status).toBe(200);
    for (const p of ['/my', '/my/messages', '/admin', '/academy', '/academy/people'])
      expect((await student.get(p)).status, p).toBe(404);
    for (const p of ['/learn', '/learn/todo', '/learn/ask', '/academy'])
      expect((await bride.get(p)).status, p).toBe(404);
    expect((await admin.get('/learn')).status).toBe(404);
    expect((await admin.get('/academy')).status).toBe(200);
    expect((await bride.get('/my')).status).toBe(200);

    // Signing in lands each person on their own home.
    const again = await signIn('sofia@student.test');
    expect((await again.get('/')).headers.get('location')).toBe('/learn');

    // Removing access stops the student immediately.
    const pid = (
      await db().first<{ id: string }>(`SELECT id FROM academy_people WHERE email = 'sofia@student.test'`)
    )?.id;
    await admin.post(`/academy/people/${pid}/revoke`);
    expect((await student.get('/learn')).status).not.toBe(200);
  });

  it('students see only published content; drafts stay hidden', async () => {
    const admin = await adminAgent();
    const { agent: s } = await makeStudent(admin, 's@student.test', 'Sam Student');
    const live = await newItem(admin, 'course', 'Live course');
    const draft = await newItem(admin, 'course', 'Secret draft', false);
    const home = await (await s.get('/learn')).text();
    expect(home).toContain('Live course');
    expect(home).not.toContain('Secret draft');
    expect((await s.get(`/learn/m/${live}`)).status).toBe(200);
    expect((await s.get(`/learn/m/${draft}`)).status).toBe(404);
    expect((await s.get(`/learn/media/${draft}/cover`)).status).toBe(404);
  });

  it('private questions are private to each student', async () => {
    const admin = await adminAgent();
    const a = await makeStudent(admin, 'a@student.test', 'Ana A');
    const b = await makeStudent(admin, 'b@student.test', 'Bea B');
    expect((await a.agent.post('/learn/ask', { body: 'Is my pricing too low?' })).status).toBe(303);
    await settle();
    expect(await (await b.agent.get('/learn/ask')).text()).not.toContain('pricing too low');
    expect(await (await admin.get(`/academy/ask/${a.uid}`)).text()).toContain('pricing too low');
    await admin.post(`/academy/ask/${a.uid}`, { body: 'Not at all — raise it next season.' });
    expect(await (await a.agent.get('/learn/ask')).text()).toContain('raise it next season');
    expect(await (await b.agent.get('/learn/ask')).text()).not.toContain('raise it next season');
    // A student cannot open Leti's side of anyone's thread.
    expect((await b.agent.get(`/academy/ask/${a.uid}`)).status).toBe(404);
  });
});

describe('learning flows', () => {
  it('to-do ticks, finishing a module, discussion and check-ins with replies', async () => {
    const admin = await adminAgent();
    const { agent: s, pid } = await makeStudent(admin, 'kim@student.test', 'Kim Student');
    const course = await newItem(admin, 'course', 'Bridal basics');
    await admin.post('/academy/setup/section', { period: 'Month one', title: 'Foundations' });
    const sec = await db().first<{ id: string }>('SELECT id FROM academy_todo_sections');
    await admin.post('/academy/setup/todo', {
      section_id: sec?.id ?? '',
      title: 'Watch Bridal basics',
      item_id: course,
      due_days: '3',
    });
    const todo = await db().first<{ id: string }>('SELECT id FROM academy_todo_items');
    const tick = await s.fetch(`/learn/todo/${todo?.id}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: ORIGIN,
        accept: 'application/json',
      },
      body: new URLSearchParams({ _csrf: await s.csrf(), done: '1' }),
    });
    expect(tick.status).toBe(200);
    expect(await (await s.get('/learn/todo')).text()).toContain('1 of 1 done');

    await s.post(`/learn/m/${course}/finish`);
    expect(await (await s.get('/learn')).text()).toContain('✓ Finished');

    await s.post(`/learn/m/${course}/discuss`, { body: 'How long should prep take?' });
    await admin.post(`/academy/content/${course}/reply`, { body: 'About twenty minutes.' });
    const mod = await (await s.get(`/learn/m/${course}`)).text();
    expect(mod).toContain('How long should prep take?');
    expect(mod).toContain('About twenty minutes.');

    await admin.post('/academy/setup/question', { prompt: 'What was your biggest win?' });
    const q = await db().first<{ id: string }>('SELECT id FROM academy_checkin_questions');
    expect(
      (await s.post('/learn/checkins', { [`q_${q?.id}`]: 'Booked my first destination bride!' })).status,
    ).toBe(303);
    const ci = await db().first<{ id: string }>('SELECT id FROM academy_checkins');
    expect(await (await admin.get('/academy/inbox')).text()).toContain('Kim Student');
    await admin.post(`/academy/checkins/${ci?.id}/reply`, { reply: 'So proud of you.' });
    expect(await (await s.get(`/learn/checkins/${ci?.id}`)).text()).toContain('So proud of you.');
    await settle();

    // Her profile shows the whole story.
    const profile = await (await admin.get(`/academy/people/${pid}`)).text();
    expect(profile).toContain('Access granted');
    expect(profile).toContain('Finished Bridal basics');
    expect(profile).toContain('Sent a check-in');
  });

  it('a video uploads in parts to R2 and plays for the student', async () => {
    const admin = await adminAgent();
    const { agent: s } = await makeStudent(admin, 'v@student.test', 'Val Student');
    const id = await newItem(admin, 'course', 'Video course');
    const start = await admin.fetch(`/academy/content/${id}/video/start?type=video/mp4`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'x-csrf-token': await admin.csrf() },
    });
    const st = (await start.json()) as { mode: string; key: string; uploadId: string };
    expect(st.mode).toBe('multipart');
    const bytes = new Uint8Array(4096).fill(7);
    const qs = `key=${encodeURIComponent(st.key)}&upload=${encodeURIComponent(st.uploadId)}`;
    const part = await admin.upload(
      `/academy/content/${id}/video/part?${qs}&n=1`,
      bytes.buffer as ArrayBuffer,
      'application/octet-stream',
    );
    const p = (await part.json()) as { partNumber: number; etag: string };
    const done = await admin.fetch(`/academy/content/${id}/video/complete?${qs}&type=video/mp4`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'x-csrf-token': await admin.csrf(), 'content-type': 'application/json' },
      body: JSON.stringify([p]),
    });
    expect(done.status).toBe(200);
    const page = await (await s.get(`/learn/m/${id}`)).text();
    expect(page).toContain(`/learn/media/${id}/video`);
    const video = await s.get(`/learn/media/${id}/video`);
    expect(video.status).toBe(200);
    expect((await video.arrayBuffer()).byteLength).toBe(4096);
    // A key outside this item is refused.
    const bad = await admin.upload(
      `/academy/content/${id}/video/part?key=academy/videos/other/x.mp4&upload=x&n=1`,
      bytes.buffer as ArrayBuffer,
      'application/octet-stream',
    );
    expect(bad.status).toBe(400);
  });
});

describe('academy CRM and email', () => {
  it('sends from contact@ and fills templates', async () => {
    const sender = await academySender(db());
    expect(sender.from).toContain('contact@letisilvabeauty.com');
    expect(sender.replyTo).toBe('contact@letisilvabeauty.com');
    expect(fill('Hi {first_name}, see {course}', { first_name: 'Ana', course: 'Glam' })).toBe(
      'Hi Ana, see Glam',
    );
  });

  it('a lead gets the nurture sequence once, and it stops when she replies or unsubscribes', async () => {
    await insertUser('admin', 'leti@studio.test', 'Leti Silva');
    const join = await new Agent().post(
      '/join',
      { name: 'Lena Lead', email: 'lena@lead.test', interest: 'Masterclass', intent: 'inquiry' },
      { csrf: false },
    );
    expect(join.status).toBe(200);
    await settle();
    const p = await db().first<{ id: string; stage: string; unsub_token: string }>(
      `SELECT id, stage, unsub_token FROM academy_people WHERE email = 'lena@lead.test'`,
    );
    expect(p?.stage).toBe('lead');
    expect((await academyMail('lena@lead.test')).map((m) => m.subject).length).toBe(1);

    await db().run(
      'UPDATE academy_people SET next_followup_at = ? WHERE id = ?',
      '2000-01-01T00:00:00.000Z',
      p?.id,
    );
    expect(await runAcademyCron(cronCtx(), ORIGIN)).toBe(1);
    expect(await runAcademyCron(cronCtx(), ORIGIN)).toBe(0);
    const mails = await academyMail('lena@lead.test');
    expect(mails.length).toBe(2);
    expect(mails[1]?.body_text).toContain(`/u/${p?.unsub_token}`);

    // She replies (Resend inbound): the sequence stops.
    expect(
      (
        await webhook({
          type: 'email.received',
          data: { from: 'Lena Lead <lena@lead.test>', subject: 'Re: hi' },
        })
      ).status,
    ).toBe(200);
    await db().run(
      'UPDATE academy_people SET next_followup_at = ? WHERE id = ?',
      '2000-01-01T00:00:00.000Z',
      p?.id,
    );
    expect(await runAcademyCron(cronCtx(), ORIGIN)).toBe(0);
    const after = await db().first<{ last_reply_at: string | null }>(
      'SELECT last_reply_at FROM academy_people WHERE id = ?',
      p?.id,
    );
    expect(after?.last_reply_at).toBeTruthy();

    // Unsubscribe: opted out, and nothing automated again.
    await new Agent().post(`/u/${p?.unsub_token}`, {}, { csrf: false });
    const out = await db().first<{ stage: string }>('SELECT stage FROM academy_people WHERE id = ?', p?.id);
    expect(out?.stage).toBe('optout');
  });

  it('verifies webhook signatures and records delivery status', async () => {
    const admin = await adminAgent();
    const res = await admin.post('/academy/people/new', {
      email: 'd@lead.test',
      name: 'Dee Lead',
      stage: 'lead',
    });
    const pid = personIdFrom(res);
    await admin.post(`/academy/people/${pid}/email`, {
      template: 'oneoff',
      subject: 'Hello Dee',
      body: 'Just checking in.',
    });
    await db().run(`UPDATE academy_emails SET provider_id = 'prov-1' WHERE person_id = ?`, pid);

    expect(
      (
        await webhook(
          { type: 'email.delivered', data: { email_id: 'prov-1' } },
          SECRET,
          `whsec_${btoa('wrong-secret-wrong-secret-wrong!!')}`,
        )
      ).status,
    ).toBe(401);
    expect((await webhook({ type: 'email.delivered', data: { email_id: 'prov-1' } }, '')).status).toBe(503);
    expect((await webhook({ type: 'email.delivered', data: { email_id: 'prov-1' } })).status).toBe(200);
    expect(
      (
        await db().first<{ status: string }>(
          'SELECT status FROM academy_emails WHERE provider_id = ?',
          'prov-1',
        )
      )?.status,
    ).toBe('delivered');
    // Status never moves backwards.
    await webhook({ type: 'email.opened', data: { email_id: 'prov-1' } });
    await webhook({ type: 'email.delivered', data: { email_id: 'prov-1' } });
    expect(
      (
        await db().first<{ status: string }>(
          'SELECT status FROM academy_emails WHERE provider_id = ?',
          'prov-1',
        )
      )?.status,
    ).toBe('opened');
    const profile = await (await admin.get(`/academy/people/${pid}`)).text();
    expect(profile).toContain('Hello Dee');
    expect(profile).toContain('reached out 1×');
  });

  it('reminds a student of a to-do the day before it is due, once', async () => {
    const admin = await adminAgent();
    const { uid } = await makeStudent(admin, 't@student.test', 'Tia Student');
    await admin.post('/academy/setup/section', { title: 'Start' });
    const sec = await db().first<{ id: string }>('SELECT id FROM academy_todo_sections');
    await admin.post('/academy/setup/todo', {
      section_id: sec?.id ?? '',
      title: 'Update your bio',
      due_days: '3',
    });
    // She started two days ago: the task is due tomorrow.
    await db().run(
      'UPDATE students SET created_at = ? WHERE user_id = ?',
      new Date(Date.now() - 2 * 86400_000).toISOString(),
      uid,
    );
    expect(await runAcademyCron(cronCtx(), ORIGIN)).toBe(1);
    expect(await runAcademyCron(cronCtx(), ORIGIN)).toBe(0);
    const last = (await academyMail('t@student.test')).at(-1);
    expect(last?.body_text).toContain('Update your bio');
  });

  it('schedules a meeting: invite email, bell notice and timeline', async () => {
    const admin = await adminAgent();
    const { agent: s, pid, uid } = await makeStudent(admin, 'm@student.test', 'Mia Student');
    const r = await admin.post(`/academy/people/${pid}/meeting`, {
      starts_at: '2027-01-15T10:30',
      link: 'https://zoom.us/j/1',
      note: 'Strategy call',
    });
    expect(r.status).toBe(303);
    expect((await academyMail('m@student.test')).at(-1)?.body_text).toContain('https://zoom.us/j/1');
    const n = await db().first<{ title: string }>('SELECT title FROM notifications WHERE user_id = ?', uid);
    expect(n?.title).toContain('Meeting with Leticia');
    expect((await s.get('/notifications')).status).toBe(200);
    expect(await (await admin.get(`/academy/people/${pid}`)).text()).toContain('Meeting scheduled');
  });
});

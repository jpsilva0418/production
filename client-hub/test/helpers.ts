import { createExecutionContext, env, SELF, waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach } from 'vitest';
import { sha256Hex } from '../src/crypto';
import { d1, newId, now } from '../src/db';
import { readConfig } from '../src/env';
import { fileStore } from '../src/files';
import worker from '../src/index';
import { wipeAll } from '../src/seed';

export const ORIGIN = 'https://portal.test';
export const db = () => d1(env.DB as D1Database);
export const store = () => fileStore(env, readConfig(env));

/** Every test starts from an empty, freshly migrated database and empty storage. */
export function freshState() {
  beforeEach(async () => {
    await wipeAll(env, store());
  });
}

/** A browser-like client: keeps its cookie, sends the Origin header and the CSRF token. */
export class Agent {
  cookie = '';

  async fetch(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.cookie) headers.set('cookie', this.cookie);
    const res = await SELF.fetch(ORIGIN + path, { ...init, headers, redirect: 'manual' });
    const set = res.headers.get('set-cookie');
    if (set?.includes('atelier=')) {
      const pair = set.split(';')[0] ?? '';
      this.cookie = pair.endsWith('=') ? '' : pair;
    }
    return res;
  }

  get(path: string) {
    return this.fetch(path);
  }

  async csrf(): Promise<string> {
    const token = this.cookie.split('=')[1] ?? '';
    const row = await db().first<{ csrf: string }>(
      'SELECT csrf FROM sessions WHERE id = ?',
      await sha256Hex(token),
    );
    return row?.csrf ?? '';
  }

  async post(
    path: string,
    fields: Record<string, string> = {},
    opts: { csrf?: string | false; origin?: string } = {},
  ) {
    const body = new URLSearchParams(fields);
    if (opts.csrf !== false) body.set('_csrf', opts.csrf ?? (await this.csrf()));
    return this.fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: opts.origin ?? ORIGIN },
      body,
    });
  }

  async upload(path: string, bytes: ArrayBuffer, type: string) {
    return this.fetch(path, {
      method: 'POST',
      headers: {
        'content-type': type,
        'content-length': String(bytes.byteLength),
        'x-csrf-token': await this.csrf(),
        origin: ORIGIN,
      },
      body: bytes,
    });
  }

  async multipart(path: string, form: FormData) {
    form.set('_csrf', await this.csrf());
    return this.fetch(path, { method: 'POST', headers: { origin: ORIGIN }, body: form });
  }
}

export const idFrom = (res: Response) =>
  /\/admin\/weddings\/([0-9a-f-]{36})/.exec(res.headers.get('location') ?? '')?.[1] ?? '';

/** The most recent captured email of a kind, and the private token inside its link. */
export async function lastMail(to: string, kind: string) {
  const row = await db().first<{ body_text: string; status: string; subject: string }>(
    'SELECT body_text, status, subject FROM email_outbox WHERE to_email = ? AND kind = ? ORDER BY created_at DESC, rowid DESC LIMIT 1',
    to,
    kind,
  );
  const token = /\/(?:invite|sign-in)\/([A-Za-z0-9_-]{30,})/.exec(row?.body_text ?? '')?.[1] ?? '';
  return { ...row, token };
}

export async function insertUser(role: 'admin' | 'client', email: string, name: string) {
  const id = newId();
  await db().run(
    `INSERT INTO users (id, email, name, role, status, created_at) VALUES (?, ?, ?, ?, 'active', ?)`,
    id,
    email,
    name,
    role,
    now(),
  );
  return id;
}

/** Signs in through the real flow: request a link, read the captured email, spend the link. */
export async function signIn(email: string): Promise<Agent> {
  const agent = new Agent();
  await agent.post('/login', { email }, { csrf: false });
  const { token } = await lastMail(email, 'login');
  await agent.post(`/sign-in/${token}`, {}, { csrf: false });
  return agent;
}

export async function adminAgent(email = 'leti@studio.test') {
  await insertUser('admin', email, 'Leti Silva');
  return signIn(email);
}

export async function createWedding(
  admin: Agent,
  category: 'local' | 'destination',
  name: string,
  email: string,
  extra: Record<string, string> = {},
) {
  const res = await admin.post(`/admin/brides/${category}/new`, {
    category,
    bride_name: name,
    bride_email: email,
    party_size: '1',
    ...extra,
  });
  return idFrom(res);
}

/** Invites the bride of a wedding and accepts as her. Returns her signed-in agent. */
export async function inviteAndAccept(admin: Agent, weddingId: string, email: string): Promise<Agent> {
  await admin.post(`/admin/weddings/${weddingId}/invite`);
  const { token } = await lastMail(email, 'invite');
  const bride = new Agent();
  await bride.post(`/invite/${token}`, {}, { csrf: false });
  return bride;
}

export const jpeg = (size = 2048): ArrayBuffer => {
  const a = new Uint8Array(size);
  crypto.getRandomValues(a.subarray(0, Math.min(size, 1024)));
  a.set([0xff, 0xd8, 0xff, 0xe0]);
  return a.buffer as ArrayBuffer;
};

/** Leti's signature, given when she sends a contract. */
export const SIGN_AS_LETI = { consent: 'yes', signer_name: 'Leti Silva' };

export async function sendAgreement(admin: Agent, weddingId: string, pdf: ArrayBuffer) {
  const form = new FormData();
  form.set('title', 'Bridal Service Agreement');
  form.set('document', new File([pdf], 'agreement.pdf', { type: 'application/pdf' }));
  await admin.multipart(`/admin/weddings/${weddingId}/agreements`, form);
  const a = await db().first<{ id: string }>(
    'SELECT id FROM agreements WHERE wedding_id = ? ORDER BY version DESC LIMIT 1',
    weddingId,
  );
  await admin.post(`/admin/agreements/${a?.id}/send`, SIGN_AS_LETI);
  return a?.id ?? '';
}

/** Calls the Worker directly with some settings overridden (e.g. signing switched off). */
export async function callWith(
  overrides: Partial<Cloudflare.Env>,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const ctx = createExecutionContext();
  const request = new Request(ORIGIN + path, init) as unknown as Parameters<typeof worker.fetch>[0];
  const res = await worker.fetch(request, { ...env, ...overrides }, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

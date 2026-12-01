// MUST-PASS negative security tests from the implementation packet:
//   1. Bride A cannot view, list, download, sign or modify Bride B's records or files.
//   3. Clients cannot edit wedding details, pricing, files, categories or contract versions.
import { beforeEach, describe, expect, it } from 'vitest';
import { simplePdf } from '../src/seed';
import {
  type Agent,
  adminAgent,
  createWedding,
  db,
  freshState,
  inviteAndAccept,
  jpeg,
  sendAgreement,
} from './helpers';

freshState();

interface World {
  admin: Agent;
  a: { agent: Agent; wedding: string; file: string; hidden: string; agreement: string; charge: string };
  b: { agent: Agent; wedding: string; file: string; agreement: string; charge: string };
}
let w: World;

async function side(admin: Agent, category: 'local' | 'destination', name: string, email: string) {
  const wedding = await createWedding(admin, category, name, email, { quote: '1350' });
  const agent = await inviteAndAccept(admin, wedding, email);
  await admin.upload(
    `/admin/weddings/${wedding}/files?name=${name.split(' ')[0]}-look.jpg&visible=1`,
    jpeg(),
    'image/jpeg',
  );
  await admin.upload(`/admin/weddings/${wedding}/files?name=private.jpg`, jpeg(), 'image/jpeg');
  const files = await db().all<{ id: string; client_visible: number }>(
    'SELECT id, client_visible FROM files WHERE wedding_id = ?',
    wedding,
  );
  const agreement = await sendAgreement(admin, wedding, simplePdf(`Agreement for ${name}`, ['terms']));
  await admin.post(`/admin/weddings/${wedding}/charges`, {
    kind: 'retainer',
    label: `Retainer ${name}`,
    amount: '337.50',
  });
  const charge = await db().first<{ id: string }>('SELECT id FROM charges WHERE wedding_id = ?', wedding);
  return {
    agent,
    wedding,
    file: files.find((f) => f.client_visible === 1)?.id ?? '',
    hidden: files.find((f) => f.client_visible === 0)?.id ?? '',
    agreement,
    charge: charge?.id ?? '',
  };
}

beforeEach(async () => {
  const admin = await adminAgent();
  w = {
    admin,
    a: await side(admin, 'local', 'Alice Archer', 'alice@example.com'),
    b: await side(admin, 'destination', 'Beatrix Bloom', 'beatrix@example.com'),
  };
});

/** A snapshot of everything that must not change when a client pokes at the system. */
const snapshot = async () =>
  JSON.stringify(
    await Promise.all(
      ['weddings', 'files', 'agreements', 'signatures', 'charges', 'receipts', 'invitations', 'settings'].map(
        (t) => db().all(`SELECT * FROM ${t} ORDER BY 1`),
      ),
    ),
  );

describe('Bride A and Bride B', () => {
  it('each see their own wedding — and nothing of the other', async () => {
    for (const path of ['/my', '/my/inspiration', '/my/agreement', '/my/payments', '/my/profile']) {
      const res = await w.a.agent.get(path);
      expect(res.status, path).toBe(200);
      const body = await res.text();
      expect(body, path).not.toContain('Beatrix');
      expect(body, path).not.toContain('beatrix@example.com');
      expect(body, path).not.toContain(w.b.wedding);
      expect(body, path).not.toContain(w.b.file);
      expect(body, path).not.toContain(w.b.agreement);
    }
    expect(await (await w.a.agent.get('/my')).text()).toContain('Alice');
  });

  it("cannot download each other's files by changing the id", async () => {
    expect((await w.a.agent.get(`/my/files/${w.a.file}`)).status).toBe(200);
    expect((await w.a.agent.get(`/my/files/${w.b.file}`)).status).toBe(404);
    expect((await w.b.agent.get(`/my/files/${w.a.file}`)).status).toBe(404);
    // Nor through the admin file route, a path-style id, or a traversal attempt.
    expect((await w.a.agent.get(`/admin/files/${w.b.file}`)).status).toBe(404);
    expect((await w.a.agent.get(`/my/files/..%2F..%2Fweddings%2F${w.b.wedding}`)).status).toBe(404);
    expect((await w.a.agent.get(`/my/files/${w.b.wedding}`)).status).toBe(404);
  });

  it('cannot see files Leti has not shared, or has removed', async () => {
    expect((await w.a.agent.get(`/my/files/${w.a.hidden}`)).status).toBe(404);
    expect(await (await w.a.agent.get('/my/inspiration')).text()).not.toContain(w.a.hidden);
    await w.admin.post(`/admin/files/${w.a.file}/delete`);
    expect((await w.a.agent.get(`/my/files/${w.a.file}`)).status).toBe(404);
  });

  it("cannot read, or sign, each other's agreement", async () => {
    expect((await w.a.agent.get(`/my/agreement/${w.a.agreement}/document`)).status).toBe(200);
    for (const path of ['document', 'record', 'sign']) {
      expect((await w.a.agent.get(`/my/agreement/${w.b.agreement}/${path}`)).status, path).toBe(404);
    }
    const b = await db().first<{ sha256: string }>(
      'SELECT sha256 FROM agreements WHERE id = ?',
      w.b.agreement,
    );
    const res = await w.a.agent.post(`/my/agreement/${w.b.agreement}/sign`, {
      consent: 'yes',
      signer_name: 'Beatrix Bloom',
      document_sha256: b?.sha256 ?? '',
    });
    expect(res.status).toBe(404);
    expect(await db().first('SELECT 1 AS x FROM signatures')).toBeNull();
    expect(await db().first('SELECT status FROM agreements WHERE id = ?', w.b.agreement)).toEqual({
      status: 'sent',
    });
    expect((await w.a.agent.get(`/admin/agreements/${w.b.agreement}/document`)).status).toBe(404);
  });

  it('cannot see a draft agreement, even their own', async () => {
    const form = new FormData();
    form.set('title', 'Draft');
    form.set(
      'document',
      new File([simplePdf('Draft v2', ['not sent'])], 'd.pdf', { type: 'application/pdf' }),
    );
    await w.admin.multipart(`/admin/weddings/${w.a.wedding}/agreements`, form);
    const draft = await db().first<{ id: string }>(
      `SELECT id FROM agreements WHERE wedding_id = ? AND status = 'draft'`,
      w.a.wedding,
    );
    expect(draft?.id).toBeTruthy();
    expect((await w.a.agent.get(`/my/agreement/${draft?.id}/document`)).status).toBe(404);
    expect(await (await w.a.agent.get('/my/agreement')).text()).not.toContain(draft?.id);
  });

  it("cannot start a payment against the other bride's schedule", async () => {
    expect((await w.a.agent.post(`/my/payments/${w.b.charge}/pay`)).status).toBe(404);
  });
});

describe('a client has no admin surface at all', () => {
  it('every admin page is "not found", including lists, search and exports', async () => {
    const paths = [
      '/admin',
      '/admin/more',
      '/admin/brides/local',
      '/admin/brides/destination',
      '/admin/brides/local?q=Beatrix',
      '/admin/brides/destination?partial=1',
      '/admin/payments',
      '/admin/analytics',
      '/admin/settings',
      '/admin/export',
      `/admin/weddings/${w.b.wedding}/wedding`,
      `/admin/weddings/${w.b.wedding}/inspiration`,
      `/admin/weddings/${w.b.wedding}/agreement`,
      `/admin/weddings/${w.b.wedding}/payments`,
      `/admin/weddings/${w.b.wedding}/export`,
      `/admin/weddings/${w.a.wedding}/wedding`,
      `/admin/weddings/${w.a.wedding}/edit`,
      `/admin/agreements/${w.b.agreement}/record`,
    ];
    for (const path of paths) {
      const res = await w.a.agent.get(path);
      expect(res.status, path).toBe(404);
      expect(await res.text(), path).not.toContain('Beatrix');
    }
  });

  it('cannot edit wedding details, pricing, category, files, agreements or payments', async () => {
    const before = await snapshot();
    const { agent, wedding, file, agreement, charge } = w.a;
    const attempts: [string, Record<string, string>][] = [
      [
        `/admin/weddings/${wedding}/edit`,
        {
          category: 'destination',
          bride_name: 'Changed',
          bride_email: 'alice@example.com',
          quote: '1',
          party_size: '1',
        },
      ],
      [
        `/admin/weddings/${w.b.wedding}/edit`,
        {
          category: 'local',
          bride_name: 'Changed',
          bride_email: 'beatrix@example.com',
          quote: '1',
          party_size: '1',
        },
      ],
      [
        '/admin/brides/local/new',
        { category: 'local', bride_name: 'Injected', bride_email: 'new@example.com', party_size: '1' },
      ],
      [`/admin/weddings/${wedding}/links`, { title: 'x', url: 'https://example.com' }],
      [`/admin/files/${file}/visibility`, {}],
      [`/admin/files/${w.a.hidden}/visibility`, {}],
      [`/admin/files/${file}/delete`, {}],
      [`/admin/agreements/${agreement}/void`, {}],
      [`/admin/agreements/${agreement}/send`, {}],
      [`/admin/weddings/${wedding}/charges`, { kind: 'adjustment', label: 'discount', amount: '-1000' }],
      [`/admin/charges/${charge}/void`, {}],
      [`/admin/weddings/${wedding}/receipts`, { amount: '1350', received_on: '2026-11-01' }],
      [`/admin/weddings/${wedding}/invite`, {}],
      [`/admin/weddings/${w.b.wedding}/access`, { to: 'off' }],
      ['/admin/settings', { contact_email: 'x@attacker.test', invite_expiry_days: '30', display_name: 'x' }],
      ['/preview/reset', {}],
    ];
    for (const [path, fields] of attempts) expect((await agent.post(path, fields)).status, path).toBe(404);
    expect(
      (await agent.upload(`/admin/weddings/${wedding}/files?name=x.jpg&visible=1`, jpeg(), 'image/jpeg'))
        .status,
    ).toBe(404);
    const form = new FormData();
    form.set(
      'document',
      new File([simplePdf('Mine', ['better terms'])], 'm.pdf', { type: 'application/pdf' }),
    );
    expect((await agent.multipart(`/admin/weddings/${wedding}/agreements`, form)).status).toBe(404);
    expect(await snapshot()).toBe(before);
  });

  it('the bride portal itself accepts no edits', async () => {
    const before = await snapshot();
    // Her pages are read-only: they simply have no "save" route.
    for (const path of [
      '/my',
      '/my/inspiration',
      '/my/agreement',
      '/my/payments',
      '/my/profile',
      `/my/files/${w.a.file}`,
    ]) {
      expect(
        (await w.a.agent.post(path, { bride_name: 'Changed', quote: '1', client_visible: '1' })).status,
        path,
      ).toBe(405);
    }
    // (/my/files is her own inspiration upload — photos only, tested in deposit.test.ts.)
    for (const path of ['/my/upload', '/my/notes', '/my/wedding/edit']) {
      expect((await w.a.agent.post(path, { note: 'hi' })).status, path).toBe(404);
    }
    expect(await snapshot()).toBe(before);
    // The only upload she has is her own inspiration photos (owner decision); nothing
    // about the wedding itself can be edited.
    const html = await (await w.a.agent.get('/my/inspiration')).text();
    expect(html.match(/data-upload="[^"]*"/g)).toEqual(['data-upload="/my/files"']);
    expect(html).not.toMatch(/<textarea/);
    expect(await (await w.a.agent.get('/my')).text()).not.toMatch(/type="file"|data-upload|<textarea/);
  });
});

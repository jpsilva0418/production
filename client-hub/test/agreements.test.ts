import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { runCron } from '../src/cron';
import { sha256Hex } from '../src/crypto';
import { simplePdf } from '../src/seed';
import {
  Agent,
  adminAgent,
  callWith,
  createWedding,
  db,
  freshState,
  inviteAndAccept,
  jpeg,
  lastMail,
  ORIGIN,
  SIGN_AS_LETI,
  sendAgreement,
  signIn,
} from './helpers';

freshState();

async function world() {
  const admin = await adminAgent();
  const wedding = await createWedding(admin, 'local', 'Olivia Bennett', 'olivia@example.com');
  const bride = await inviteAndAccept(admin, wedding, 'olivia@example.com');
  return { admin, wedding, bride };
}

const pdf = (v: string) => simplePdf('Bridal Service Agreement', [`terms ${v}`]);
const agreements = (wedding: string) =>
  db().all<{ id: string; version: number; status: string; sha256: string }>(
    'SELECT id, version, status, sha256 FROM agreements WHERE wedding_id = ? ORDER BY version',
    wedding,
  );

async function uploadDraft(admin: Agent, wedding: string, bytes: ArrayBuffer) {
  const form = new FormData();
  form.set('title', 'Bridal Service Agreement');
  form.set('document', new File([bytes], 'agreement.pdf', { type: 'application/pdf' }));
  return admin.multipart(`/admin/weddings/${wedding}/agreements`, form);
}

const sign = (bride: Agent, id: string, fields: Record<string, string>) =>
  bride.post(`/my/agreement/${id}/sign`, fields);

describe('agreement versions', () => {
  it('store the SHA-256 of the exact bytes, and only real PDFs are accepted', async () => {
    const { admin, wedding } = await world();
    const bytes = pdf('v1');
    await uploadDraft(admin, wedding, bytes);
    const [a] = await agreements(wedding);
    expect(a).toMatchObject({ version: 1, status: 'draft', sha256: await sha256Hex(bytes) });
    const served = await admin.get(`/admin/agreements/${a?.id}/document`);
    expect(await sha256Hex(await served.arrayBuffer())).toBe(a?.sha256);

    await uploadDraft(admin, wedding, jpeg());
    expect((await agreements(wedding)).length).toBe(1);
  });

  it('are invisible to the bride until sent, then locked', async () => {
    const { admin, wedding, bride } = await world();
    await uploadDraft(admin, wedding, pdf('v1'));
    const [draft] = await agreements(wedding);
    expect(await (await bride.get('/my/agreement')).text()).toContain('Nothing to review yet');
    await admin.post(`/admin/agreements/${draft?.id}/send`, SIGN_AS_LETI);
    expect(await (await bride.get('/my/agreement')).text()).toContain('For review');
    expect((await bride.get(`/my/agreement/${draft?.id}/document`)).status).toBe(200);
    // A sent version cannot be sent again or deleted.
    await admin.post(`/admin/agreements/${draft?.id}/delete`);
    expect((await agreements(wedding))[0]?.status).toBe('sent');
  });

  it('changed terms always mean a new version; the newest sent version replaces the old one', async () => {
    const { admin, wedding, bride } = await world();
    const v1 = await sendAgreement(admin, wedding, pdf('v1'));
    const v2 = await sendAgreement(admin, wedding, pdf('v2 — different terms'));
    const list = await agreements(wedding);
    expect(list.map((a) => [a.version, a.status])).toEqual([
      [1, 'superseded'],
      [2, 'sent'],
    ]);
    expect(list[0]?.sha256).not.toBe(list[1]?.sha256);
    expect((await bride.get(`/my/agreement/${v1}/document`)).status).toBe(404);
    expect((await bride.get(`/my/agreement/${v2}/document`)).status).toBe(200);
    // The superseded version can no longer be signed.
    expect(
      (
        await sign(bride, v1, {
          consent: 'yes',
          signer_name: 'Olivia Bennett',
          document_sha256: list[0]?.sha256 ?? '',
        })
      ).status,
    ).toBe(404);
  });

  it('the database itself refuses to alter terms, history or signatures', async () => {
    const { admin, wedding, bride } = await world();
    const id = await sendAgreement(admin, wedding, pdf('v1'));
    const [a] = await agreements(wedding);
    await expect(db().run(`UPDATE agreements SET sha256 = 'tampered' WHERE id = ?`, id)).rejects.toThrow(
      /immutable/,
    );
    await expect(
      db().run(`UPDATE agreements SET storage_key = 'elsewhere.pdf' WHERE id = ?`, id),
    ).rejects.toThrow(/immutable/);
    await expect(db().run(`UPDATE agreements SET title = 'New terms' WHERE id = ?`, id)).rejects.toThrow(
      /immutable/,
    );
    await expect(db().run('DELETE FROM agreements WHERE id = ?', id)).rejects.toThrow(/never deleted/);
    await sign(bride, id, {
      consent: 'yes',
      signer_name: 'Olivia Bennett',
      document_sha256: a?.sha256 ?? '',
    });
    await expect(db().run(`UPDATE agreements SET status = 'draft' WHERE id = ?`, id)).rejects.toThrow(
      /signed agreement/,
    );
    await expect(db().run(`UPDATE signatures SET signer_name = 'Someone Else'`)).rejects.toThrow(/immutable/);
    await expect(db().run('DELETE FROM signatures')).rejects.toThrow(/immutable/);
    // Withdrawing through the app does nothing to a signed agreement either.
    await admin.post(`/admin/agreements/${id}/void`);
    expect((await agreements(wedding))[0]?.status).toBe('signed');
  });
});

describe('signing', () => {
  it('needs consent, a typed name and the exact version she was shown', async () => {
    const { admin, wedding, bride } = await world();
    const id = await sendAgreement(admin, wedding, pdf('v1'));
    const [a] = await agreements(wedding);
    const good = { consent: 'yes', signer_name: 'Olivia Bennett', document_sha256: a?.sha256 ?? '' };
    expect((await bride.get(`/my/agreement/${id}/sign`)).status).toBe(200);
    expect((await sign(bride, id, { ...good, consent: '' })).status).toBe(422);
    expect((await sign(bride, id, { ...good, signer_name: '' })).status).toBe(422);
    expect((await sign(bride, id, { ...good, document_sha256: 'f'.repeat(64) })).status).toBe(422);
    expect(await db().first('SELECT 1 AS x FROM signatures')).toBeNull();
    expect((await agreements(wedding))[0]?.status).toBe('sent');
  });

  it('records evidence, confirms by email once, and cannot be repeated', async () => {
    const { admin, wedding, bride } = await world();
    const id = await sendAgreement(admin, wedding, pdf('v1'));
    const [a] = await agreements(wedding);
    const res = await sign(bride, id, {
      consent: 'yes',
      signer_name: 'Olivia Bennett',
      document_sha256: a?.sha256 ?? '',
    });
    expect(res.status).toBe(303);
    const sig = await db().first<Record<string, string>>('SELECT * FROM signatures');
    expect(sig).toMatchObject({
      agreement_id: id,
      signer_name: 'Olivia Bennett',
      signer_email: 'olivia@example.com',
      document_sha256: a?.sha256,
      mode: 'demo',
    });
    expect(sig?.consent_text).toContain('electronic record and signature');
    expect(Date.parse(sig?.signed_at ?? '')).toBeGreaterThan(Date.now() - 60_000);
    expect((await agreements(wedding))[0]?.status).toBe('signed');

    expect(
      (await sign(bride, id, { consent: 'yes', signer_name: 'Again', document_sha256: a?.sha256 ?? '' }))
        .status,
    ).toBe(404);
    expect((await db().all('SELECT 1 AS x FROM signatures')).length).toBe(1);

    // Both parties can fetch the signed copy and the evidence record; bytes are unchanged.
    // The signed copy carries a signature page; the original bytes are still available
    // and match the fingerprint exactly.
    const signedCopy = await bride.get(`/my/agreement/${id}/document`);
    expect(signedCopy.headers.get('content-type')).toBe('application/pdf');
    expect((await signedCopy.arrayBuffer()).byteLength).toBeGreaterThan(1000);
    const copy = await bride.get(`/my/agreement/${id}/document?original=1`);
    expect(await sha256Hex(await copy.arrayBuffer())).toBe(a?.sha256);
    expect(await (await bride.get(`/my/agreement/${id}/record`)).text()).toContain('Demonstration signature');
    expect((await admin.get(`/admin/agreements/${id}/record`)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 60));
    // The bride gets her confirmation; Leti gets a bell notice and an email with a link.
    const mails = await db().all<{ to_email: string; kind: string }>(
      `SELECT to_email, kind FROM email_outbox WHERE kind IN ('agreement_signed', 'notice') ORDER BY to_email`,
    );
    expect(mails).toEqual([
      { to_email: 'leti@studio.test', kind: 'notice' },
      { to_email: 'olivia@example.com', kind: 'agreement_signed' },
    ]);
    expect(
      await db().first(
        `SELECT kind FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.role = 'admin'`,
      ),
    ).toEqual({ kind: 'agreement_signed' });
    const audit = await db().first<{ detail: string }>(
      `SELECT detail FROM audit_log WHERE action = 'agreement.sign'`,
    );
    expect(audit?.detail).toContain(a?.sha256);
  });

  it('refuses to sign if the stored document no longer matches its fingerprint', async () => {
    const { admin, wedding, bride } = await world();
    const id = await sendAgreement(admin, wedding, pdf('v1'));
    const a = await db().first<{ storage_key: string; sha256: string }>(
      'SELECT storage_key, sha256 FROM agreements WHERE id = ?',
      id,
    );
    await (env.FILES as R2Bucket).put(a?.storage_key ?? '', pdf('silently altered terms'));
    expect(
      (
        await sign(bride, id, {
          consent: 'yes',
          signer_name: 'Olivia Bennett',
          document_sha256: a?.sha256 ?? '',
        })
      ).status,
    ).toBe(422);
    expect(await db().first('SELECT 1 AS x FROM signatures')).toBeNull();
  });

  it('is completely unavailable while the legal gate is closed', async () => {
    const { admin, wedding, bride } = await world();
    const id = await sendAgreement(admin, wedding, pdf('v1'));
    const [a] = await agreements(wedding);
    const call = (path: string, init: RequestInit = {}) =>
      callWith({ SIGNING_MODE: 'disabled' }, path, {
        ...init,
        headers: { cookie: bride.cookie, origin: ORIGIN, ...(init.headers as Record<string, string>) },
      });
    expect((await call(`/my/agreement/${id}/sign`)).status).toBe(404);
    const body = new URLSearchParams({
      _csrf: await bride.csrf(),
      consent: 'yes',
      signer_name: 'Olivia Bennett',
      document_sha256: a?.sha256 ?? '',
    });
    expect(
      (
        await call(`/my/agreement/${id}/sign`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body,
        })
      ).status,
    ).toBe(404);
    const page = await (await call('/my/agreement')).text();
    expect(page).toContain('Online signing is not available yet');
    expect(page).not.toContain('Preview signing flow');
    // She can still read what Leti sent.
    expect((await call(`/my/agreement/${id}/document`)).status).toBe(200);
    expect(await db().first('SELECT 1 AS x FROM signatures')).toBeNull();
  });
});

describe('the single agreement reminder', () => {
  const cronEnv = () => ({ ...env, PUBLIC_ORIGIN: ORIGIN });
  const reminders = () => db().all(`SELECT to_email FROM email_outbox WHERE kind = 'agreement_reminder'`);

  it('goes out once, three days after sending, and never again', async () => {
    const { admin, wedding } = await world();
    await sendAgreement(admin, wedding, pdf('v1'));
    expect((await runCron(cronEnv())).reminders).toBe(0); // too soon
    await db().run('UPDATE agreements SET sent_at = ?', new Date(Date.now() - 4 * 86400_000).toISOString());
    expect((await runCron(cronEnv())).reminders).toBe(1);
    expect((await runCron(cronEnv())).reminders).toBe(0);
    expect((await runCron(cronEnv())).reminders).toBe(0);
    expect(await reminders()).toEqual([{ to_email: 'olivia@example.com' }]);
  });

  it('is not sent when switched off, when signing is gated, or once signed', async () => {
    const { admin, wedding, bride } = await world();
    const id = await sendAgreement(admin, wedding, pdf('v1'));
    await db().run('UPDATE agreements SET sent_at = ?', new Date(Date.now() - 4 * 86400_000).toISOString());
    expect((await runCron({ ...cronEnv(), SIGNING_MODE: 'disabled' })).reminders).toBe(0);
    await admin.post('/admin/settings', {
      contact_email: 'bridal@letisilvabeauty.com',
      invite_expiry_days: '7',
      display_name: 'Leti',
    });
    expect((await runCron(cronEnv())).reminders).toBe(0); // reminder checkbox left unticked
    await admin.post('/admin/settings', {
      contact_email: 'bridal@letisilvabeauty.com',
      invite_expiry_days: '7',
      display_name: 'Leti',
      agreement_reminder: 'on',
    });
    const a = await db().first<{ sha256: string }>('SELECT sha256 FROM agreements WHERE id = ?', id);
    await sign(bride, id, {
      consent: 'yes',
      signer_name: 'Olivia Bennett',
      document_sha256: a?.sha256 ?? '',
    });
    expect((await runCron(cronEnv())).reminders).toBe(0);
    expect(await reminders()).toEqual([]);
  });
});

describe('agreement from Leti’s template', () => {
  it('prefills from her profile, saves a filled 5-page draft, and the bride can sign it once sent', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const { admin, wedding, bride } = await world();
    await admin.post(`/admin/weddings/${wedding}/edit`, {
      category: 'local',
      bride_name: 'Olivia Bennett',
      bride_email: 'olivia@example.com',
      phone: '(508) 555-0142',
      party_size: '5',
      wedding_date: '2027-06-20',
      venue: 'The Gardens at Elm Bank',
      location: 'Wellesley, MA',
      collection: 'Signature Bridal',
      quote: '1350',
      ready_by: '11:30 AM',
      stage: 'agreement',
      status: 'active',
    });
    const tab = await (await admin.get(`/admin/weddings/${wedding}/agreement`)).text();
    for (const v of [
      'Olivia Bennett',
      '(508) 555-0142',
      'June 20, 2027',
      'The Gardens at Elm Bank, Wellesley, MA',
      'Signature Bridal, bride + 4',
      '$337.50 (25%, non-refundable)',
      '$1,350.00 / due June 15, 2027',
      '11:30 AM',
    ]) {
      expect(tab, v).toContain(v);
    }
    const preview = await admin.get(
      `/admin/weddings/${wedding}/agreements/template/preview?gettingReady=Bridal%20suite`,
    );
    expect(preview.headers.get('content-type')).toBe('application/pdf');
    expect(await db().first('SELECT 1 AS x FROM agreements')).toBeNull(); // preview saves nothing

    await admin.post(`/admin/weddings/${wedding}/agreements/template`, {
      brideName: 'Olivia Bennett',
      gettingReady: 'Bridal suite',
      services2: 'Bride + 2 bridesmaids',
    });
    const [a] = await agreements(wedding);
    expect(a).toMatchObject({ version: 1, status: 'draft' });
    const stored = await admin.get(`/admin/agreements/${a?.id}/document`);
    const bytes = await stored.arrayBuffer();
    expect(await sha256Hex(bytes)).toBe(a?.sha256);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(5);

    await admin.post(`/admin/agreements/${a?.id}/send`, SIGN_AS_LETI);
    const res = await sign(bride, a?.id ?? '', {
      consent: 'yes',
      signer_name: 'Olivia Bennett',
      document_sha256: a?.sha256 ?? '',
    });
    expect(res.status).toBe(303);
    expect((await agreements(wedding))[0]?.status).toBe('signed');
  });

  it('brides cannot use the template routes', async () => {
    const { wedding, bride } = await world();
    expect((await bride.get(`/admin/weddings/${wedding}/agreements/template/preview`)).status).toBe(404);
    expect(
      (await bride.post(`/admin/weddings/${wedding}/agreements/template`, { brideName: 'x' })).status,
    ).toBe(404);
  });
});

describe('responses, notifications and amendments', () => {
  it('bride declines with a comment; Leti is notified and sees it', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Grace Lee', 'grace@bride.test');
    const bride = await inviteAndAccept(admin, w, 'grace@bride.test');
    await admin.post(`/admin/weddings/${w}/agreements/template`, { brideName: 'Grace Lee' });
    const a = await db().first<{ id: string }>(
      'SELECT id FROM agreements WHERE wedding_id = ? ORDER BY version DESC',
      w,
    );
    await admin.post(`/admin/agreements/${a?.id}/send`, SIGN_AS_LETI);
    await new Promise((r) => setTimeout(r, 60));
    // She has a bell notice and an email, both pointing into her portal.
    expect(
      await db().first(
        `SELECT href FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.email = 'grace@bride.test'`,
      ),
    ).toEqual({ href: '/my/agreement' });
    expect(await (await bride.get('/my/agreement')).text()).toContain('Review &amp; sign or decline');
    // An empty decline is refused; a real one is recorded.
    expect((await bride.post(`/my/agreement/${a?.id}/decline`, { comment: '' })).status).toBe(422);
    expect(
      (
        await bride.post(`/my/agreement/${a?.id}/decline`, { comment: 'Please add a trial in March.' })
      ).headers.get('location'),
    ).toContain('m=declined');
    await new Promise((r) => setTimeout(r, 60));
    const leti = await (await admin.get(`/admin/weddings/${w}/agreement`)).text();
    expect(leti).toContain('Please add a trial in March.');
    expect(leti).toContain('Declined by bride');
    expect(
      await db().first(
        `SELECT kind FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.role = 'admin'`,
      ),
    ).toEqual({ kind: 'agreement_declined' });
  });

  it('after signing, Leti writes an amendment; the bride signs it; the contract stays locked', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Ana Costa', 'ana@bride.test');
    const bride = await inviteAndAccept(admin, w, 'ana@bride.test');
    await admin.post(`/admin/weddings/${w}/agreements/template`, { brideName: 'Ana Costa' });
    const a = await db().first<{ id: string; sha256: string }>(
      'SELECT id, sha256 FROM agreements WHERE wedding_id = ?',
      w,
    );
    // No amendments before a signature.
    expect(await (await admin.get(`/admin/weddings/${w}/agreement`)).text()).toContain(
      'Amendments become available once she has signed',
    );
    await admin.post(`/admin/agreements/${a?.id}/send`, SIGN_AS_LETI);
    await bride.post(`/my/agreement/${a?.id}/sign`, {
      consent: 'yes',
      signer_name: 'Ana Costa',
      document_sha256: a?.sha256 ?? '',
    });
    expect(await db().first('SELECT status FROM agreements WHERE id = ?', a?.id)).toEqual({
      status: 'signed',
    });

    // Amendment: preview, save, send — bride signs; the original is untouched.
    expect(
      (await admin.get(`/admin/weddings/${w}/amendments/preview?text=Add%20a%20trial`)).headers.get(
        'content-type',
      ),
    ).toBe('application/pdf');
    await admin.post(`/admin/weddings/${w}/amendments`, { text: 'Add a bridal trial on March 3 for $150.' });
    const am = await db().first<{
      id: string;
      sha256: string;
      kind: string;
      amends_id: string;
      title: string;
    }>(`SELECT id, sha256, kind, amends_id, title FROM agreements WHERE kind = 'amendment'`);
    expect(am).toMatchObject({ kind: 'amendment', amends_id: a?.id, title: 'Amendment No. 1' });
    await admin.post(`/admin/agreements/${am?.id}/send`, SIGN_AS_LETI);
    expect(await db().first('SELECT status FROM agreements WHERE id = ?', a?.id)).toEqual({
      status: 'signed',
    });
    await bride.post(`/my/agreement/${am?.id}/sign`, {
      consent: 'yes',
      signer_name: 'Ana Costa',
      document_sha256: am?.sha256 ?? '',
    });
    expect(await db().first('SELECT status FROM agreements WHERE id = ?', am?.id)).toEqual({
      status: 'signed',
    });
    // The bride can never write or change an amendment.
    expect((await bride.post(`/admin/weddings/${w}/amendments`, { text: 'Free everything' })).status).toBe(
      404,
    );
  });
});

describe('sending to a bride who is not in the portal yet', () => {
  it('sending the contract opens her portal: one email whose link signs her straight in', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Test Bride', 'test.bride@bride.test');
    await admin.post(`/admin/weddings/${w}/agreements/template`, { brideName: 'Test Bride' });
    const a = await db().first<{ id: string }>('SELECT id FROM agreements WHERE wedding_id = ?', w);
    expect(await (await admin.get(`/admin/weddings/${w}/agreement`)).text()).toContain(
      'isn’t in the portal yet',
    );
    const res = await admin.post(`/admin/agreements/${a?.id}/send`, {});
    expect(res.headers.get('location')).toContain('agreement-sent');
    // No separate invitation: her account exists and holds this wedding.
    expect(await db().first(`SELECT 1 AS x FROM email_outbox WHERE kind = 'invite'`)).toBeNull();
    expect(
      await db().first<{ x: number }>(
        `SELECT 1 AS x FROM weddings w JOIN users u ON u.id = w.client_user_id WHERE w.id = ? AND u.email = 'test.bride@bride.test'`,
        w,
      ),
    ).not.toBeNull();
    await new Promise((r) => setTimeout(r, 60));
    const mail = await db().first<{ body_text: string }>(
      `SELECT body_text FROM email_outbox WHERE kind = 'agreement_ready' AND to_email = 'test.bride@bride.test'`,
    );
    const path = /https?:\/\/[^/\s]+(\/sign-in\/[\w-]+\?to=[^\s]+)/.exec(mail?.body_text ?? '')?.[1] ?? '';
    const bride = new Agent();
    const open = await bride.post(path, {}, { csrf: false });
    expect(open.headers.get('location')).toBe('/my/agreement');
    expect(await (await bride.get('/my/agreement')).text()).toContain('Review &amp; sign or decline');
    // Resend: a fresh email + bell notice.
    expect((await admin.post(`/admin/agreements/${a?.id}/resend`)).headers.get('location')).toContain(
      'agreement-resent',
    );
    await new Promise((r) => setTimeout(r, 60));
    expect(
      (
        await db().all(
          `SELECT 1 AS x FROM email_outbox WHERE kind = 'agreement_ready' AND to_email = 'test.bride@bride.test'`,
        )
      ).length,
    ).toBe(2);
  });

  it('the same email on a new profile after the old one was archived just works', async () => {
    const admin = await adminAgent();
    const old = await createWedding(admin, 'local', 'Test Bride', 'same@bride.test');
    await admin.post(`/admin/weddings/${old}/agreements/template`, { brideName: 'Test Bride' });
    const a1 = await db().first<{ id: string }>('SELECT id FROM agreements WHERE wedding_id = ?', old);
    await admin.post(`/admin/agreements/${a1?.id}/send`, {});
    await admin.post(`/admin/weddings/${old}/archive`);
    // New profile, same address (today's real-life case).
    const fresh = await createWedding(admin, 'local', 'Sally Mae', 'same@bride.test');
    await admin.post(`/admin/weddings/${fresh}/agreements/template`, { brideName: 'Sally Mae' });
    const a2 = await db().first<{ id: string }>(
      `SELECT id FROM agreements WHERE wedding_id = ? AND status = 'draft'`,
      fresh,
    );
    expect((await admin.post(`/admin/agreements/${a2?.id}/send`, {})).headers.get('location')).toContain(
      'agreement-sent',
    );
    // A sign-in link from the old days (or a new one) lands her in Sally Mae's portal.
    const bride = new Agent();
    await bride.post('/login', { email: 'same@bride.test' }, { csrf: false });
    const { token } = await lastMail('same@bride.test', 'login');
    await bride.post(`/sign-in/${token}`, {}, { csrf: false });
    const home = await (await bride.get('/my')).text();
    expect(home).not.toContain('being prepared');
    expect(home).toContain('Sally');
    // The archived profile is kept on record.
    expect(
      await db().first(`SELECT 1 AS x FROM weddings WHERE id = ? AND status = 'archived'`, old),
    ).not.toBeNull();
  });

  it('once she has signed, there is no "Prepare her agreement" — only amendments', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Olivia Bennett', 'olivia@bride.test');
    await admin.post(`/admin/weddings/${w}/agreements/template`, { brideName: 'Olivia Bennett' });
    const a = await db().first<{ id: string; sha256: string }>(
      'SELECT id, sha256 FROM agreements WHERE wedding_id = ?',
      w,
    );
    expect(await (await admin.get(`/admin/weddings/${w}/agreement`)).text()).toContain(
      'Prepare her agreement',
    );
    await admin.post(`/admin/agreements/${a?.id}/send`, {});
    const bride = await signIn('olivia@bride.test');
    await bride.post(`/my/agreement/${a?.id}/sign`, {
      consent: 'yes',
      signer_name: 'Olivia Bennett',
      document_sha256: a?.sha256 ?? '',
    });
    const tab = await (await admin.get(`/admin/weddings/${w}/agreement`)).text();
    expect(tab).not.toContain('Prepare her agreement');
    expect(tab).not.toContain('Upload your own PDF');
    expect(tab).toContain('Write an amendment');
  });

  it('a message to a bride not in the portal sends her invitation, once a day at most', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'New Bride', 'new.bride@bride.test');
    await admin.post(`/admin/messages/${w}`, { body: 'Hi! Welcome 💍' });
    await new Promise((r) => setTimeout(r, 60));
    await admin.post(`/admin/messages/${w}`, { body: 'One more thing' });
    await new Promise((r) => setTimeout(r, 60));
    const invites = await db().all<{ subject: string }>(
      `SELECT subject FROM email_outbox WHERE kind = 'invite' AND to_email = 'new.bride@bride.test'`,
    );
    expect(invites.length).toBe(1);
    expect(invites[0]?.subject).toContain('message from Leticia');
  });
});

describe('signing order', () => {
  it('the bride signs first; Leti countersigns only after she has', async () => {
    const { admin, wedding, bride } = await world();
    const id = await sendAgreement(admin, wedding, pdf('order'));
    // Sending needs no signature from Leti and records none.
    expect(await db().first('SELECT 1 AS x FROM provider_signatures')).toBeNull();
    const tab = await (await admin.get(`/admin/weddings/${wedding}/agreement`)).text();
    expect(tab).toContain('Waiting for her signature');
    expect(tab).not.toContain('/countersign');
    // Countersigning before she signs is refused.
    expect((await admin.post(`/admin/agreements/${id}/countersign`, SIGN_AS_LETI)).status).toBe(404);
    const [a] = await agreements(wedding);
    await sign(bride, id, {
      consent: 'yes',
      signer_name: 'Olivia Bennett',
      document_sha256: a?.sha256 ?? '',
    });
    expect(await (await admin.get(`/admin/weddings/${wedding}/agreement`)).text()).toContain(
      'She signed — add your signature',
    );
    const res = await admin.post(`/admin/agreements/${id}/countersign`, SIGN_AS_LETI);
    expect(res.headers.get('location')).toContain('provider-signed');
    expect(await (await admin.get(`/admin/weddings/${wedding}/agreement`)).text()).toContain('fully signed');
  });
});

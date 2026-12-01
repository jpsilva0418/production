// End-to-end walk-through of the whole CRM, as Leti and as a brand-new bride in her own
// browser. Every step checks the OUTCOME (what the other person receives and sees), not
// just that a page loaded. Runs once, on desktop, against the local sample portal.
import { type Browser, expect, type Page, test } from '@playwright/test';
import { resetSample, signInAs } from './helpers';

test.describe.configure({ mode: 'serial' });

const BRIDE = 'Ana Walkthrough';
const EMAIL = 'ana.walk@example.com';

/** Every error a page shows the user or logs, for the life of the page. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  page.on('response', (r) => {
    if (r.status() >= 500) problems.push(`${r.status()} ${r.url()}`);
  });
  return problems;
}

/** Latest email to someone, read from Settings → Email log (nothing leaves the portal here). */
async function lastEmail(page: Page, to: string, subject?: RegExp) {
  await page.goto('/admin/settings');
  const mails = await page.evaluate(() =>
    [...document.querySelectorAll('details')]
      .filter((d) => d.querySelector('pre.mail'))
      .map((d) => ({
        head: d.querySelector('summary')?.textContent ?? '',
        body: d.querySelector('pre.mail')?.textContent ?? '',
      })),
  );
  const m = mails.find((x) => x.head.includes(to) && (!subject || subject.test(x.head)));
  if (!m) throw new Error(`No email to ${to}${subject ? ` matching ${subject}` : ''}`);
  return m;
}

let weddingId = '';
let bridePage: Page;
let adminProblems: string[] = [];
let brideProblems: string[] = [];

async function newBride(browser: Browser) {
  const ctx = await browser.newContext();
  bridePage = await ctx.newPage();
  brideProblems = watch(bridePage);
}

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await resetSample(page);
  await page.close();
  await newBride(browser);
});

test('1 · Leti creates a bride and edits her; nothing is sent yet', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  adminProblems = watch(page);
  await signInAs(page, 'admin');
  await page.goto('/admin/brides/local/new');
  await page.locator('input[name=bride_name]').fill(BRIDE);
  await page.locator('input[name=bride_email]').fill(EMAIL);
  await page.locator('input[name=phone]').fill('508-555-0199');
  await page.locator('input[name=wedding_date]').fill('2028-06-10');
  await page.locator('input[name=venue]').fill('Wachusett Village Inn');
  await page.locator('input[name=location]').fill('Westminster, MA');
  await page.locator('input[name=getting_ready]').fill('Bridal suite');
  await page.locator('input[name=ready_by]').fill('11:30 AM');
  await page.locator('input[name=party_size]').fill('4');
  await page.locator('input[name=quote]').fill('1,350');
  await page.getByRole('button', { name: 'Create wedding' }).click();
  await expect(page.getByRole('heading', { level: 1, name: BRIDE })).toBeVisible();
  weddingId = /\/admin\/weddings\/([^/]+)\//.exec(page.url())?.[1] ?? '';
  expect(weddingId).not.toBe('');
  // Outcome: every detail is on her profile.
  for (const t of ['Wachusett Village Inn', 'Westminster, MA', 'Bridal suite', '11:30 AM', '$1,350.00'])
    await expect(page.getByText(t).first()).toBeVisible();

  // Edit: the change sticks.
  await page.getByRole('link', { name: 'Edit details' }).click();
  await page.locator('input[name=venue]').fill('The Manor at Wachusett');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('The Manor at Wachusett').first()).toBeVisible();

  // No separate invitation: her portal opens when the contract is sent.
  await expect(page.getByText('Opens with her contract')).toBeVisible();
});

test('2 · Contract: filled in, signed by Leti, received, signed by the bride, both notified', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  adminProblems = watch(page);
  await signInAs(page, 'admin');
  await page.goto(`/admin/weddings/${weddingId}/agreement`);
  await expect(page.getByText('Write an amendment')).toBeVisible();
  // Outcome: the contract form is already filled from her profile.
  const form = page.locator('form[data-template-form]');
  await expect(form.locator('input[name=brideName]')).toHaveValue(BRIDE);
  await expect(form.locator('input[name=email]')).toHaveValue(EMAIL);
  await expect(form.locator('input[name=phone]')).toHaveValue('508-555-0199');
  await expect(form.locator('input[name=venue]')).not.toHaveValue('');
  // Preview opens a real PDF.
  const preview = await page.request.get(
    `/admin/weddings/${weddingId}/agreements/template/preview?brideName=${encodeURIComponent(BRIDE)}`,
  );
  expect(preview.headers()['content-type']).toBe('application/pdf');
  await form.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByText('Filled in from her profile')).toBeVisible();

  // Send: no signature from Leti yet — the bride signs first.
  await expect(page.locator('form.sign-inline')).toHaveCount(0);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Send to bride' }).click();
  await expect(page.getByText('Waiting for her signature')).toBeVisible();

  // Outcome for the bride: an email with a link, and a bell notice that opens it.
  const mail = await lastEmail(page, EMAIL, /agreement|contract/i);
  // Her email link signs her in (on any device, any time) and lands on the contract.
  expect(mail.body).toMatch(/\/sign-in\/[\w-]+\?to=%2Fmy%2Fagreement/);
  const link = /https?:\/\/\S+(\/sign-in\/[\w-]+\?to=\S+)/.exec(mail.body)?.[1] ?? '';
  await bridePage.goto(link);
  await bridePage.getByRole('button', { name: 'Open my portal' }).click();
  await expect(bridePage).toHaveURL(/\/my\/agreement$/);
  // Outcome: she is in HER portal, with her details and nobody else's.
  await bridePage.goto('/my');
  await expect(bridePage.getByText('Welcome, Ana')).toBeVisible();
  await expect(bridePage.getByText('The Manor at Wachusett').first()).toBeVisible();
  await expect(bridePage.getByText('Olivia Bennett')).toHaveCount(0);
  await expect(bridePage.locator('a.top-icon[href="/notifications"] .badge')).toBeVisible();
  await bridePage.goto('/notifications');
  await bridePage.getByRole('link', { name: /contract is ready to sign/i }).click();
  await expect(bridePage).toHaveURL(/\/my\/agreement$/);
  await expect(bridePage.getByText('signed by Leticia')).toHaveCount(0);
  await bridePage.getByRole('link', { name: 'Review & sign or decline' }).click();
  await bridePage.getByRole('checkbox').first().check();
  await bridePage.locator('input[name=signer_name]').fill(BRIDE);
  await bridePage.locator('form[action$="/sign"] button').click();
  await expect(bridePage.getByText('Signed. A copy is saved here')).toBeVisible();
  // Her signed copy: a PDF with the signature page added.
  const href = await bridePage.getByRole('link', { name: 'Download signed copy' }).getAttribute('href');
  const signed = await bridePage.request.get(href ?? '');
  const original = await bridePage.request.get(`${href}?original=1`);
  expect(signed.headers()['content-type']).toBe('application/pdf');
  expect((await signed.body()).length).toBeGreaterThan((await original.body()).length);

  // Outcome for Leti: bell, then she countersigns and it is fully signed.
  await page.goto('/notifications');
  await expect(page.getByText(`${BRIDE} signed her contract`)).toBeVisible();
  await page.goto(`/admin/weddings/${weddingId}/agreement`);
  await expect(page.getByText('She signed — add your signature')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  const sign = page.locator('form.sign-inline[action$="/countersign"]').first();
  await sign.getByRole('checkbox').check();
  await sign.getByRole('button', { name: 'Countersign as Leti Silva Beauty' }).click();
  await expect(page.getByText(/fully signed/)).toBeVisible();
});

test('3 · Amendment: Leti writes it, bride declines with a comment, Leti sees it and retracts', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  adminProblems = watch(page);
  await signInAs(page, 'admin');
  await page.goto(`/admin/weddings/${weddingId}/agreement`);
  await page.locator('textarea[name=text]').fill('Add a bridal trial on March 3 for $150.');
  await page.getByRole('button', { name: 'Save amendment as draft' }).click();
  await expect(page.getByText('Amendment No. 1').first()).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.locator('form[action$="/send"] button').first().click();

  await bridePage.goto('/my/agreement');
  await expect(bridePage.getByText('Amendment · for review')).toBeVisible();
  await bridePage.getByRole('link', { name: 'Review & sign or decline' }).click();
  await bridePage.locator('details.decline summary').click();
  await bridePage.locator('textarea[name=comment]').fill('Could the trial be on March 10 instead?');
  await bridePage.getByRole('button', { name: /Decline/ }).click();
  await expect(bridePage.getByText('your comments were sent to Leticia')).toBeVisible();
  await expect(bridePage.getByText('You declined')).toBeVisible();
  // She can no longer sign a version she declined.
  await expect(bridePage.getByRole('link', { name: 'Review & sign or decline' })).toHaveCount(0);

  // Outcome for Leti: bell + her comment on the tab.
  await page.goto('/notifications');
  await expect(page.getByText(`${BRIDE} declined an amendment`)).toBeVisible();
  await page.goto(`/admin/weddings/${weddingId}/agreement`);
  await expect(page.getByText('Could the trial be on March 10 instead?')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Retract' }).click();
  await bridePage.goto('/my/agreement');
  await expect(bridePage.getByText('Amendment · for review')).toHaveCount(0);
});

test('4 · Payments: deposit paid "toward balance" counts; balances agree on both sides', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  adminProblems = watch(page);
  await signInAs(page, 'admin');
  await page.goto(`/admin/weddings/${weddingId}/payments`);
  const charge = page.locator('form[action$="/charges"]');
  await charge.locator('select[name=kind]').selectOption('retainer');
  await charge.locator('input[name=label]').fill('Retainer');
  await charge.locator('input[name=amount]').fill('350');
  await charge.locator('input[name=due_date]').fill('2026-01-01');
  await charge.getByRole('button').click();
  await charge.locator('select[name=kind]').selectOption('balance');
  await charge.locator('input[name=label]').fill('Balance');
  await charge.locator('input[name=amount]').fill('1000');
  await charge.locator('input[name=due_date]').fill('2028-06-05');
  await charge.getByRole('button').click();
  const pay = page.locator('form[action$="/receipts"]');
  await pay.locator('input[name=amount]').fill('350');
  await pay.locator('input[name=method]').fill('Zelle');
  await pay.getByRole('button', { name: 'Record payment' }).click();
  // Outcome: the retainer is recorded (not overdue) and $1,000 remains.
  await expect(page.getByText('Overdue')).toHaveCount(0);
  await expect(page.getByText('$1,000.00').first()).toBeVisible();
  await page.goto('/admin');
  await expect(page.getByText(`${BRIDE} — Retainer`)).toHaveCount(0);
  await bridePage.goto('/my/payments');
  await expect(bridePage.getByText('$1,000.00').first()).toBeVisible();
  await expect(bridePage.getByText('Overdue')).toHaveCount(0);
});

test('5 · Files, private notes and products reach exactly who they should', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  adminProblems = watch(page);
  await signInAs(page, 'admin');
  await page.goto(`/admin/weddings/${weddingId}/inspiration`);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(2000).fill(7)]);
  const up = page.locator('form[data-upload]').first();
  await up.locator('input[name=visible]').check();
  await up
    .locator('input[type=file]')
    .setInputFiles({ name: 'Trial look.jpg', mimeType: 'image/jpeg', buffer: jpg });
  await expect(page.getByText('Trial look')).toBeVisible();
  await bridePage.goto('/my/inspiration');
  await expect(bridePage.getByText('Trial look')).toBeVisible();
  // Hide it: she no longer sees it.
  await page.getByRole('button', { name: 'Hide' }).first().click();
  await bridePage.goto('/my/inspiration');
  await expect(bridePage.getByText('Trial look')).toHaveCount(0);

  await page.goto(`/admin/weddings/${weddingId}/wedding`);
  await page.locator('#notes textarea[name=body]').fill('PRIVATE: sensitive skin, avoid retinol');
  await page.getByRole('button', { name: 'Add note' }).click();
  await expect(page.getByText('PRIVATE: sensitive skin')).toBeVisible();
  await page.locator('#products input[name=title]').fill('Skin prep kit');
  await page.locator('#products input[name=url]').fill('shopmy.us/collections/123');
  await page.getByRole('button', { name: 'Share with her' }).click();
  await bridePage.goto('/my');
  await expect(bridePage.getByText('Skin prep kit')).toBeVisible();
  await expect(bridePage.getByText('PRIVATE: sensitive skin')).toHaveCount(0);
});

test('6 · Messages both ways, with reactions and a photo; unread badges and email', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  adminProblems = watch(page);
  await signInAs(page, 'admin');
  await page.goto('/admin/messages/new');
  await page.locator('[data-m-to]').fill('walk');
  await page.locator('[data-pick] li:not([hidden]) a').first().click();
  await page.locator('textarea[name=body]').fill('Hi Ana! So excited 💍');
  await page.locator('.m-send').click();
  await expect(page.locator('.me .m-bubble').last()).toContainText('So excited');
  const thread = page.url();
  // She gets an email that links to her conversation.
  const mail = await lastEmail(page, EMAIL, /message/i);
  expect(mail.body).toMatch(/\/sign-in\/[\w-]+\?to=%2Fmy%2Fmessages/);
  // Bride: unread badge, reads, replies, reacts.
  await bridePage.goto('/my');
  await expect(bridePage.locator('a.top-icon[href="/my/messages"] .badge')).toHaveText('1');
  await bridePage.goto('/my/messages');
  await expect(bridePage.locator('.them .m-bubble').last()).toContainText('So excited');
  await bridePage.locator('textarea[name=body]').fill('Thank you!! 🥹');
  await bridePage.locator('.m-send').click();
  await expect(bridePage.locator('.me .m-bubble').last()).toContainText('Thank you');
  await bridePage.locator('.them .m-bubble').last().click({ button: 'right' });
  await bridePage.locator('[data-react=heart]').click();
  await expect(bridePage.locator('.them .m-react').last()).toContainText('❤️');
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(2000).fill(7)]);
  await bridePage.locator('[data-plus]').click();
  await bridePage
    .locator('input[data-attach-input]')
    .nth(1)
    .setInputFiles({ name: 'dress.jpg', mimeType: 'image/jpeg', buffer: jpg });
  await expect(bridePage.locator('.me .m-photo').last()).toBeVisible();
  // Leti sees all of it, plus "Read" — live, without reloading.
  await page.goto(thread);
  await bridePage.locator('textarea[name=body]').fill('One more thing 💐');
  await bridePage.locator('.m-send').click();
  await expect(page.locator('.them .m-bubble').last()).toContainText('One more thing', { timeout: 8000 });
  await expect(page.locator('.them .m-bubble').first()).toContainText('Thank you');
  await expect(page.locator('.me .m-react').last()).toContainText('❤️');
  await expect(page.locator('.them .m-photo')).toHaveCount(1);
  await expect(page.locator('.them .m-photo img')).toHaveJSProperty('complete', true);
  await expect(page.locator('.m-status')).toHaveText(/Read/);
});

test('7 · Inquiry → accept → profile; archive, restore, delete; Settings saves', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  adminProblems = watch(page);
  await signInAs(page, 'admin');
  await page.goto('/admin/inquiries/new');
  await page.locator('input[name=fullName]').fill('Ivy Inquiry');
  await page.locator('input[name=email]').fill('ivy@example.com');
  await page.locator('input[name=eventDate]').fill('2028-09-01');
  await page.getByRole('button', { name: 'Add inquiry' }).click();
  await expect(page.getByRole('heading', { name: /Ivy Inquiry/ })).toBeVisible();
  await page.getByRole('button', { name: /Accept & create profile/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ivy Inquiry' })).toBeVisible();
  const ivy = /\/admin\/weddings\/([^/]+)\//.exec(page.url())?.[1] ?? '';

  // Archive → gone from lists, listed in Settings; Restore → back.
  await page.getByRole('button', { name: 'Archive profile' }).click();
  await expect(page.getByText('Archived. She is hidden')).toBeVisible();
  await expect(page.getByText('Ivy Inquiry')).toHaveCount(0);
  await page.goto('/admin/settings#archived');
  await expect(page.locator('#archived').getByText('Ivy Inquiry')).toBeVisible();
  await page.locator('#archived').getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('Restored.')).toBeVisible();
  // Delete permanently.
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.getByText('Deleted permanently.')).toBeVisible();
  expect((await page.request.get(`/admin/weddings/${ivy}/wedding`)).status()).toBe(404);
  // Owner decision: even a bride with a signed contract can be deleted (not done here —
  // later tests use her), so the button is there next to Archive.
  await page.goto(`/admin/weddings/${weddingId}/wedding`);
  await expect(page.getByRole('button', { name: 'Delete permanently' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Archive profile' })).toBeVisible();

  // Settings: notification choices persist.
  await page.goto('/admin/settings#notifications');
  const box = page.locator('#notifications input[name=notify_email_message]');
  await box.uncheck();
  await page.getByRole('button', { name: 'Save notification settings' }).click();
  await page.goto('/admin/settings#notifications');
  await expect(page.locator('#notifications input[name=notify_email_message]')).not.toBeChecked();
  await page.locator('#notifications input[name=notify_email_message]').check();
  await page.getByRole('button', { name: 'Save notification settings' }).click();
});

test('8 · The bride can only do what she should', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  for (const path of ['/admin', '/admin/messages', `/admin/weddings/${weddingId}/wedding`, '/admin/settings'])
    expect((await bridePage.request.get(path)).status(), path).toBe(404);
  for (const path of [
    `/admin/weddings/${weddingId}/notes`,
    `/admin/weddings/${weddingId}/archive`,
    `/admin/weddings/${weddingId}/delete`,
  ]) {
    const csrf = await bridePage.evaluate(() => document.body.dataset.csrf ?? '');
    expect((await bridePage.request.post(path, { form: { _csrf: csrf, body: 'x' } })).status(), path).toBe(
      404,
    );
  }
  // Every page of hers loads cleanly.
  for (const path of [
    '/my',
    '/my/inspiration',
    '/my/agreement',
    '/my/payments',
    '/my/messages',
    '/my/profile',
    '/notifications',
  ]) {
    const r = await bridePage.goto(path);
    expect(r?.status(), path).toBe(200);
  }
  void page;
});

test.afterAll(() => {
  expect(adminProblems, 'Leti: errors').toEqual([]);
  expect(brideProblems, 'bride: errors').toEqual([]);
});

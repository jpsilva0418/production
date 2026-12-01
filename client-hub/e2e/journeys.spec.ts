// End-to-end journeys in a real browser, against the locally simulated portal.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { resetSample, signInAs } from './helpers';

test.beforeEach(async ({ page }) => {
  await resetSample(page);
});

const cards = (page: import('@playwright/test').Page) => page.locator('.bride-name');

test('Local and Destination: scoped search, dropdown and profile', async ({ page }) => {
  await page.goto('/admin/brides/local');
  await expect(cards(page)).toHaveText(['Olivia Bennett', 'Emma Hart']);

  // Live search stays inside the Local section.
  const search = page.getByRole('searchbox');
  await search.fill('emma');
  await expect(cards(page)).toHaveText(['Emma Hart']);
  await search.fill('wellesley');
  await expect(cards(page)).toHaveText(['Olivia Bennett']);
  await search.fill('sofia'); // a destination bride
  await expect(page.getByText('No match')).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await search.fill('');
  await expect(cards(page)).toHaveCount(2);

  // Destination has its own list and its own search.
  await page.goto('/admin/brides/destination');
  await expect(cards(page)).toHaveText(['Sofia Ruiz', 'Maya Chen']);
  await page.getByRole('searchbox').fill('portugal');
  await expect(cards(page)).toHaveText(['Maya Chen']);
  await page.getByRole('searchbox').fill('olivia');
  await expect(page.getByText('No match')).toBeVisible();

  // The named dropdown opens the same profile a card does.
  const dropdown = page.getByRole('combobox', { name: 'Open a bride' });
  await expect(dropdown.locator('option')).toHaveText(['Select bride…', 'Sofia Ruiz', 'Maya Chen']);
  await dropdown.selectOption({ label: 'Maya Chen' });
  await expect(page.getByRole('heading', { level: 1, name: 'Maya Chen' })).toBeVisible();
  await expect(page.getByText('Algarve, Portugal').first()).toBeVisible();
});

test('Leti creates a wedding, sends the contract, and the bride opens her private portal', async ({
  page,
  browser,
}) => {
  await page.goto('/admin/brides/destination/new');
  await page.locator('input[name=bride_name]').fill('Clara Novak');
  await page.locator('input[name=bride_email]').fill('clara@example.com');
  await page.locator('input[name=wedding_date]').fill('2028-05-06');
  await page.locator('input[name=venue]').fill('Hotel Santa Caterina');
  await page.locator('input[name=location]').fill('Amalfi, Italy');
  await page.getByRole('button', { name: 'Create wedding' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Clara Novak' })).toBeVisible();
  // No separate invitation: her portal opens with her contract.
  await expect(page.getByText('Opens with her contract')).toBeVisible();
  await page.getByRole('link', { name: 'Prepare & send her contract' }).click();
  await page.locator('form[data-template-form]').getByRole('button', { name: 'Save as draft' }).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Send to bride' }).click();
  await expect(page.getByText('Waiting for her signature')).toBeVisible();

  // Email is captured in this environment; read the link from the email log.
  await page.goto('/admin/settings');
  const mail = page.locator('.mail').first();
  await page.locator('summary').first().click();
  const link = /https?:\/\/\S+\/sign-in\/[\w-]+\?to=\S+/.exec(await mail.innerText())?.[0] ?? '';
  expect(link).toContain('/sign-in/');

  // A different browser (the bride) opens it — straight to her contract.
  const brideContext = await browser.newContext();
  const bride = await brideContext.newPage();
  const url = new URL(link);
  await bride.goto(url.pathname + url.search);
  await bride.getByRole('button', { name: 'Open my portal' }).click();
  await expect(bride).toHaveURL(/\/my\/agreement$/);
  await bride.goto('/my');
  await expect(bride.getByText('Welcome, Clara')).toBeVisible();
  await expect(bride.getByText('Amalfi, Italy')).toBeVisible();
  // She sees her wedding and nobody else's.
  await expect(bride.getByText('Olivia')).toHaveCount(0);

  // Owner decision: the link keeps working — opened again later on another device,
  // it still opens her portal.
  const later = await (await browser.newContext()).newPage();
  await later.goto(url.pathname + url.search);
  await later.getByRole('button', { name: 'Open my portal' }).click();
  await expect(later).toHaveURL(/\/my\/agreement$/);
  await brideContext.close();
});

test('the bride portal is read-only (apart from adding her own inspiration photos)', async ({ page }) => {
  await signInAs(page, 'client');
  for (const path of ['/my', '/my/payments', '/my/profile']) {
    await page.goto(path);
    // No way to type, upload or edit anything about the wedding.
    await expect(
      // Her own profile-photo picker is the one allowed control.
      page.locator(
        'main input:not([type=hidden]):not([data-avatar-upload]), main textarea, main select, main [contenteditable]',
      ),
    ).toHaveCount(0);
    await expect(page.getByRole('button', { name: /upload|edit|save|add note/i })).toHaveCount(0);
  }
  await page.goto('/my/inspiration');
  // Her one upload control: inspiration photos.
  await expect(page.locator('main input[type=file]')).toHaveCount(1);
  await expect(page.locator('.tile')).toHaveCount(3); // two shared photos + one link; the hidden one is absent
  await expect(page.getByText('Private reference')).toHaveCount(0);
});

test('the bride reads her agreement and signs it (demonstration mode)', async ({ page }) => {
  await signInAs(page, 'client');
  await page.goto('/my/agreement');
  await expect(page.getByText('For review')).toBeVisible();
  await expect(page.getByText('Bridal Services & Pricing Guide')).toBeVisible();

  // The contract itself is served only to her, as a PDF.
  const href = await page.getByRole('link', { name: 'Read agreement' }).getAttribute('href');
  const doc = await page.request.get(href ?? '');
  expect(doc.headers()['content-type']).toBe('application/pdf');
  expect((await doc.body()).subarray(0, 5).toString()).toBe('%PDF-');

  await page.getByRole('link', { name: /Preview signing flow/ }).click();
  await expect(page.getByText('not legally binding')).toBeVisible();
  await expect(page.locator('iframe.pdf')).toBeVisible();
  await page.getByRole('checkbox').check();
  await page.locator('input[name=signer_name]').fill('Olivia Bennett');
  await page.locator('form[action$="/sign"] button').click();
  await expect(page.getByText('Signed. A copy is saved here')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download signed copy' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Preview signing flow/ })).toHaveCount(0);

  // Leti sees the same signature, with its evidence record.
  await signInAs(page, 'admin');
  await page.goto('/admin/brides/local');
  await page.getByRole('link', { name: /Olivia Bennett/ }).click();
  await page
    .getByRole('navigation', { name: 'Bride profile' })
    .getByRole('link', { name: 'Agreement' })
    .click();
  await expect(page.getByText(/Signed .* by Olivia Bennett/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Signature record' })).toBeVisible();
});

test('Leti uploads a photo and controls whether the bride can see it', async ({ page }) => {
  await page.goto('/admin/brides/local');
  await page.getByRole('link', { name: /Emma Hart/ }).click();
  await page
    .getByRole('navigation', { name: 'Bride profile' })
    .getByRole('link', { name: 'Photos & Files' })
    .click();
  await expect(page.locator('.tile')).toHaveCount(1);
  await page.locator('input[type=file]').setInputFiles({
    name: 'Veil detail.jpg',
    mimeType: 'image/jpeg',
    buffer: readFileSync(new URL('../public/sample/sample-details.jpg', import.meta.url)),
  });
  await page.getByRole('button', { name: 'Upload' }).click();
  await expect(page.getByText('File added.')).toBeVisible();
  await expect(page.locator('.tile')).toHaveCount(2);
  const tile = page.locator('.tile', { hasText: 'Veil detail' });
  await expect(tile.getByText('Hidden from bride')).toBeVisible();
  await tile.getByRole('button', { name: 'Show to bride' }).click();
  await expect(page.locator('.tile', { hasText: 'Veil detail' }).getByText('Visible to bride')).toBeVisible();
  // The uploaded image is really served back.
  const loaded = await page
    .locator('.tile', { hasText: 'Veil detail' })
    .locator('img')
    .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);
  expect(loaded).toBe(true);
});

test('Leti records a payment; it counts like any other and lowers the balance', async ({ page }) => {
  await page.goto('/admin/brides/local');
  await page.getByRole('link', { name: /Emma Hart/ }).click();
  await page
    .getByRole('navigation', { name: 'Bride profile' })
    .getByRole('link', { name: 'Payments' })
    .click();
  await page.locator('form[action$="/receipts"] input[name=amount]').fill('250');
  await page.locator('form[action$="/receipts"] input[name=method]').fill('Check');
  await page.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.getByText('Payment recorded — her balance and receipt are updated.')).toBeVisible();
  await expect(page.getByText(/unverified/i)).toHaveCount(0);
  await expect(page.locator('.table').getByRole('link', { name: 'Receipt' }).first()).toBeVisible();
});

test('inquiries: search, then accept one into a Local bride profile', async ({ page }) => {
  await page.goto('/admin/inquiries');
  await expect(page.getByRole('link', { name: /Grace Lee/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Ana Costa/ })).toBeVisible();
  await page.getByRole('searchbox').fill('newport');
  await expect(page.locator('.inq-list .row')).toHaveCount(1);
  await expect(page.getByRole('link', { name: /Chloe Martin/ })).toBeVisible();
  await page.getByRole('searchbox').fill('');
  await page.getByRole('link', { name: /Grace Lee/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Grace Lee' })).toBeVisible();
  await page.locator('form[action$="/accept"] button').click();
  await expect(page.getByText('Accepted. Her bride profile is ready')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Grace Lee' })).toBeVisible();
  await page.goto('/admin/brides/local');
  await expect(page.locator('.bride-name', { hasText: 'Grace Lee' })).toBeVisible();
});

test('Settings: paste a copied link, and upload a pricing PDF', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/admin/settings');
  const field = page.locator('input[name=zoom_url]');

  // 1. The Paste button drops in whatever link was copied.
  await page.evaluate(() => navigator.clipboard.writeText('  calendar.app.google/abc123  '));
  await field.locator('xpath=..').getByRole('button', { name: 'Paste' }).click();
  await expect(field).toHaveValue('calendar.app.google/abc123');

  // 2. The keyboard paste shortcut works in the box too.
  await page.locator('input[name=pricing_local_url]').fill('');
  await page.evaluate(() => navigator.clipboard.writeText('https://drive.google.com/file/d/xyz/view'));
  await page.locator('input[name=pricing_local_url]').focus();
  await page.keyboard.press('ControlOrMeta+V');
  await expect(page.locator('input[name=pricing_local_url]')).toHaveValue(
    'https://drive.google.com/file/d/xyz/view',
  );
  await page.getByRole('button', { name: 'Save inquiry automation' }).click();
  await expect(page.locator('input[name=zoom_url]')).toHaveValue('https://calendar.app.google/abc123');

  // 3. Upload the PDF itself: no link needed.
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
  const local = page.locator('form[data-upload$="/guides/local"]');
  await local
    .locator('input[type=file]')
    .setInputFiles({ name: 'Local Pricing Guide.pdf', mimeType: 'application/pdf', buffer: pdf });
  await local.getByRole('button', { name: 'Upload' }).click();
  await expect(page.getByText('Local Pricing Guide.pdf')).toBeVisible();
  await expect(page.locator('input[name=pricing_local_url]')).toHaveValue(/\/guide\/[\w-]+$/);
  const href = await page.locator('#guides').getByRole('link', { name: 'View' }).first().getAttribute('href');
  const served = await page.request.get(href ?? '');
  expect(served.headers()['content-type']).toBe('application/pdf');
});

test('tapping anywhere on a row opens it (not just the words)', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await signInAs(page, 'admin');
  await page.goto('/admin/more');
  const row = page.locator('.row', { hasText: 'Analytics' });
  const box = await row.boundingBox();
  // The empty right-hand side of the row, far from the word.
  await page.mouse.click((box?.x ?? 0) + (box?.width ?? 0) - 12, (box?.y ?? 0) + (box?.height ?? 0) / 2);
  await expect(page).toHaveURL(/\/admin\/analytics$/);
  // The same rule on the dashboard's tiles and the notifications list.
  await page.goto('/admin');
  const tile = page.locator('.kpi-link').first();
  const href = await tile.getAttribute('href');
  await tile.scrollIntoViewIfNeeded();
  const t = await tile.boundingBox();
  await page.mouse.click((t?.x ?? 0) + (t?.width ?? 0) - 10, (t?.y ?? 0) + 10);
  await expect(page).toHaveURL(new RegExp(`${(href ?? '').split('?')[0].replace(/[/]/g, '\\/')}`));
});

// Read-only smoke suite. Runs locally AND against the deployed preview: it signs in as
// both sample personas and checks every screen loads cleanly at desktop and phone widths.
import { expect, test } from '@playwright/test';
import { expectHealthyLayout, signInAs, watchForProblems } from './helpers';

const ADMIN_PAGES = [
  '/admin',
  '/admin/brides/local',
  '/admin/brides/destination',
  '/admin/payments',
  '/admin/analytics',
  '/admin/settings',
  '/admin/more',
];
const CLIENT_PAGES = ['/my', '/my/inspiration', '/my/agreement', '/my/payments', '/my/profile'];

test('health endpoint answers', async ({ request }) => {
  const res = await request.get('/healthz');
  expect(res.ok()).toBe(true);
  expect(await res.json()).toMatchObject({ ok: true, service: 'leti-bridal-portal' });
});

test('signed-out visitors only ever see the sign-in page', async ({ page }) => {
  for (const path of ['/admin', '/my', '/admin/brides/local']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
  }
  await expectHealthyLayout(page, 'login');
});

test('Leti: every workspace screen loads cleanly', async ({ page }) => {
  const problems = watchForProblems(page);
  await signInAs(page, 'admin');
  await expect(page.getByRole('heading', { name: /Every bride/ })).toBeVisible();
  for (const path of ADMIN_PAGES) {
    await page.goto(path);
    await expectHealthyLayout(page, path);
  }
  // One bride's profile, all four tabs.
  await page.goto('/admin/brides/local');
  await page.locator('.bride-card').first().click();
  const tabs = page.getByRole('navigation', { name: 'Bride profile' });
  for (const tab of ['Wedding', 'Photos & Files', 'Agreement', 'Payments']) {
    await tabs.getByRole('link', { name: tab, exact: true }).click();
    await expect(tabs.getByRole('link', { name: tab, exact: true })).toHaveAttribute('aria-current', 'page');
    await expectHealthyLayout(page, `profile/${tab}`);
  }
  expect(problems).toEqual([]);
});

test('Bride: every portal screen loads cleanly and the admin side does not exist for her', async ({
  page,
}) => {
  const problems = watchForProblems(page);
  await signInAs(page, 'client');
  await expect(page.getByRole('heading', { name: /Your day/ })).toBeVisible();
  for (const path of CLIENT_PAGES) {
    await page.goto(path);
    await expectHealthyLayout(page, path);
  }
  expect(problems).toEqual([]);
  const res = await page.goto('/admin');
  expect(res?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('navigation fits the screen: sidebar on desktop, five-tab bar on phones', async ({ page, isMobile }) => {
  await signInAs(page, 'admin');
  const sidebar = page.locator('.side');
  const tabbar = page.locator('.tabbar');
  if (isMobile) {
    await expect(sidebar).toBeHidden();
    await expect(tabbar).toBeVisible();
    await expect(tabbar.getByRole('link')).toHaveCount(5);
    await tabbar.getByRole('link', { name: 'More' }).click();
    await expect(page.getByRole('link', { name: 'Payments' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Analytics' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Settings', exact: true })).toBeVisible();
    // Tap targets are comfortably large.
    const box = await tabbar.getByRole('link', { name: 'Inquiries' }).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  } else {
    await expect(sidebar).toBeVisible();
    await expect(tabbar).toBeHidden();
    await expect(sidebar.getByRole('link')).toHaveCount(9); // brand + eight sections
  }
});

test('phone: slide the glass lens along the tab bar to switch section', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone-only control');
  await signInAs(page, 'admin');
  const bar = page.locator('.tabbar');
  const from = await bar.getByRole('link', { name: 'Dashboard' }).boundingBox();
  const to = await bar.getByRole('link', { name: 'Local' }).boundingBox();
  if (!from || !to) throw new Error('tab bar not laid out');
  const y = from.y + from.height / 2;
  await page.mouse.move(from.x + from.width / 2, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + from.width / 2 + ((to.x - from.x) * i) / 8, y);
  await expect(bar).toHaveClass(/dragging/);
  await page.mouse.up();
  await page.waitForURL('**/admin/brides/local');
  // A long-press never selects the tab labels.
  const select = await bar
    .getByRole('link', { name: 'Local' })
    .evaluate((e) => getComputedStyle(e).webkitUserSelect || getComputedStyle(e).userSelect);
  expect(select).toBe('none');
});

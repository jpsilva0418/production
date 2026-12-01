import { expect, type Page } from '@playwright/test';

export const PREVIEW_KEY = process.env.PREVIEW_KEY || 'e2e-preview-key';

/** Opens the preview with the reviewer key and signs in as one of the two sample personas. */
export async function signInAs(page: Page, who: 'admin' | 'client') {
  // The reviewer key is remembered in a cookie; the persona buttons then sign in.
  await page.goto(`/preview?key=${encodeURIComponent(PREVIEW_KEY)}`);
  if (new URL(page.url()).pathname === '/login') {
    await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
    await page.getByRole('button', { name: who === 'admin' ? 'Leti · Admin' : 'Bride · Client' }).click();
  } else {
    // Already signed in as someone: switch persona the way the in-app switcher does.
    const res = await page.request.post('/preview/sign-in', { form: { as: who } });
    expect(res.ok()).toBe(true);
    await page.goto(who === 'admin' ? '/admin' : '/my');
  }
  await page.waitForURL(who === 'admin' ? '**/admin' : '**/my');
}

/** Restores the original sample data (local runs only — never used against a deployment). */
export async function resetSample(page: Page) {
  await signInAs(page, 'admin');
  const status = await page.evaluate(async () => {
    const body = new URLSearchParams({ _csrf: document.body.dataset.csrf ?? '' });
    const res = await fetch('/preview/reset', { method: 'POST', body, credentials: 'same-origin' });
    return res.status;
  });
  expect(status).toBe(200);
}

/** Collects console errors, page errors and failed requests for the life of the page. */
export function watchForProblems(page: Page) {
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
  return problems;
}

/** No sideways scrolling, and every image actually loaded. */
export async function expectHealthyLayout(page: Page, label: string) {
  await page.waitForLoadState('networkidle');
  const { overflow, broken } = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    broken: [...document.images].filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src),
  }));
  expect(overflow, `${label}: horizontal overflow`).toBeLessThanOrEqual(0);
  expect(broken, `${label}: broken images`).toEqual([]);
}

// The Leti Silva Academy in a real browser: the student's side and Leti's studio,
// at desktop and phone sizes, with the CSP on (any violation shows up as a console error).
import { expect, type Page, test } from '@playwright/test';
import { expectHealthyLayout, resetSample, watchForProblems } from './helpers';

const SHOTS = process.env.ACADEMY_SHOTS || '';
const shot = async (page: Page, name: string, project: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/academy-${project}-${name}.png`, fullPage: true });
};

async function asStudent(page: Page) {
  const res = await page.request.post('/preview/sign-in', { form: { as: 'student' } });
  expect(res.ok()).toBe(true);
  await page.goto('/learn');
}

test.beforeEach(async ({ page }) => {
  await resetSample(page);
});

test('a student learns: modules, to-do, FAQ, a question and a check-in', async ({ page }, info) => {
  await asStudent(page);
  const problems = watchForProblems(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Hello Sofia' })).toBeVisible();
  await expect(page.locator('.ac-card')).toHaveCount(5);
  await expect(page.locator('.ac-res')).toHaveCount(3);
  // Leti's colours reach the thumbnails without inline styles.
  const bg = await page
    .locator('.ac-swatch')
    .first()
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).toBe('rgb(199, 179, 154)');
  await expectHealthyLayout(page, 'learn home');
  await shot(page, 'home', info.project.name);

  // The first course is finished; open the second.
  await expect(page.locator('.ac-card').first().getByText('✓ Finished')).toBeVisible();
  await page.locator('.ac-card').nth(1).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sample · The Bridal Masterclass' }),
  ).toBeVisible();
  await expect(page.getByText('Video coming soon')).toBeVisible();
  await page.getByRole('button', { name: 'Mark as finished' }).click();
  await expect(page.getByRole('button', { name: /Finished — mark as not done/ })).toBeVisible();
  await page.locator('textarea[name=body]').fill('Which primer do you use for oily skin?');
  await page.getByRole('button', { name: /Post/ }).click();
  await expect(page.getByText('Which primer do you use for oily skin?')).toBeVisible();
  await shot(page, 'module', info.project.name);

  // To-do: a tick saves instantly and survives a reload.
  await page.goto('/learn/todo');
  const first = page.locator('[data-todo] input[type=checkbox]').first();
  const saved = page.waitForResponse(
    (r) => r.url().includes('/learn/todo/') && r.request().method() === 'POST',
  );
  await first.check();
  expect((await saved).status()).toBe(200);
  await expect(page.locator('.ac-todo-head .muted').first()).toHaveText('1 of 3 done');
  await page.reload();
  await expect(page.locator('[data-todo] input[type=checkbox]').first()).toBeChecked();
  await expectHealthyLayout(page, 'to-do');
  await shot(page, 'todo', info.project.name);

  // Ask Leticia: the FAQ filters as she types, and her question appears in the thread.
  await page.goto('/learn/ask');
  const items = page.locator('[data-faq-item]');
  const total = await items.count();
  await page.locator('[data-faq-search]').fill('zzzz-no-match');
  await expect(page.locator('[data-faq-item]:visible')).toHaveCount(0);
  await page.locator('[data-faq-search]').fill('');
  await expect(page.locator('[data-faq-item]:visible')).toHaveCount(total);
  await page.locator('.m-compose textarea').fill('Can I share a reel for feedback?');
  await page.locator('.m-send').click();
  await expect(
    page.locator('[data-thread-screen]').getByText('Can I share a reel for feedback?'),
  ).toBeVisible();
  // (The thread polls for new messages, so the network never goes idle here.)
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'ask: horizontal overflow').toBeLessThanOrEqual(0);
  await shot(page, 'ask', info.project.name);

  // Check-in.
  await page.goto('/learn/checkins/new');
  await page.locator('textarea').first().fill('Booked two brides this fortnight.');
  await page.getByRole('button', { name: /Send|Submit/ }).click();
  await expect(page.getByText('With Leticia').first()).toBeVisible();
  await shot(page, 'checkins', info.project.name);

  // Bridal pages are not hers.
  const bridal = await page.request.get('/my');
  expect(bridal.status()).toBe(404);
  expect(problems.filter((p) => !p.includes('/my'))).toEqual([]);
});

test('Leti runs the Academy: dashboard, people, profile, content, setup, analytics', async ({
  page,
}, info) => {
  const problems = watchForProblems(page);
  await page.goto('/admin');
  await page.locator('.space-switch').getByRole('link', { name: 'Academy' }).click();
  await expect(page).toHaveURL(/\/academy$/);
  await expect(page.locator('.stat').first()).toContainText('Active subscribers');
  await expectHealthyLayout(page, 'academy dashboard');
  await shot(page, 'dashboard', info.project.name);

  // People: stage chips and search.
  await page.goto('/academy/people');
  await expect(page.locator('.ac-people .row')).toHaveCount(3);
  await page.getByRole('link', { name: 'Leads', exact: true }).click();
  await expect(page.locator('.ac-people .row')).toHaveCount(2);
  await page.locator('input[name=q]').fill('lena');
  await page.locator('input[name=q]').press('Enter');
  await expect(page.locator('.ac-people .row')).toHaveCount(1);
  await shot(page, 'people', info.project.name);

  // Profile: note, one-off email, then grant access.
  await page.locator('.ac-people .row a').first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lena Lead' })).toBeVisible();
  await page.locator('#notes textarea').fill('Met at the Boston bridal show.');
  await page.getByRole('button', { name: 'Add note' }).click();
  await expect(page.getByText('Met at the Boston bridal show.')).toBeVisible();
  await page.locator('input[name=subject]').fill('Lovely to meet you');
  await page.locator('textarea[name=body]').last().fill('Here is a little more about the Academy.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.locator('#timeline').getByText('Email: Lovely to meet you')).toBeVisible();
  await page.getByRole('button', { name: /Grant access/ }).click();
  await expect(page.locator('#timeline').getByText('Access granted', { exact: true })).toBeVisible();
  await expectHealthyLayout(page, 'profile');
  await shot(page, 'profile', info.project.name);

  // Content: create a draft course and see the studio editor.
  await page.goto('/academy/content');
  await page.locator('.ac-new input[name=title]').fill('Editorial Glam');
  await page.locator('.ac-new').getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Editorial Glam' })).toBeVisible();
  await expect(page.getByText('No video yet')).toBeVisible();
  await expectHealthyLayout(page, 'content editor');
  await shot(page, 'content', info.project.name);

  for (const [path, name] of [
    ['/academy/setup', 'setup'],
    ['/academy/inbox', 'inbox'],
    ['/academy/analytics', 'analytics'],
  ] as const) {
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    await expectHealthyLayout(page, name);
    await shot(page, name, info.project.name);
  }
  expect(problems).toEqual([]);
});

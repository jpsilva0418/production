import { expect, test } from '@playwright/test';
import { signInAs } from './helpers';

// Speed budget. Every screen reports how many database round trips it needed (the
// Server-Timing header). Round trips are what make a page feel slow on a real network,
// so this walks every link each persona can reach and fails if any page needs too many.
const BUDGET = 8;

async function crawl(page: import('@playwright/test').Page, start: string) {
  const seen = new Map<string, number>();
  const queue = [start];
  while (queue.length && seen.size < 150) {
    const path = queue.shift() as string;
    if (seen.has(path)) continue;
    const res = await page.request.get(path, { maxRedirects: 0 });
    const type = res.headers()['content-type'] ?? '';
    const trips = Number(/(\d+) trips/.exec(res.headers()['server-timing'] ?? '')?.[1] ?? 0);
    seen.set(path, trips);
    expect(res.status(), path).toBeLessThan(400);
    if (!type.includes('text/html') || res.status() !== 200) continue;
    const body = await res.text();
    for (const m of body.matchAll(/href="(\/[^"#]*)/g)) {
      const href = (m[1] as string).replaceAll('&amp;', '&');
      if (/^\/(css|js|fonts|img|sample|favicon|preview|logout|sign-out)/.test(href)) continue;
      if (/\/export|\/download/.test(href)) continue;
      if (!seen.has(href)) queue.push(href);
    }
  }
  return seen;
}

for (const who of ['admin', 'client'] as const) {
  test(`${who}: every screen stays inside the database budget`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop' || Boolean(process.env.PORTAL_BASE_URL), 'local, once');
    await signInAs(page, who);
    const seen = await crawl(page, who === 'admin' ? '/admin' : '/my');
    const rows = [...seen].sort((a, b) => b[1] - a[1]);
    console.log(rows.map(([p, n]) => `${n}  ${p}`).join('\n'));
    expect(seen.size).toBeGreaterThan(who === 'admin' ? 20 : 4);
    const over = rows.filter(([, n]) => n > BUDGET);
    expect(over, 'pages over budget').toEqual([]);
  });
}

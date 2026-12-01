import { describe, expect, it } from 'vitest';
import type { Wedding } from '../src/model';
import { matchesSearch } from '../src/routes/admin';
import { Agent, adminAgent, createWedding, db, freshState, inviteAndAccept, jpeg } from './helpers';

freshState();

async function fourBrides() {
  const admin = await adminAgent();
  const olivia = await createWedding(admin, 'local', 'Olivia Bennett', 'olivia@example.com', {
    wedding_date: '2027-06-20',
    venue: 'The Gardens at Elm Bank',
    location: 'Wellesley, MA',
    collection: 'Signature Bridal',
  });
  const emma = await createWedding(admin, 'local', 'Emma Hart', 'emma@example.com', {
    wedding_date: '2027-08-14',
    location: 'Groton, MA',
    collection: 'Luxe Bride',
  });
  const sofia = await createWedding(admin, 'destination', 'Sofia Ruiz', 'sofia@example.com', {
    wedding_date: '2027-09-18',
    location: 'Tuscany, Italy',
    collection: 'Custom quote',
  });
  const maya = await createWedding(admin, 'destination', 'Maya Chen', 'maya@example.com', {
    wedding_date: '2027-10-02',
    location: 'Algarve, Portugal',
    collection: 'Custom quote',
  });
  return { admin, olivia, emma, sofia, maya };
}

const names = (html: string) =>
  ['Olivia Bennett', 'Emma Hart', 'Sofia Ruiz', 'Maya Chen'].filter((n) =>
    html.includes(`<p class="bride-name">${n}</p>`),
  );

describe('Local and Destination lists', () => {
  it('each show only their own category', async () => {
    const { admin } = await fourBrides();
    expect(names(await (await admin.get('/admin/brides/local')).text())).toEqual([
      'Olivia Bennett',
      'Emma Hart',
    ]);
    expect(names(await (await admin.get('/admin/brides/destination')).text())).toEqual([
      'Sofia Ruiz',
      'Maya Chen',
    ]);
    expect((await admin.get('/admin/brides/everything')).status).toBe(404);
  });

  it('search by name, email, date, venue, location and collection — inside the active section only', async () => {
    const { admin } = await fourBrides();
    const search = async (cat: string, q: string) =>
      names(await (await admin.get(`/admin/brides/${cat}?q=${encodeURIComponent(q)}`)).text());
    expect(await search('local', 'olivia')).toEqual(['Olivia Bennett']);
    expect(await search('local', 'emma@example.com')).toEqual(['Emma Hart']);
    expect(await search('local', 'elm bank')).toEqual(['Olivia Bennett']);
    expect(await search('local', 'June 20')).toEqual(['Olivia Bennett']);
    expect(await search('local', '2027-08')).toEqual(['Emma Hart']);
    expect(await search('local', 'luxe')).toEqual(['Emma Hart']);
    expect(await search('destination', 'portugal')).toEqual(['Maya Chen']);
    expect(await search('destination', 'custom')).toEqual(['Sofia Ruiz', 'Maya Chen']);
    // A destination bride is never found from the Local section, and vice versa.
    expect(await search('local', 'sofia')).toEqual([]);
    expect(await search('local', 'tuscany')).toEqual([]);
    expect(await search('destination', 'olivia')).toEqual([]);
    expect(await (await admin.get('/admin/brides/local?q=sofia')).text()).toContain('No match');
    // SQL metacharacters are just text.
    expect(await search('local', `' OR 1=1 --`)).toEqual([]);
    expect(await search('local', '%')).toEqual([]);
  });

  it('the dropdown lists only the active section, and live search returns just the results', async () => {
    const { admin, olivia, sofia } = await fourBrides();
    const page = await (await admin.get('/admin/brides/local')).text();
    expect(page).toContain(`<option value="/admin/weddings/${olivia}/wedding">Olivia Bennett</option>`);
    expect(page).not.toContain(sofia);
    const partial = await (await admin.get('/admin/brides/destination?q=sofia&partial=1')).text();
    expect(partial).toContain('id="results"');
    expect(partial).not.toContain('class="side"');
    expect(names(partial)).toEqual(['Sofia Ruiz']);
  });

  it('show clear empty states', async () => {
    const admin = await adminAgent();
    expect(await (await admin.get('/admin/brides/destination')).text()).toContain(
      'No destination weddings yet',
    );
  });

  it('matchesSearch needs every term', () => {
    const w = {
      bride_name: 'Olivia Bennett',
      bride_email: 'o@example.com',
      wedding_date: '2027-06-20',
      venue: 'Elm Bank',
      location: 'Wellesley, MA',
      collection: 'Signature Bridal',
    } as Wedding;
    expect(matchesSearch(w, 'olivia wellesley')).toBe(true);
    expect(matchesSearch(w, 'olivia groton')).toBe(false);
    expect(matchesSearch(w, 'JUNE 2027')).toBe(true);
  });
});

describe('weddings', () => {
  it('validate input and never auto-reject or auto-price', async () => {
    const admin = await adminAgent();
    const bad = await admin.post('/admin/brides/local/new', {
      category: 'local',
      bride_name: '',
      bride_email: 'nope',
      party_size: '500',
      quote: 'lots',
      wedding_date: '2027-02-31x',
    });
    expect(bad.status).toBe(422);
    expect(await db().first('SELECT 1 AS x FROM weddings')).toBeNull();
    // A bride-only Luxe booking with no quote is accepted as-is: Leti reviews every wedding herself.
    const id = await createWedding(admin, 'local', 'Solo Bride', 'solo@example.com', {
      collection: 'Luxe Bride',
      party_size: '1',
    });
    const w = await db().first<{ quote_cents: number | null; stage: string; date_reserved: number }>(
      'SELECT quote_cents, stage, date_reserved FROM weddings WHERE id = ?',
      id,
    );
    expect(w).toEqual({ quote_cents: null, stage: 'inquiry', date_reserved: 0 });
  });

  it('change category without moving or losing anything', async () => {
    const { admin, olivia } = await fourBrides();
    await admin.upload(`/admin/weddings/${olivia}/files?name=look.jpg&visible=1`, jpeg(), 'image/jpeg');
    await admin.post(`/admin/weddings/${olivia}/charges`, { kind: 'retainer', amount: '337.50' });
    const bride = await inviteAndAccept(admin, olivia, 'olivia@example.com');
    const res = await admin.post(`/admin/weddings/${olivia}/edit`, {
      category: 'destination',
      bride_name: 'Olivia Bennett',
      bride_email: 'olivia@example.com',
      party_size: '5',
      wedding_date: '2027-06-20',
      stage: 'proposal',
      status: 'active',
      quote: '1,350',
    });
    expect(res.status).toBe(303);
    expect(names(await (await admin.get('/admin/brides/local')).text())).toEqual(['Emma Hart']);
    expect(names(await (await admin.get('/admin/brides/destination')).text())).toContain('Olivia Bennett');
    const counts = await db().first(
      'SELECT (SELECT COUNT(*) FROM weddings) AS w, (SELECT COUNT(*) FROM files WHERE wedding_id = ?1) AS f, (SELECT COUNT(*) FROM charges WHERE wedding_id = ?1) AS c',
      olivia,
    );
    expect(counts).toEqual({ w: 4, f: 1, c: 1 });
    expect(await db().first('SELECT quote_cents, party_size FROM weddings WHERE id = ?', olivia)).toEqual({
      quote_cents: 135000,
      party_size: 5,
    });
    expect((await bride.get('/my')).status).toBe(200);
  });

  it('changing a bride’s email signs her out and kills outstanding links', async () => {
    const { admin, olivia } = await fourBrides();
    const bride = await inviteAndAccept(admin, olivia, 'olivia@example.com');
    await admin.post(`/admin/weddings/${olivia}/edit`, {
      category: 'local',
      bride_name: 'Olivia Bennett',
      bride_email: 'olivia.new@example.com',
      party_size: '1',
      stage: 'inquiry',
      status: 'active',
    });
    expect((await bride.get('/my')).status).toBe(303);
    expect(await db().first(`SELECT email FROM users WHERE role = 'client'`)).toEqual({
      email: 'olivia.new@example.com',
    });
  });
});

describe('private files', () => {
  it('round-trip byte-for-byte through authenticated routes only', async () => {
    const { admin, olivia } = await fourBrides();
    const bytes = jpeg(5000);
    const up = await admin.upload(
      `/admin/weddings/${olivia}/files?name=First%20look.jpg`,
      bytes,
      'image/jpeg',
    );
    expect(up.status).toBe(200);
    const { id } = (await up.json()) as { id: string };
    const row = await db().first<{
      title: string;
      client_visible: number;
      kind: string;
      storage_key: string;
    }>('SELECT title, client_visible, kind, storage_key FROM files WHERE id = ?', id);
    expect(row).toMatchObject({ title: 'First look', client_visible: 0, kind: 'photo' });

    const got = await admin.get(`/admin/files/${id}`);
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe('image/jpeg');
    expect(got.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(new Uint8Array(bytes));

    const part = await admin.fetch(`/admin/files/${id}`, { headers: { range: 'bytes=10-19' } });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe('bytes 10-19/5000');
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(new Uint8Array(bytes.slice(10, 20)));

    // The storage key is never a public address.
    expect((await admin.get(`/${row?.storage_key}`)).status).toBe(404);
    expect((await admin.get(`/files/${id}`)).status).toBe(404);
  });

  it('reject disguised, unsupported and oversized uploads', async () => {
    const { admin, olivia } = await fourBrides();
    const html = new TextEncoder().encode('<html><script>alert(1)</script></html>').buffer as ArrayBuffer;
    const url = `/admin/weddings/${olivia}/files?name=x`;
    expect((await admin.upload(url, html, 'text/html')).status).toBe(415);
    expect((await admin.upload(url, html, 'image/svg+xml')).status).toBe(415);
    expect((await admin.upload(url, html, 'image/jpeg')).status).toBe(415); // claims JPEG, is not
    expect((await admin.upload(url, jpeg(), 'application/pdf')).status).toBe(415);
    const tooBig = await admin.fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'image/jpeg',
        'content-length': String(16 * 1024 * 1024),
        'x-csrf-token': await admin.csrf(),
      },
      body: jpeg(),
    });
    expect(tooBig.status).toBe(413);
    expect(
      (
        await admin.fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'image/jpeg', 'content-length': '2048' },
          body: jpeg(),
        })
      ).status,
    ).toBe(403); // no CSRF token
    expect(await db().first('SELECT 1 AS x FROM files')).toBeNull();
  });

  it('links must be https', async () => {
    const { admin, olivia } = await fourBrides();
    for (const url of ['javascript:alert(1)', 'http://example.com', 'not a url']) {
      await admin.post(`/admin/weddings/${olivia}/links`, { title: 'x', url });
    }
    expect(await db().first('SELECT 1 AS x FROM files')).toBeNull();
    await admin.post(`/admin/weddings/${olivia}/links`, {
      title: 'Pinterest board',
      url: 'https://example.com/board',
      visible: '1',
    });
    expect(await db().first('SELECT kind, url, client_visible FROM files')).toEqual({
      kind: 'link',
      url: 'https://example.com/board',
      client_visible: 1,
    });
  });

  it('text typed by anyone is escaped, never rendered as markup', async () => {
    const admin = await adminAgent();
    const id = await createWedding(admin, 'local', '<script>alert(1)</script>', 'x@example.com', {
      venue: '"><img src=x onerror=alert(1)>',
    });
    const page = await (await admin.get(`/admin/weddings/${id}/wedding`)).text();
    expect(page).not.toContain('<script>alert(1)</script>');
    expect(page).not.toContain('<img src=x');
    expect(page).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });
});

describe('workspace pages', () => {
  it('all render for Leti with real figures', async () => {
    const { admin, olivia } = await fourBrides();
    await admin.post(`/admin/weddings/${olivia}/charges`, { kind: 'retainer', amount: '337.50' });
    const charge = await db().first<{ id: string }>('SELECT id FROM charges');
    await admin.post(`/admin/weddings/${olivia}/receipts`, {
      amount: '337.50',
      received_on: '2026-10-28',
      method: 'Venmo',
      charge_id: charge?.id ?? '',
    });
    const dash = await (await admin.get('/admin')).text();
    expect(dash).toContain('$337.50');
    expect(dash).toContain('Every bride.');
    for (const path of [
      '/admin/more',
      '/admin/payments',
      '/admin/analytics',
      '/admin/settings',
      `/admin/weddings/${olivia}/inspiration`,
      `/admin/weddings/${olivia}/agreement`,
      `/admin/weddings/${olivia}/payments`,
      `/admin/weddings/${olivia}/edit`,
    ]) {
      expect((await admin.get(path)).status, path).toBe(200);
    }
    expect((await admin.get(`/admin/weddings/${olivia}/nonsense`)).status).toBe(404);
    expect((await admin.get('/admin/weddings/00000000-0000-0000-0000-000000000000/wedding')).status).toBe(
      404,
    );
    const exported = (await (await admin.get('/admin/export')).json()) as {
      weddings: unknown[];
      receipts: unknown[];
    };
    expect(exported.weddings.length).toBe(4);
    expect(exported.receipts.length).toBe(1);
  });
});

describe('calendar feed', () => {
  it('lists booked weddings for Leti only, through her private link, without private details', async () => {
    const admin = await adminAgent();
    const page = await (await admin.get('/admin/settings')).text();
    const link = /\/calendar\/([\w-]+)\.ics/.exec(page)?.[0] ?? '';
    expect(link).toMatch(/^\/calendar\//);
    expect(page).toContain('webcal://');
    const w = await createWedding(admin, 'local', 'Olivia Bennett', 'olivia@bride.test', {
      wedding_date: '2099-06-20',
    });
    await db().run(
      `UPDATE weddings SET venue = 'The Barn', ready_by = '11:30 AM', private_notes = 'SECRET', phone = '555-0100' WHERE id = ?`,
      w,
    );
    const res = await new Agent().get(link);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/calendar');
    const ics = await res.text();
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART;VALUE=DATE:20990620');
    expect(ics).toContain('SUMMARY:Wedding · Olivia B. · ready by 11:30 AM');
    for (const hidden of ['Bennett', 'SECRET', '555-0100', '@'])
      expect(ics.replace(/UID:[^\r]+/g, '')).not.toContain(hidden);
    // Wrong link: nothing. New link: the old one stops working.
    expect((await new Agent().get('/calendar/not-the-real-link-0123456789abcdef.ics')).status).toBe(404);
    expect((await admin.post('/admin/settings/calendar/reset', {})).status).toBe(303);
    expect((await new Agent().get(link)).status).toBe(404);
  });
});

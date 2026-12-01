import { describe, expect, it } from 'vitest';
import { adminAgent, createWedding, freshState, inviteAndAccept } from './helpers';

freshState();

describe('private notes and products', () => {
  it('notes stay with Leti; products reach only that bride', async () => {
    const admin = await adminAgent();
    const olivia = await createWedding(admin, 'local', 'Olivia Bennett', 'olivia@bride.test');
    const maya = await createWedding(admin, 'local', 'Maya Chen', 'maya@bride.test');
    const o = await inviteAndAccept(admin, olivia, 'olivia@bride.test');
    const m = await inviteAndAccept(admin, maya, 'maya@bride.test');

    await admin.post(`/admin/weddings/${olivia}/notes`, { body: 'SECRET-NOTE sensitive skin' });
    await admin.post(`/admin/weddings/${olivia}/products`, {
      title: 'Bridal skin prep kit',
      url: 'shopmy.us/collections/12345',
      note: 'Start two weeks before',
    });
    const leti = await (await admin.get(`/admin/weddings/${olivia}/wedding`)).text();
    expect(leti).toContain('SECRET-NOTE sensitive skin');
    expect(leti).toContain('Bridal skin prep kit');

    const herPage = await (await o.get('/my')).text();
    expect(herPage).toContain('Bridal skin prep kit');
    expect(herPage).toContain('https://shopmy.us/collections/12345');
    expect(herPage).not.toContain('SECRET-NOTE');
    const other = await (await m.get('/my')).text();
    expect(other).not.toContain('Bridal skin prep kit');
    // Brides can never write notes or products.
    expect((await o.post(`/admin/weddings/${olivia}/notes`, { body: 'x' })).status).toBe(404);
    expect(
      (await o.post(`/admin/weddings/${olivia}/products`, { title: 'x', url: 'https://x.test' })).status,
    ).toBe(404);
  });
});

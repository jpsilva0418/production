import { describe, expect, it } from 'vitest';
import { adminAgent, createWedding, db, freshState, signIn } from './helpers';

freshState();

describe('wedding-day timeline', () => {
  it('bride gives key times; Leti builds and sends the chart; bride adds names only', async () => {
    const admin = await adminAgent();
    const w = await createWedding(admin, 'local', 'Yvonne Ross', 'yvonne@bride.test');
    await admin.post(`/admin/weddings/${w}/send-link`, {});
    const bride = await signIn('yvonne@bride.test');
    // Before Leti sends it: key times only.
    let page = await (await bride.get('/my/timeline')).text();
    expect(page).toContain('Ceremony time');
    expect(page).not.toContain('Who’s in each slot');
    await bride.post('/my/timeline', {
      ceremony_time: '4:00 PM',
      photos_ready_time: '1:30 PM',
      venue_access_time: '9:00 AM',
    });
    await new Promise((r) => setTimeout(r, 80));
    expect(
      await db().first(`SELECT 1 AS x FROM notifications WHERE kind = 'timeline_updated'`),
    ).not.toBeNull();
    // Leti: sees her times, builds the chart with a second artist, sends it.
    expect(await (await admin.get(`/admin/weddings/${w}/timeline`)).text()).toContain('value="4:00 PM"');
    await admin.post(`/admin/weddings/${w}/timeline`, {
      ceremony_time: '4:00 PM',
      artist_0: 'Leticia',
      role_0: 'Makeup',
      new_artist: 'Julia',
      new_role: 'Makeup',
      time_0: '6:45 AM',
      cell_0_0: 'Arrive / set up',
      time_1: '7:00 AM',
      send: '1',
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(await db().first(`SELECT 1 AS x FROM notifications WHERE kind = 'timeline_ready'`)).not.toBeNull();
    page = await (await bride.get('/my/timeline')).text();
    expect(page).toContain('Julia (Makeup)');
    // Bride adds names; her attempts to change times or artists are ignored.
    await bride.post('/my/timeline', {
      ceremony_time: '4:00 PM',
      cell_1_0: 'Destiny',
      cell_1_1: 'Darleen',
      cell_0_0: 'Arrive / set up',
      time_0: '5:00 AM',
      new_artist: 'Someone',
    });
    const t = JSON.parse(
      (await db().first<{ t: string }>('SELECT timeline AS t FROM weddings WHERE id = ?', w))?.t ?? '{}',
    );
    expect(t.artists.map((a: { name: string }) => a.name)).toEqual(['Leticia', 'Julia']);
    expect(t.rows[0].time).toBe('6:45 AM');
    expect(t.rows[1].cells).toEqual(['Destiny', 'Darleen']);
    for (const r of [admin.get(`/admin/weddings/${w}/timeline.pdf`), bride.get('/my/timeline.pdf')])
      expect((await r).headers.get('content-type')).toBe('application/pdf');
    // Leti marks it complete; her home card says so.
    await admin.post(`/admin/weddings/${w}/timeline`, { send: 'complete' });
    expect(await (await bride.get('/my')).text()).toContain('makeup timeline is complete');
  });
});

// Private calendar feed: every booked wedding on Leti's iPhone (or Google) calendar.
//
// Calendar apps cannot sign in, so the feed is reached by a long random link that only
// Leti can see (Settings) and can replace at any time, which cuts off the old one. To
// keep exposure small the feed carries only what she needs on the day — first name and
// last initial, venue, getting-ready location, ready-by time, party size — never email
// addresses, phone numbers, prices, notes or anything the bride shared privately.
import { randomToken, safeEqual } from '../crypto';
import type { Db } from '../db';
import { type AuthedCtx, type Ctx, notFound, type Router, redirect } from '../http';
import { audit, getSetting, setSetting } from '../model';

const KEY = 'calendar_token';

interface Row {
  id: string;
  bride_name: string;
  wedding_date: string;
  ready_by: string;
  venue: string;
  location: string;
  getting_ready: string;
  party_size: number;
  category: string;
  date_reserved: number;
  updated_at: string;
}

const shortName = (n: string) => {
  const [first = '', ...rest] = n.trim().split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${last[0]?.toUpperCase()}.` : first;
};

/** RFC 5545 text escaping and 75-octet line folding. */
const esc = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, ';').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  let len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
      len = 0;
    }
    cur += ch;
    len += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}
const stamp = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d+/, '');
const day = (d: string) => d.replace(/-/g, '');
const nextDay = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10).replace(/-/g, '');
};

export async function buildFeed(db: Db, origin: string): Promise<string> {
  const rows = await db.all<Row>(
    `SELECT id, bride_name, wedding_date, ready_by, venue, location, getting_ready, party_size, category,
            date_reserved, updated_at
       FROM weddings
      WHERE status = 'active' AND wedding_date IS NOT NULL AND wedding_date >= date('now', '-60 days')
      ORDER BY wedding_date`,
  );
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Leti Silva Beauty//The Bridal Atelier//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Bridal Atelier · Weddings',
    'X-WR-TIMEZONE:America/New_York',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];
  for (const w of rows) {
    const where = [w.venue, w.location].filter(Boolean).join(', ');
    const details = [
      w.ready_by && `Ready by: ${w.ready_by}`,
      w.getting_ready && `Getting ready: ${w.getting_ready}`,
      w.venue && `Venue: ${w.venue}`,
      `Party: ${w.party_size} ${w.party_size === 1 ? 'person' : 'people'}`,
      `${w.category === 'destination' ? 'Destination' : 'Local'} wedding${w.date_reserved ? ' · date reserved' : ''}`,
      `Open in portal: ${origin}/admin/weddings/${w.id}/wedding`,
    ].filter(Boolean) as string[];
    lines.push(
      'BEGIN:VEVENT',
      `UID:wedding-${w.id}@portal.letisilvabeauty.com`,
      `DTSTAMP:${stamp(w.updated_at)}`,
      `LAST-MODIFIED:${stamp(w.updated_at)}`,
      `DTSTART;VALUE=DATE:${day(w.wedding_date)}`,
      `DTEND;VALUE=DATE:${nextDay(w.wedding_date)}`,
      `SUMMARY:${esc(`Wedding · ${shortName(w.bride_name)}${w.ready_by ? ` · ready by ${w.ready_by}` : ''}`)}`,
      ...(w.getting_ready || where ? [`LOCATION:${esc(w.getting_ready || where)}`] : []),
      `DESCRIPTION:${esc(details.join('\n'))}`,
      `URL:${origin}/admin/weddings/${w.id}/wedding`,
      'TRANSP:OPAQUE',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${esc(`Wedding tomorrow · ${shortName(w.bride_name)}`)}`,
      'TRIGGER:-PT6H',
      'END:VALARM',
      'END:VEVENT',
    );
  }
  // Bridal previews (trials) Leti scheduled on a bride's profile.
  const previews = await db.all<{
    id: string;
    bride_name: string;
    preview_date: string;
    preview_time: string;
    updated_at: string;
  }>(
    `SELECT id, bride_name, preview_date, preview_time, updated_at FROM weddings
      WHERE status = 'active' AND preview_date IS NOT NULL AND preview_date >= date('now', '-60 days')`,
  );
  for (const p of previews)
    lines.push(
      'BEGIN:VEVENT',
      `UID:preview-${p.id}@portal.letisilvabeauty.com`,
      `DTSTAMP:${stamp(p.updated_at)}`,
      `LAST-MODIFIED:${stamp(p.updated_at)}`,
      `DTSTART;VALUE=DATE:${day(p.preview_date)}`,
      `DTEND;VALUE=DATE:${nextDay(p.preview_date)}`,
      `SUMMARY:${esc(`Bridal preview · ${shortName(p.bride_name)}${p.preview_time ? ` · ${p.preview_time}` : ''}`)}`,
      `DESCRIPTION:${esc(`Open in portal: ${origin}/admin/weddings/${p.id}/wedding`)}`,
      `URL:${origin}/admin/weddings/${p.id}/wedding`,
      'TRANSP:OPAQUE',
      'END:VEVENT',
    );
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

export async function calendarToken(db: Db): Promise<string> {
  const t = await getSetting(db, KEY);
  if (t) return t;
  const fresh = randomToken(32);
  await setSetting(db, KEY, fresh);
  return fresh;
}

async function feed(ctx: Ctx) {
  const raw = (ctx.params.token ?? '').replace(/\.ics$/, '');
  const current = await getSetting(ctx.db, KEY);
  if (!current || raw.length < 30 || !(await safeEqual(raw, current))) return notFound();
  const origin = ctx.env.PUBLIC_ORIGIN || ctx.url.origin;
  return new Response(await buildFeed(ctx.db, origin), {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'inline; filename="bridal-atelier-weddings.ics"',
      'cache-control': 'private, max-age=300',
    },
  });
}

async function reset(ctx: AuthedCtx) {
  await setSetting(ctx.db, KEY, randomToken(32));
  await audit(ctx, 'calendar.reset');
  return redirect('/admin/settings?m=saved#calendar');
}

export function registerCalendar(r: Router) {
  r.get('/calendar/:token', 'public', feed);
  r.admin('POST', '/admin/settings/calendar/reset', reset);
}

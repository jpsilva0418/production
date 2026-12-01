// Wedding-day makeup timeline (owner request, 1 Dec 2026).
//
// The bride fills in her key times (ceremony, photographer's ready-by, venue access).
// Leti builds the grid — time slots down the side, one column per artist (herself and any
// other artists she adds) — and the bride may type names into the slots. Only Leti can
// change the structure (times, artists, rows). Both can download it as a PDF in the style
// of Leti's own timelines.
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { now } from '../db';
import { firstName, longDate } from '../format';
import { html } from '../html';
import { type AuthedCtx, field, notFound, page, type Router, redirect } from '../http';
import { csrfField, shell } from '../layout';
import { audit, getWedding, type Wedding, weddingForClient } from '../model';
import { notifyAdmins, notifyBride } from '../notify';
import { profilePage } from './admin';

const MAX_ROWS = 40;
const MAX_ARTISTS = 6;

export interface Timeline {
  artists: { name: string; role: string }[];
  rows: { time: string; cells: string[] }[];
  /** Leti has sent it to the bride (until then she sees only her key-times form). */
  sent?: boolean;
  /** Leti marked it final. */
  complete?: boolean;
}

export function readTimeline(w: Pick<Wedding, 'timeline'>): Timeline {
  try {
    const t = JSON.parse(w.timeline ?? '') as Timeline;
    if (Array.isArray(t.artists) && Array.isArray(t.rows)) return t;
  } catch {
    /* fall through to the starting template */
  }
  // A starting point like Leti's own: her column, a few slots to adjust.
  return {
    artists: [{ name: 'Leticia', role: 'Makeup' }],
    rows: ['Arrive / set up', '', '', '', 'Bride', 'Touch-ups / clean up / out'].map((c) => ({
      time: '',
      cells: [c],
    })),
  };
}

const clip = (s: string, n: number) => s.replace(/\s+/g, ' ').trim().slice(0, n);

/** Key times the bride (or Leti) fills in. */
function keyTimes(ctx: AuthedCtx, w: Wedding) {
  const f = (name: keyof Wedding, label: string, hint: string) =>
    html`<label class="field"><span>${label}</span><input name="${name}" value="${String(w[name] ?? '')}" maxlength="40" placeholder="${hint}" /></label>`;
  return html`<div class="form-grid">
      ${f('ceremony_time', 'Ceremony time', '4:00 PM')}
      ${f('photos_ready_time', 'Photographer needs everyone ready by', '1:30 PM')}
      ${f('venue_access_time', 'We can get into the venue at', '9:00 AM')}
    </div>
    <label class="field"><span>Anything else Leti should know (optional)</span><textarea name="timeline_notes" rows="2" maxlength="600">${w.timeline_notes}</textarea></label>
    ${csrfField(ctx)}`;
}

/** The grid. Leti edits everything; the bride edits only the names in the slots. */
function grid(t: Timeline, leti: boolean) {
  const cols = t.artists.length;
  return html`<div class="tl-wrap"><table class="table tl">
    <thead><tr><th>Time</th>${t.artists.map(
      (a, c) =>
        html`<th>${
          leti
            ? html`<input name="artist_${c}" value="${a.name}" maxlength="40" aria-label="Artist name" /><input name="role_${c}" value="${a.role}" maxlength="30" aria-label="Role" placeholder="Makeup / Hair" />
              ${cols > 1 ? html`<label class="check small"><input type="checkbox" name="remove_artist_${c}" value="1" /><span>Remove</span></label>` : ''}`
            : `${a.name}${a.role ? ` (${a.role})` : ''}`
        }</th>`,
    )}${leti ? html`<th><span class="sr">Remove row</span></th>` : ''}</tr></thead>
    <tbody>${t.rows.map(
      (r, i) => html`<tr>
        <td data-label="Time">${leti ? html`<input name="time_${i}" value="${r.time}" maxlength="20" placeholder="Time" aria-label="Time" />` : r.time}</td>
        ${t.artists.map(
          (a, c) =>
            html`<td data-label="${a.name}"><input name="cell_${i}_${c}" value="${r.cells[c] ?? ''}" maxlength="60" aria-label="${a.name} at ${r.time || `slot ${i + 1}`}" /></td>`,
        )}
        ${leti ? html`<td><label class="check small"><input type="checkbox" name="remove_row_${i}" value="1" /><span>Remove</span></label></td>` : ''}
      </tr>`,
    )}</tbody>
  </table></div>`;
}

function readGrid(ctx: AuthedCtx, old: Timeline, leti: boolean): Timeline {
  const artists = leti
    ? old.artists.map((a, c) => ({
        name: clip(field(ctx.form, `artist_${c}`, 40), 40) || a.name,
        role: clip(field(ctx.form, `role_${c}`, 30), 30),
        gone: field(ctx.form, `remove_artist_${c}`) === '1',
      }))
    : old.artists.map((a) => ({ ...a, gone: false }));
  const rows = old.rows
    .map((r, i) => ({
      time: leti ? clip(field(ctx.form, `time_${i}`, 20), 20) : r.time,
      cells: old.artists.map((_, c) =>
        // A slot not on the submitted form (e.g. not sent to her yet) keeps its value.
        ctx.form?.has(`cell_${i}_${c}`)
          ? clip(field(ctx.form, `cell_${i}_${c}`, 60), 60)
          : (r.cells[c] ?? ''),
      ),
      gone: leti && field(ctx.form, `remove_row_${i}`) === '1',
    }))
    .filter((r) => !r.gone);
  const keep = artists.map((a, c) => (a.gone ? -1 : c)).filter((c) => c >= 0);
  const out: Timeline = {
    artists: keep.map((c) => ({ name: artists[c]?.name ?? '', role: artists[c]?.role ?? '' })),
    rows: rows.map((r) => ({ time: r.time, cells: keep.map((c) => r.cells[c] ?? '') })),
    sent: old.sent || (leti && ['1', 'complete'].includes(field(ctx.form, 'send'))),
    complete: leti
      ? field(ctx.form, 'send') === 'complete' || (old.complete === true && field(ctx.form, 'reopen') !== '1')
      : old.complete === true,
  };
  if (leti) {
    const add = clip(field(ctx.form, 'new_artist', 40), 40);
    if (add && out.artists.length < MAX_ARTISTS) {
      out.artists.push({ name: add, role: clip(field(ctx.form, 'new_role', 30), 30) });
      for (const r of out.rows) r.cells.push('');
    }
    const more = Math.min(Number(field(ctx.form, 'add_rows', 2)) || 0, 10);
    for (let i = 0; i < more && out.rows.length < MAX_ROWS; i++)
      out.rows.push({ time: '', cells: out.artists.map(() => '') });
  }
  return out;
}

async function save(ctx: AuthedCtx, w: Wedding, leti: boolean) {
  const t = readGrid(ctx, readTimeline(w), leti);
  const v = {
    ceremony: clip(field(ctx.form, 'ceremony_time', 40), 40),
    photos: clip(field(ctx.form, 'photos_ready_time', 40), 40),
    venue: clip(field(ctx.form, 'venue_access_time', 40), 40),
    notes: field(ctx.form, 'timeline_notes', 600).trim(),
  };
  await ctx.db.run(
    `UPDATE weddings SET ceremony_time = ?, photos_ready_time = ?, venue_access_time = ?, timeline_notes = ?, timeline = ?, updated_at = ? WHERE id = ?`,
    v.ceremony,
    v.photos,
    v.venue,
    v.notes,
    JSON.stringify(t),
    now(),
    w.id,
  );
  await audit(ctx, 'timeline.save', { weddingId: w.id });
  const origin = ctx.env.PUBLIC_ORIGIN || ctx.url.origin;
  ctx.defer(
    leti
      ? field(ctx.form, 'send') === '1'
        ? notifyBride(ctx, origin, w.id, {
            kind: 'timeline_ready',
            title:
              field(ctx.form, 'send') === 'complete'
                ? 'Your makeup timeline is complete'
                : 'Your wedding-day timeline is ready',
            body: 'See your makeup timeline — you can add names to each time slot.',
            href: '/my/timeline',
          })
        : Promise.resolve()
      : notifyAdmins(ctx, origin, {
          kind: 'timeline_updated',
          title: `${w.bride_name} updated her wedding-day timeline`,
          body: [v.ceremony && `Ceremony ${v.ceremony}`, v.photos && `ready by ${v.photos}`]
            .filter(Boolean)
            .join(' · '),
          href: `/admin/weddings/${w.id}/timeline`,
          weddingId: w.id,
        }),
  );
  return redirect(`${leti ? `/admin/weddings/${w.id}/timeline` : '/my/timeline'}?m=saved`);
}

// ── Leti's tab ────────────────────────────────────────────────────────────────
export async function timelineTab(ctx: AuthedCtx, w: Wedding) {
  const t = readTimeline(w);
  const content = html`<section class="card">
      <div class="card-head"><div><p class="eyebrow">Wedding day</p><h2>Makeup timeline</h2></div>
        <a class="btn btn-line btn-sm" href="/admin/weddings/${w.id}/timeline.pdf" target="_blank" rel="noopener">Download PDF</a></div>
      <form method="post" action="/admin/weddings/${w.id}/timeline" class="stack">
        <p class="eyebrow">Her key times</p>
        ${keyTimes(ctx, w)}
        <p class="eyebrow gap">Timeline</p>
        ${grid(t, true)}
        <div class="form-grid">
          <label class="field"><span>Add another artist</span><input name="new_artist" maxlength="40" placeholder="e.g. Julia" /></label>
          <label class="field"><span>Their role</span><input name="new_role" maxlength="30" placeholder="Makeup / Hair" /></label>
          <label class="field"><span>Add time slots</span><select name="add_rows"><option value="0">None</option><option value="1">1 more</option><option value="2">2 more</option><option value="4">4 more</option></select></label>
        </div>
        <div class="btn-row"><button class="btn btn-line">Save</button><button class="btn btn-ink" name="send" value="1">${t.sent ? 'Save & let her know it changed' : 'Save & send to her'}</button>
          ${t.complete ? html`<button class="btn btn-line" name="reopen" value="1">Reopen</button>` : html`<button class="btn btn-ink" name="send" value="complete">Mark as complete</button>`}</div>
        ${t.complete ? html`<p class="sig-ok">✓ Marked complete — her portal shows her makeup timeline is final.</p>` : ''}
        <p class="muted small-note">${t.sent ? 'Sent — she can see it and add names.' : 'Not sent yet — she only sees her key-times form until you send it.'}</p>
        <p class="muted small-note">She can fill in her key times and add names to each slot. Only you can change times, artists and rows.</p>
      </form>
    </section>`;
  return profilePage(ctx, w, 'timeline', content);
}

// ── The bride's page ──────────────────────────────────────────────────────────
async function myTimeline(ctx: AuthedCtx) {
  const w = await weddingForClient(ctx.db, ctx.session.user.id);
  if (!w) return notFound();
  const t = readTimeline(w);
  const body = html`
    <div class="page-head"><p class="eyebrow">Wedding day</p><a class="btn btn-line btn-xs" href="/my/timeline.pdf" target="_blank" rel="noopener">Download PDF</a></div>
    <h1 class="page-title">Your wedding-day timeline</h1>
    ${t.complete ? html`<p class="sig-ok">✓ Your makeup timeline is complete.</p>` : ''}
    <p class="lede">Tell Leti your key times so she can plan your makeup timeline. Once it’s ready, add who sits in each time slot — your bridesmaids, mom, anyone getting ready with you.</p>
    <form method="post" action="/my/timeline" class="stack">
      <section class="card"><p class="eyebrow">Your key times</p>${keyTimes(ctx, w)}</section>
      ${
        t.sent
          ? html`<section class="card"><p class="eyebrow">Makeup timeline</p><h2>Who’s in each slot</h2>${grid(t, false)}</section>`
          : html`<p class="notice">Leti will send your makeup timeline here once it’s ready — you’ll get an email.</p>`
      }
      <div class="btn-row"><button class="btn btn-ink">Save</button></div>
    </form>`;
  return page(shell(ctx, { title: 'Timeline', active: 'timeline', body }));
}

// ── PDF (Leti's style: "NAME WEDDING MAKEUP TIMELINE", date, grid) ─────────────
const ascii = (s: string) =>
  s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E]/g, '');

async function pdf(w: Wedding): Promise<Uint8Array> {
  const t = readTimeline(w);
  const doc = await PDFDocument.create();
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.15, 0.15, 0.15);
  const line = rgb(0.6, 0.6, 0.6);
  const head = rgb(0.85, 0.85, 0.85);
  const W = 612;
  const M = 48;
  const pg = doc.addPage([W, 792]);
  let y = 740;
  const name = ascii(
    w.bride_name
      .split(' ')
      .map((p, i) => (i === 0 ? p : `${p[0] ?? ''}.`))
      .join(' '),
  ).toUpperCase();
  pg.drawText(`${name}  WEDDING MAKEUP TIMELINE`, { x: M, y, size: 13, font: serif, color: ink });
  if (w.wedding_date) {
    const d = ascii(longDate(w.wedding_date));
    pg.drawText('DATE', { x: W - M - 170, y, size: 7, font: bold, color: ink });
    pg.drawText(d, { x: W - M - 135, y, size: 11, font: serif, color: ink });
  }
  y -= 22;
  const keys = [
    w.ceremony_time && `Ceremony: ${w.ceremony_time}`,
    w.photos_ready_time && `Ready for photos by: ${w.photos_ready_time}`,
    w.venue_access_time && `Venue access: ${w.venue_access_time}`,
  ].filter(Boolean) as string[];
  if (keys.length) {
    pg.drawText(ascii(keys.join('   |   ')), { x: M, y, size: 9, font: sans, color: ink });
    y -= 10;
  }
  y -= 20;
  const cols = 1 + t.artists.length;
  const cw = (W - 2 * M) / cols;
  const rh = 24;
  const cell = (text: string, col: number, font = sans, size = 8) => {
    const s = ascii(text);
    let fit = s;
    while (fit && font.widthOfTextAtSize(fit, size) > cw - 8) fit = fit.slice(0, -1);
    pg.drawText(fit, {
      x: M + col * cw + (cw - font.widthOfTextAtSize(fit, size)) / 2,
      y: y - rh / 2 - 3,
      size,
      font,
      color: ink,
    });
  };
  pg.drawRectangle({ x: M, y: y - rh, width: W - 2 * M, height: rh, color: head });
  cell('TIME', 0, bold);
  for (const [c, a] of t.artists.entries())
    cell(`${a.name}${a.role ? ` (${a.role})` : ''}`.toUpperCase(), c + 1, bold);
  const top = y;
  y -= rh;
  for (const r of [...t.rows, { time: '', cells: [] as string[] }]) {
    cell(r.time, 0);
    for (let c = 0; c < t.artists.length; c++) cell(r.cells[c] ?? '', c + 1);
    y -= rh;
    if (y < 80) break;
  }
  for (let c = 0; c <= cols; c++)
    pg.drawLine({ start: { x: M + c * cw, y: top }, end: { x: M + c * cw, y }, thickness: 0.5, color: line });
  for (let yy = top; yy >= y; yy -= rh)
    pg.drawLine({ start: { x: M, y: yy }, end: { x: W - M, y: yy }, thickness: 0.5, color: line });
  if (w.timeline_notes)
    pg.drawText(ascii(`Notes: ${w.timeline_notes}`).slice(0, 120), {
      x: M,
      y: y - 20,
      size: 8,
      font: sans,
      color: ink,
    });
  return doc.save();
}

const pdfResponse = async (w: Wedding) =>
  new Response(await pdf(w), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename="${ascii(firstName(w.bride_name))} wedding timeline.pdf"`,
      'cache-control': 'private, no-store',
    },
  });

export function registerTimeline(r: Router) {
  r.admin('POST', '/admin/weddings/:id/timeline', async (ctx) => {
    const w = await getWedding(ctx.db, ctx.params.id ?? '');
    return w ? save(ctx, w, true) : notFound();
  });
  r.admin('GET', '/admin/weddings/:id/timeline.pdf', async (ctx) => {
    const w = await getWedding(ctx.db, ctx.params.id ?? '');
    return w ? pdfResponse(w) : notFound();
  });
  r.client('GET', '/my/timeline', myTimeline);
  r.client('POST', '/my/timeline', async (ctx) => {
    const w = await weddingForClient(ctx.db, ctx.session.user.id);
    return w ? save(ctx, w, false) : notFound();
  });
  r.client('GET', '/my/timeline.pdf', async (ctx) => {
    const w = await weddingForClient(ctx.db, ctx.session.user.id);
    return w ? pdfResponse(w) : notFound();
  });
}

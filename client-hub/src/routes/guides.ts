// Pricing guide PDFs. Leti uploads her local and destination guides in Settings; each
// gets a private, unguessable link that the automatic pricing emails send to brides.
import { randomToken } from '../crypto';
import { now, stmt } from '../db';
import { sniffMatches } from '../files';
import { type AuthedCtx, type Ctx, json, notFound, type Router, redirect } from '../http';
import { catchUpReplies } from '../inquiries';
import { audit, isCategory, setSetting } from '../model';

export const GUIDE_MAX = 12 * 1024 * 1024;
const CHUNK = 900 * 1024;

export interface GuideRow {
  kind: 'local' | 'destination';
  filename: string;
  size_bytes: number;
  token: string;
  updated_at: string;
}

async function upload(ctx: AuthedCtx) {
  const kind = ctx.params.kind ?? '';
  if (!isCategory(kind)) return notFound();
  const type = (ctx.req.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/pdf') return json({ ok: false, reason: 'type' }, 415);
  const buf = await ctx.req.arrayBuffer();
  if (buf.byteLength === 0 || buf.byteLength > GUIDE_MAX)
    return json({ ok: false, reason: 'too-large' }, 413);
  if (!sniffMatches('application/pdf', new Uint8Array(buf.slice(0, 16))))
    return json({ ok: false, reason: 'type' }, 415);
  const token = randomToken(24);
  const name =
    (ctx.url.searchParams.get('name') ?? '').replace(/[^\w .()-]+/g, '_').slice(0, 120) ||
    `${kind}-pricing.pdf`;
  await ctx.db.run('DELETE FROM guide_chunks WHERE kind = ?', kind);
  for (let i = 0, idx = 0; i < buf.byteLength; i += CHUNK, idx++) {
    await ctx.db.run(
      'INSERT INTO guide_chunks (kind, idx, data) VALUES (?, ?, ?)',
      kind,
      idx,
      buf.slice(i, i + CHUNK),
    );
  }
  await ctx.db.batch([
    stmt(
      'INSERT OR REPLACE INTO guides (kind, filename, size_bytes, token, updated_at) VALUES (?, ?, ?, ?, ?)',
      kind,
      name,
      buf.byteLength,
      token,
      now(),
    ),
  ]);
  // The automatic emails use this link from now on.
  await setSetting(
    ctx.db,
    `pricing_${kind}_url`,
    `${ctx.env.PUBLIC_ORIGIN || ctx.url.origin}/guide/${token}`,
  );
  await audit(ctx, 'guide.upload', { detail: `${kind} ${buf.byteLength} bytes` });
  ctx.defer(catchUpReplies(ctx, ctx.env.PUBLIC_ORIGIN || ctx.url.origin).then(() => undefined));
  return json({ ok: true });
}

async function remove(ctx: AuthedCtx) {
  const kind = ctx.params.kind ?? '';
  if (!isCategory(kind)) return notFound();
  await ctx.db.batch([
    stmt('DELETE FROM guide_chunks WHERE kind = ?', kind),
    stmt('DELETE FROM guides WHERE kind = ?', kind),
  ]);
  await setSetting(ctx.db, `pricing_${kind}_url`, '');
  await audit(ctx, 'guide.remove', { detail: kind });
  return redirect('/admin/settings?m=removed#inquiries');
}

/** Public by design: this is the link brides receive. Only the long random token opens it. */
async function show(ctx: Ctx) {
  const g = await ctx.db.first<GuideRow>('SELECT * FROM guides WHERE token = ?', ctx.params.token ?? '');
  if (!g) return notFound();
  const rows = await ctx.db.all<{ data: ArrayBuffer | number[] }>(
    'SELECT data FROM guide_chunks WHERE kind = ? ORDER BY idx',
    g.kind,
  );
  const out = new Uint8Array(g.size_bytes);
  let at = 0;
  for (const r of rows) {
    const part = r.data instanceof ArrayBuffer ? new Uint8Array(r.data) : new Uint8Array(r.data);
    out.set(part.subarray(0, Math.max(0, g.size_bytes - at)), at);
    at += part.byteLength;
  }
  return new Response(out, {
    headers: {
      'content-type': 'application/pdf',
      'content-length': String(g.size_bytes),
      'content-disposition': `inline; filename="${g.filename}"`,
      'cache-control': 'private, max-age=300',
    },
  });
}

export function registerGuides(r: Router) {
  r.admin('POST', '/admin/settings/guides/:kind', upload);
  r.admin('POST', '/admin/settings/guides/:kind/remove', remove);
  r.get('/guide/:token', 'public', show);
}

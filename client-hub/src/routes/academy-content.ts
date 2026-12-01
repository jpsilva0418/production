// Leti Silva Academy — Leti's content studio: courses, mini trainings, resources,
// uploads (videos go to R2 in parts, so large files work), discussion replies, and the
// setup pages (to-do template, check-in questions, FAQ, email templates, products).
import { DEFAULT_TEMPLATES, TEMPLATE_VARS } from '../academy/crm';
import {
  coverUrl,
  getItem,
  type Item,
  type ItemKind,
  KIND_LABEL,
  listItems,
  noticeTo,
} from '../academy/model';
import { newId, now, stmt } from '../db';
import { sniffMatches } from '../files';
import { fileSize, money, parseMoney } from '../format';
import { html, type Part } from '../html';
import { type AuthedCtx, field, json, notFound, page, type Router, redirect } from '../http';
import { chip, csrfField, empty, shell } from '../layout';
import { setSetting } from '../model';
import { discussionList, loadPosts, serveMedia } from './academy-learn';

const assets = (ctx: AuthedCtx) =>
  html`<link rel="stylesheet" href="/css/academy.css?v=${ctx.cfg.commit}" /><script src="/js/academy.js?v=${ctx.cfg.commit}" defer></script>`;
export const studioPage = (ctx: AuthedCtx, title: string, active: string, body: Part) =>
  page(shell(ctx, { title, active, body: html`${assets(ctx)}${body}`, space: 'academy' }));
const origin = (ctx: AuthedCtx) => ctx.env.PUBLIC_ORIGIN || ctx.url.origin;

const KINDS: ItemKind[] = ['course', 'mini', 'resource'];
const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// ── Content list ──────────────────────────────────────────────────────────────
async function contentList(ctx: AuthedCtx) {
  const items = await listItems(ctx.db, { publishedOnly: false });
  const body = html`
    <p class="eyebrow">Academy</p>
    <h1 class="page-title">Courses &amp; resources</h1>
    <p class="lede">Everything students see. Drafts stay hidden until you publish them. Videos can be added later — a module without one shows “Video coming soon”.</p>
    <form method="post" action="/academy/content/new" class="card stack ac-new">
      ${csrfField(ctx)}
      <div class="form-grid">
        <label class="field"><span>Type</span><select name="kind">${KINDS.map((k) => html`<option value="${k}">${KIND_LABEL[k].replace(/s$/, '')}</option>`)}</select></label>
        <label class="field"><span>Title</span><input name="title" required maxlength="140" placeholder="e.g. Bridal Makeup Masterclass" /></label>
      </div>
      <button class="btn btn-ink btn-sm">Create</button>
    </form>
    ${KINDS.map((k) => {
      const list = items.filter((i) => i.kind === k);
      return html`<section class="ac-sec">
        <h2 class="section-title">${KIND_LABEL[k]}</h2>
        ${
          list.length
            ? html`<ul class="rows card">${list.map(
                (i, n) => html`<li class="row">
                  <a href="/academy/content/${i.id}">${i.title}<span class="sub muted">${i.kind === 'resource' ? (i.file_key ? `File · ${fileSize(i.file_size)}` : 'No file yet') : `${i.video_key ? `Video · ${fileSize(i.video_size)}` : 'Video coming soon'}${i.workbook_key ? ' · Workbook' : ''}`}</span></a>
                  <span class="row-end">
                    ${i.published ? chip('Published', 'ok') : chip('Draft', 'muted')}
                    <form method="post" action="/academy/content/${i.id}/move">${csrfField(ctx)}<input type="hidden" name="dir" value="up" /><button class="btn btn-line btn-xs" ${n === 0 ? html`disabled` : ''} aria-label="Move up">↑</button></form>
                    <form method="post" action="/academy/content/${i.id}/move">${csrfField(ctx)}<input type="hidden" name="dir" value="down" /><button class="btn btn-line btn-xs" ${n === list.length - 1 ? html`disabled` : ''} aria-label="Move down">↓</button></form>
                  </span>
                </li>`,
              )}</ul>`
            : empty(`No ${KIND_LABEL[k].toLowerCase()} yet`, 'Create one above.')
        }
      </section>`;
    })}`;
  return studioPage(ctx, 'Courses & resources', 'a-content', body);
}

async function contentNew(ctx: AuthedCtx) {
  const kind = field(ctx.form, 'kind', 20) as ItemKind;
  const title = field(ctx.form, 'title', 140);
  if (!KINDS.includes(kind) || title.length < 2) return redirect('/academy/content?m=bad-input');
  const id = newId();
  const pos = await ctx.db.first<{ n: number }>(
    'SELECT COALESCE(MAX(position), -1) + 1 AS n FROM academy_items WHERE kind = ?',
    kind,
  );
  await ctx.db.run(
    `INSERT INTO academy_items (id, kind, title, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
    id,
    kind,
    title,
    pos?.n ?? 0,
    now(),
    now(),
  );
  return redirect(`/academy/content/${id}?m=saved`);
}

async function contentMove(ctx: AuthedCtx) {
  const i = await getItem(ctx.db, ctx.params.id ?? '', false);
  if (!i) return notFound();
  const siblings = (await listItems(ctx.db, { publishedOnly: false })).filter((x) => x.kind === i.kind);
  const at = siblings.findIndex((x) => x.id === i.id);
  const to = field(ctx.form, 'dir') === 'up' ? at - 1 : at + 1;
  if (to >= 0 && to < siblings.length) {
    const [moved] = siblings.splice(at, 1);
    siblings.splice(to, 0, moved as Item);
    await ctx.db.batch(
      siblings.map((x, n) => ({
        sql: 'UPDATE academy_items SET position = ? WHERE id = ?',
        params: [n, x.id],
      })),
    );
  }
  return redirect('/academy/content');
}

// ── Edit one item ─────────────────────────────────────────────────────────────
async function contentEdit(ctx: AuthedCtx) {
  const i = await getItem(ctx.db, ctx.params.id ?? '', false);
  if (!i) return notFound();
  const posts = i.kind === 'resource' ? [] : await loadPosts(ctx, i.id);
  const cover = coverUrl(i, '/academy');
  const uploader = (what: string, label: string, accept: string, hint: string) =>
    html`<form class="uploader stack" data-upload="/academy/content/${i.id}/upload/${what}" data-max="${ctx.files.maxBytes}">
      <label class="field"><span>${label}</span><input type="file" accept="${accept}" /></label>
      <small class="muted">${hint}</small>
      <button class="btn btn-line btn-sm">Upload</button>
      <p class="upload-status" role="status"></p>
    </form>`;
  const body = html`
    <a class="text-link" href="/academy/content">← Courses &amp; resources</a>
    <p class="eyebrow gap">${KIND_LABEL[i.kind].replace(/s$/, '')}</p>
    <h1 class="page-title">${i.title}</h1>
    <div class="grid-2 grid-wide-left">
      <form method="post" action="/academy/content/${i.id}" class="card stack">
        ${csrfField(ctx)}
        <label class="field"><span>Title</span><input name="title" value="${i.title}" maxlength="140" required /></label>
        <label class="field"><span>Subtitle (shown in italics)</span><input name="subtitle" value="${i.subtitle}" maxlength="200" /></label>
        <label class="field"><span>Description</span><textarea name="description" rows="6" maxlength="6000">${i.description}</textarea></label>
        ${i.kind === 'resource' ? html`<label class="field"><span>Thumbnail colour</span><input name="color" type="color" value="${i.color}" /></label>` : ''}
        <label class="check"><input type="checkbox" name="published" value="1" ${i.published ? html`checked` : ''} /><span>Published — students can see it</span></label>
        <button class="btn btn-ink">Save</button>
      </form>
      <div class="stack">
        ${
          i.kind === 'resource'
            ? html`<section class="card"><p class="eyebrow">File</p>${i.file_key ? html`<p><a class="text-link" href="/academy/media/${i.id}/file" target="_blank" rel="noopener">${i.file_name}</a> · ${fileSize(i.file_size)}</p>` : html`<p class="muted">No file yet.</p>`}
                ${uploader('file', 'PDF or Word document', `application/pdf,${WORD}`, 'Up to 25 MB.')}</section>`
            : html`<section class="card">
                <p class="eyebrow">Video</p>
                ${i.video_key ? html`<video class="ac-video" controls preload="metadata" src="/academy/media/${i.id}/video"></video><p class="muted">${fileSize(i.video_size)}</p>` : html`<p class="muted">No video yet — students see “Video coming soon”.</p>`}
                <form class="stack" data-video-upload="/academy/content/${i.id}/video">
                  <label class="field"><span>${i.video_key ? 'Replace the video' : 'Upload the video'}</span><input type="file" accept="video/mp4,video/quicktime,video/webm" /></label>
                  <small class="muted">Large files are fine — they upload in parts, with progress. Keep this page open until it says done.</small>
                  <div class="upload-bar" hidden><i></i></div>
                  <p class="upload-status" role="status"></p>
                </form>
              </section>
              <section class="card"><p class="eyebrow">Cover image</p>${cover ? html`<img class="ac-cover-preview" src="${cover}" alt="" />` : ''}
                ${uploader('cover', 'Image', 'image/jpeg,image/png,image/webp', 'A portrait photo works best.')}</section>
              <section class="card"><p class="eyebrow">Workbook</p>${i.workbook_key ? html`<p><a class="text-link" href="/academy/media/${i.id}/workbook" target="_blank" rel="noopener">${i.workbook_name}</a> · ${fileSize(i.workbook_size)}</p>` : html`<p class="muted">No workbook yet.</p>`}
                ${uploader('workbook', 'PDF', 'application/pdf', 'Up to 25 MB.')}</section>`
        }
        <form method="post" action="/academy/content/${i.id}/delete" class="card">${csrfField(ctx)}<button class="btn btn-line btn-sm btn-danger" data-confirm="Remove “${i.title}” from the Academy?">Remove</button></form>
      </div>
    </div>
    ${
      i.kind === 'resource'
        ? ''
        : html`<section class="ac-sec" id="discussion">
            <p class="eyebrow">Questions &amp; discussion</p>
            ${discussionList(
              posts,
              () => true,
              (p) => `/academy/discussion/${p.id}/delete`,
              csrfField(ctx),
            )}
            <form method="post" action="/academy/content/${i.id}/reply" class="stack">${csrfField(ctx)}
              <label class="field"><span>Reply as Leticia</span><textarea name="body" rows="3" maxlength="3000" required></textarea></label>
              <button class="btn btn-ink btn-sm">Post reply</button></form>
          </section>`
    }`;
  return studioPage(ctx, i.title, 'a-content', body);
}

async function contentSave(ctx: AuthedCtx) {
  const i = await getItem(ctx.db, ctx.params.id ?? '', false);
  if (!i) return notFound();
  const title = field(ctx.form, 'title', 140);
  if (title.length < 2) return redirect(`/academy/content/${i.id}?m=bad-input`);
  const color = field(ctx.form, 'color', 7);
  await ctx.db.run(
    `UPDATE academy_items SET title = ?, subtitle = ?, description = ?, color = ?, published = ?, updated_at = ? WHERE id = ?`,
    title,
    field(ctx.form, 'subtitle', 200),
    field(ctx.form, 'description', 6000),
    /^#[0-9a-f]{6}$/i.test(color) ? color : i.color,
    field(ctx.form, 'published') === '1' ? 1 : 0,
    now(),
    i.id,
  );
  return redirect(`/academy/content/${i.id}?m=saved`);
}

async function contentDelete(ctx: AuthedCtx) {
  await ctx.db.run(
    'UPDATE academy_items SET deleted_at = ?, published = 0 WHERE id = ?',
    now(),
    ctx.params.id ?? '',
  );
  return redirect('/academy/content?m=removed');
}

/** Cover, workbook and resource files (single request; ≤ 25 MB). */
async function contentUpload(ctx: AuthedCtx) {
  const i = await getItem(ctx.db, ctx.params.id ?? '', false);
  if (!i) return notFound();
  if (ctx.files.backend === 'none') return json({ ok: false, reason: 'no-storage' }, 503);
  const what = ctx.params.what ?? '';
  const type = (ctx.req.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  const allowed: Record<string, string[]> = {
    cover: ['image/jpeg', 'image/png', 'image/webp'],
    workbook: ['application/pdf'],
    file: ['application/pdf', WORD],
  };
  if (!allowed[what]?.includes(type)) return json({ ok: false, reason: 'type' }, 415);
  const buf = await ctx.req.arrayBuffer();
  if (!buf.byteLength) return json({ ok: false, reason: 'empty' }, 400);
  if (buf.byteLength > Math.min(25 * 1024 * 1024, ctx.files.maxBytes))
    return json({ ok: false, reason: 'too-large' }, 413);
  const head = new Uint8Array(buf.slice(0, 16));
  const ok = type === WORD ? head[0] === 0x50 && head[1] === 0x4b : sniffMatches(type, head);
  if (!ok) return json({ ok: false, reason: 'type' }, 415);
  const ext = type === WORD ? 'docx' : (type.split('/')[1] ?? 'bin');
  const key = `academy/items/${i.id}/${what}-${newId()}.${ext}`;
  const put = await ctx.files.put(key, buf, type);
  if (!put.ok) return json({ ok: false, reason: put.reason }, 507);
  const name = (ctx.url.searchParams.get('name') ?? '').slice(0, 160) || `${what}.${ext}`;
  const sets: Record<string, [string, unknown[]]> = {
    cover: ['cover_key = ?, cover_type = ?', [key, type]],
    workbook: ['workbook_key = ?, workbook_name = ?, workbook_size = ?', [key, name, buf.byteLength]],
    file: [
      'file_key = ?, file_name = ?, file_size = ?, file_type = ?',
      [key, name, buf.byteLength, type === WORD ? 'word' : 'pdf'],
    ],
  };
  const [sql, params] = sets[what] as [string, unknown[]];
  await ctx.db.run(`UPDATE academy_items SET ${sql}, updated_at = ? WHERE id = ?`, ...params, now(), i.id);
  return json({ ok: true });
}

// ── Video: multipart upload into R2 (create → parts → complete) ───────────────
const VIDEO_TYPES = new Set(['video/mp4', 'video/quicktime', 'video/webm']);
const PART = 25 * 1024 * 1024;
const videoKeyOk = (id: string, key: string) => key.startsWith(`academy/videos/${id}/`);

async function videoStart(ctx: AuthedCtx) {
  const i = await getItem(ctx.db, ctx.params.id ?? '', false);
  if (!i) return notFound();
  const type = ctx.url.searchParams.get('type') ?? '';
  if (!VIDEO_TYPES.has(type)) return json({ ok: false, reason: 'type' }, 415);
  const ext = type === 'video/quicktime' ? 'mov' : type === 'video/webm' ? 'webm' : 'mp4';
  const key = `academy/videos/${i.id}/${newId()}.${ext}`;
  if (ctx.cfg.fileBackend === 'r2' && ctx.env.FILES) {
    const up = await ctx.env.FILES.createMultipartUpload(key, { httpMetadata: { contentType: type } });
    return json({ ok: true, mode: 'multipart', key, uploadId: up.uploadId, partSize: PART });
  }
  if (ctx.files.backend === 'none') return json({ ok: false, reason: 'no-storage' }, 503);
  // Interim storage (preview without R2): one request, limited size.
  return json({ ok: true, mode: 'single', key, max: ctx.files.maxBytes });
}

async function videoPart(ctx: AuthedCtx) {
  const id = ctx.params.id ?? '';
  const key = ctx.url.searchParams.get('key') ?? '';
  const uploadId = ctx.url.searchParams.get('upload') ?? '';
  const n = Number(ctx.url.searchParams.get('n'));
  if (!videoKeyOk(id, key) || !uploadId || !Number.isInteger(n) || n < 1 || n > 10000 || !ctx.env.FILES)
    return json({ ok: false }, 400);
  const body = await ctx.req.arrayBuffer();
  if (!body.byteLength || body.byteLength > 95 * 1024 * 1024)
    return json({ ok: false, reason: 'too-large' }, 413);
  const part = await ctx.env.FILES.resumeMultipartUpload(key, uploadId).uploadPart(n, body);
  return json({ ok: true, partNumber: part.partNumber, etag: part.etag });
}

async function videoComplete(ctx: AuthedCtx) {
  const id = ctx.params.id ?? '';
  const key = ctx.url.searchParams.get('key') ?? '';
  const uploadId = ctx.url.searchParams.get('upload') ?? '';
  const type = ctx.url.searchParams.get('type') ?? 'video/mp4';
  if (!videoKeyOk(id, key) || !uploadId || !ctx.env.FILES || !VIDEO_TYPES.has(type))
    return json({ ok: false }, 400);
  let parts: R2UploadedPart[] = [];
  try {
    parts = (await ctx.req.json()) as R2UploadedPart[];
  } catch {
    return json({ ok: false }, 400);
  }
  const obj = await ctx.env.FILES.resumeMultipartUpload(key, uploadId).complete(parts);
  await ctx.db.run(
    'UPDATE academy_items SET video_key = ?, video_type = ?, video_size = ?, updated_at = ? WHERE id = ?',
    key,
    type,
    obj.size,
    now(),
    id,
  );
  return json({ ok: true, size: obj.size });
}

async function videoAbort(ctx: AuthedCtx) {
  const key = ctx.url.searchParams.get('key') ?? '';
  const uploadId = ctx.url.searchParams.get('upload') ?? '';
  if (videoKeyOk(ctx.params.id ?? '', key) && uploadId && ctx.env.FILES)
    await ctx.env.FILES.resumeMultipartUpload(key, uploadId)
      .abort()
      .catch(() => undefined);
  return json({ ok: true });
}

async function videoSingle(ctx: AuthedCtx) {
  const id = ctx.params.id ?? '';
  const key = ctx.url.searchParams.get('key') ?? '';
  const type = (ctx.req.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? '';
  if (!videoKeyOk(id, key) || !VIDEO_TYPES.has(type)) return json({ ok: false }, 400);
  const buf = await ctx.req.arrayBuffer();
  if (buf.byteLength > ctx.files.maxBytes) return json({ ok: false, reason: 'too-large' }, 413);
  const put = await ctx.files.put(key, buf, type);
  if (!put.ok) return json({ ok: false, reason: put.reason }, 507);
  await ctx.db.run(
    'UPDATE academy_items SET video_key = ?, video_type = ?, video_size = ?, updated_at = ? WHERE id = ?',
    key,
    type,
    buf.byteLength,
    now(),
    id,
  );
  return json({ ok: true });
}

// ── Discussion ────────────────────────────────────────────────────────────────
async function reply(ctx: AuthedCtx) {
  const i = await getItem(ctx.db, ctx.params.id ?? '', false);
  if (!i) return notFound();
  const body = field(ctx.form, 'body', 3000);
  if (body) {
    await ctx.db.run(
      `INSERT INTO academy_discussion (id, item_id, user_id, role, body, created_at) VALUES (?, ?, ?, 'admin', ?, ?)`,
      newId(),
      i.id,
      ctx.session.user.id,
      body,
      now(),
    );
    // Tell everyone who has posted on this module.
    const askers = await ctx.db.all<{ id: string; email: string }>(
      `SELECT DISTINCT u.id, u.email FROM academy_discussion d JOIN users u ON u.id = d.user_id WHERE d.item_id = ? AND d.role = 'student' AND d.deleted_at IS NULL`,
      i.id,
    );
    for (const a of askers)
      ctx.defer(
        noticeTo(ctx, origin(ctx), a, {
          kind: 'academy_reply',
          title: `Leticia replied in ${i.title}`,
          body: body.slice(0, 200),
          href: `/learn/m/${i.id}#discussion`,
        }),
      );
  }
  return redirect(`/academy/content/${i.id}#discussion`);
}

async function deletePost(ctx: AuthedCtx) {
  const r = await ctx.db.first<{ item_id: string }>(
    'UPDATE academy_discussion SET deleted_at = ? WHERE id = ? RETURNING item_id',
    now(),
    ctx.params.pid ?? '',
  );
  return r ? redirect(`/academy/content/${r.item_id}#discussion`) : notFound();
}

// ── Setup: to-do, check-ins, FAQ, emails, products ────────────────────────────
async function setup(ctx: AuthedCtx) {
  // One round trip for the whole page.
  const rows = await ctx.db.batch([
    stmt('SELECT * FROM academy_todo_sections ORDER BY position, rowid'),
    stmt('SELECT * FROM academy_todo_items ORDER BY position, rowid'),
    stmt('SELECT * FROM academy_checkin_questions ORDER BY position, rowid'),
    stmt('SELECT * FROM academy_faq ORDER BY position, rowid'),
    stmt('SELECT * FROM academy_products ORDER BY created_at'),
    stmt(
      `SELECT * FROM academy_items WHERE deleted_at IS NULL
        ORDER BY CASE kind WHEN 'course' THEN 0 WHEN 'mini' THEN 1 ELSE 2 END, position, created_at`,
    ),
    stmt(`SELECT key, value FROM settings WHERE key LIKE 'academy_%'`),
    stmt('SELECT key, subject, body FROM academy_templates'),
  ]);
  const [sections, todos, questions, faq, products, items] = rows as unknown as [
    { id: string; period: string; title: string; subtitle: string }[],
    {
      id: string;
      section_id: string;
      title: string;
      body: string;
      item_id: string | null;
      due_days: number | null;
    }[],
    { id: string; prompt: string; active: number }[],
    { id: string; category: string; question: string; answer: string }[],
    { id: string; title: string; price_cents: number; active: number }[],
    Item[],
  ];
  const s: Record<string, string> = Object.fromEntries(
    ((rows[6] ?? []) as { key: string; value: string }[]).map((r) => [r.key, r.value]),
  );
  const saved = (rows[7] ?? []) as { key: string; subject: string; body: string }[];
  const templates = DEFAULT_TEMPLATES.map((t) => {
    const row = saved.find((x) => x.key === t.key);
    return row ? { ...t, subject: row.subject, body: row.body } : t;
  });
  const del = (action: string, what: string) =>
    html`<form method="post" action="${action}">${csrfField(ctx)}<button class="text-link" data-confirm="Remove this ${what}?">Remove</button></form>`;
  const moduleOptions = (selected: string | null) =>
    html`<option value="">No link</option>${items.filter((x) => x.kind !== 'resource').map((x) => html`<option value="${x.id}" ${x.id === selected ? html`selected` : ''}>${x.title}</option>`)}`;
  const body = html`
    <p class="eyebrow">Academy</p>
    <h1 class="page-title">Setup</h1>
    <nav class="tabs" aria-label="Setup sections"><a href="#todo">To-do</a><a href="#checkin">Check-in</a><a href="#faq">FAQ</a><a href="#emails">Emails</a><a href="#selling">Selling</a></nav>

    <section class="ac-sec" id="todo">
      <h2 class="section-title">To-do list template</h2>
      <p class="muted">Every student gets this list. “Due” is days after she starts — reminders go out the day before, and three days after if it is still open.</p>
      ${sections.map(
        (sec) => html`<div class="card stack">
          <div class="card-head"><div><p class="eyebrow">${sec.period}</p><h3>${sec.title}</h3></div>${del(`/academy/setup/section/${sec.id}/delete`, 'section and its items')}</div>
          <ul class="rows">${todos
            .filter((t) => t.section_id === sec.id)
            .map(
              (t) =>
                html`<li class="row"><span><b>${t.title}</b><span class="sub muted">${t.body}${t.due_days !== null ? ` · due day ${t.due_days}` : ''}${t.item_id ? ` · opens ${items.find((x) => x.id === t.item_id)?.title ?? 'a module'}` : ''}</span></span>${del(`/academy/setup/todo/${t.id}/delete`, 'item')}</li>`,
            )}</ul>
          <form method="post" action="/academy/setup/todo" class="form-grid">${csrfField(ctx)}<input type="hidden" name="section_id" value="${sec.id}" />
            <label class="field"><span>New item</span><input name="title" required maxlength="160" /></label>
            <label class="field"><span>Details</span><input name="body" maxlength="400" /></label>
            <label class="field"><span>“Open it →” link</span><select name="item_id">${moduleOptions(null)}</select></label>
            <label class="field"><span>Due (days after starting)</span><input name="due_days" type="number" min="0" max="730" inputmode="numeric" /></label>
            <button class="btn btn-line btn-sm">Add item</button></form>
        </div>`,
      )}
      <form method="post" action="/academy/setup/section" class="card form-grid">${csrfField(ctx)}
        <label class="field"><span>Period</span><input name="period" maxlength="60" placeholder="Month one" /></label>
        <label class="field"><span>Section title</span><input name="title" required maxlength="120" /></label>
        <label class="field"><span>Description</span><input name="subtitle" maxlength="300" /></label>
        <button class="btn btn-ink btn-sm">Add section</button></form>
    </section>

    <section class="ac-sec" id="checkin">
      <h2 class="section-title">Check-in questions</h2>
      <ul class="rows card">${questions.map((q) => html`<li class="row"><span>${q.prompt}</span>${del(`/academy/setup/question/${q.id}/delete`, 'question')}</li>`)}</ul>
      <form method="post" action="/academy/setup/question" class="card stack">${csrfField(ctx)}
        <label class="field"><span>New question</span><input name="prompt" required maxlength="300" /></label><button class="btn btn-ink btn-sm">Add question</button></form>
    </section>

    <section class="ac-sec" id="faq">
      <h2 class="section-title">The questions I get asked most</h2>
      <p class="muted">Leave the answer empty to show it as “Coming”.</p>
      ${faq.map(
        (
          f,
        ) => html`<form method="post" action="/academy/setup/faq/${f.id}" class="card stack">${csrfField(ctx)}
          <div class="form-grid"><label class="field"><span>Category</span><input name="category" value="${f.category}" maxlength="60" required /></label>
          <label class="field"><span>Question</span><input name="question" value="${f.question}" maxlength="300" required /></label></div>
          <label class="field"><span>Answer</span><textarea name="answer" rows="3" maxlength="6000">${f.answer}</textarea></label>
          <div class="btn-row"><button class="btn btn-line btn-sm">Save</button><button class="btn btn-line btn-sm btn-danger" name="delete" value="1" data-confirm="Remove this question?">Remove</button></div></form>`,
      )}
      <form method="post" action="/academy/setup/faq/new" class="card stack">${csrfField(ctx)}
        <div class="form-grid"><label class="field"><span>Category</span><input name="category" maxlength="60" required placeholder="Pricing" /></label>
        <label class="field"><span>Question</span><input name="question" maxlength="300" required /></label></div>
        <label class="field"><span>Answer (optional)</span><textarea name="answer" rows="3" maxlength="6000"></textarea></label>
        <button class="btn btn-ink btn-sm">Add question</button></form>
    </section>

    <section class="ac-sec" id="emails">
      <h2 class="section-title">Emails</h2>
      <form method="post" action="/academy/setup/sender" class="card form-grid">${csrfField(ctx)}
        <label class="field"><span>From</span><input name="from" value="${s.academy_email_from || 'Leti Silva Academy <contact@letisilvabeauty.com>'}" maxlength="160" /></label>
        <label class="field"><span>Replies go to</span><input name="reply_to" type="email" value="${s.academy_reply_to || 'contact@letisilvabeauty.com'}" maxlength="160" /></label>
        <label class="field"><span>Program name for {course}</span><input name="course" value="${s.academy_course_name || 'the Academy'}" maxlength="120" /></label>
        <button class="btn btn-ink btn-sm">Save sender</button></form>
      <p class="muted">Personalise with ${TEMPLATE_VARS.join(' ')}. Automated emails add an unsubscribe link at the bottom.</p>
      ${templates.map(
        (
          t,
        ) => html`<details class="card"><summary><b>${t.label}</b> <span class="muted">· ${t.subject}</span></summary>
          <form method="post" action="/academy/setup/template/${t.key}" class="stack">${csrfField(ctx)}
            <label class="field"><span>Subject</span><input name="subject" value="${t.subject}" maxlength="200" required /></label>
            <label class="field"><span>Message</span><textarea name="body" rows="8" maxlength="8000" required>${t.body}</textarea></label>
            <div class="btn-row"><button class="btn btn-ink btn-sm">Save</button><button class="btn btn-line btn-sm" name="reset" value="1" data-confirm="Go back to the original wording?">Reset to default</button></div>
          </form></details>`,
      )}
    </section>

    <section class="ac-sec" id="selling">
      <h2 class="section-title">Selling</h2>
      <p class="notice">Card payments are switched off until Stripe is connected at the final stage. Until then, grant access from a person’s profile.</p>
      <ul class="rows card">${products.map((p) => html`<li class="row"><span><b>${p.title}</b><span class="sub muted">${money(p.price_cents)}</span></span>${p.active ? chip('Active', 'ok') : chip('Off', 'muted')}</li>`)}</ul>
      <form method="post" action="/academy/setup/product" class="card form-grid">${csrfField(ctx)}
        <label class="field"><span>Product</span><input name="title" required maxlength="140" /></label>
        <label class="field"><span>Price (USD)</span><input name="price" inputmode="decimal" required /></label>
        <button class="btn btn-ink btn-sm">Add product</button></form>
    </section>`;
  return studioPage(ctx, 'Academy setup', 'a-setup', body);
}

const setupBack = (anchor: string) => redirect(`/academy/setup?m=saved#${anchor}`);
async function addSection(ctx: AuthedCtx) {
  const title = field(ctx.form, 'title', 120);
  if (title)
    await ctx.db.run(
      'INSERT INTO academy_todo_sections (id, period, title, subtitle, position) VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM academy_todo_sections))',
      newId(),
      field(ctx.form, 'period', 60),
      title,
      field(ctx.form, 'subtitle', 300),
    );
  return setupBack('todo');
}
async function deleteSection(ctx: AuthedCtx) {
  const id = ctx.params.sid ?? '';
  await ctx.db.batch([
    {
      sql: 'DELETE FROM academy_todo_done WHERE todo_id IN (SELECT id FROM academy_todo_items WHERE section_id = ?)',
      params: [id],
    },
    { sql: 'DELETE FROM academy_todo_items WHERE section_id = ?', params: [id] },
    { sql: 'DELETE FROM academy_todo_sections WHERE id = ?', params: [id] },
  ]);
  return setupBack('todo');
}
async function addTodo(ctx: AuthedCtx) {
  const title = field(ctx.form, 'title', 160);
  const sid = field(ctx.form, 'section_id', 40);
  const link = field(ctx.form, 'item_id', 40);
  const dueRaw = field(ctx.form, 'due_days', 4);
  const due = dueRaw === '' ? null : Math.max(0, Math.min(730, Number(dueRaw) || 0));
  if (title && (await ctx.db.first('SELECT 1 AS x FROM academy_todo_sections WHERE id = ?', sid)))
    await ctx.db.run(
      'INSERT INTO academy_todo_items (id, section_id, title, body, item_id, due_days, position) VALUES (?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM academy_todo_items WHERE section_id = ?))',
      newId(),
      sid,
      title,
      field(ctx.form, 'body', 400),
      link && (await getItem(ctx.db, link, false)) ? link : null,
      due,
      sid,
    );
  return setupBack('todo');
}
async function deleteTodo(ctx: AuthedCtx) {
  const id = ctx.params.tid ?? '';
  await ctx.db.batch([
    { sql: 'DELETE FROM academy_todo_done WHERE todo_id = ?', params: [id] },
    { sql: 'DELETE FROM academy_todo_items WHERE id = ?', params: [id] },
  ]);
  return setupBack('todo');
}
async function addQuestion(ctx: AuthedCtx) {
  const prompt = field(ctx.form, 'prompt', 300);
  if (prompt)
    await ctx.db.run(
      'INSERT INTO academy_checkin_questions (id, prompt, position) VALUES (?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM academy_checkin_questions))',
      newId(),
      prompt,
    );
  return setupBack('checkin');
}
async function deleteQuestion(ctx: AuthedCtx) {
  await ctx.db.run('DELETE FROM academy_checkin_questions WHERE id = ?', ctx.params.qid ?? '');
  return setupBack('checkin');
}
async function saveFaq(ctx: AuthedCtx) {
  const id = ctx.params.fid ?? '';
  if (id !== 'new' && field(ctx.form, 'delete') === '1') {
    await ctx.db.run('DELETE FROM academy_faq WHERE id = ?', id);
    return setupBack('faq');
  }
  const category = field(ctx.form, 'category', 60);
  const question = field(ctx.form, 'question', 300);
  const answer = field(ctx.form, 'answer', 6000);
  if (!category || !question) return redirect('/academy/setup?m=bad-input#faq');
  if (id === 'new')
    await ctx.db.run(
      'INSERT INTO academy_faq (id, category, question, answer, position) VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM academy_faq))',
      newId(),
      category,
      question,
      answer,
    );
  else
    await ctx.db.run(
      'UPDATE academy_faq SET category = ?, question = ?, answer = ? WHERE id = ?',
      category,
      question,
      answer,
      id,
    );
  return setupBack('faq');
}
async function saveSender(ctx: AuthedCtx) {
  const from = field(ctx.form, 'from', 160);
  const reply = field(ctx.form, 'reply_to', 160);
  if (from) await setSetting(ctx.db, 'academy_email_from', from);
  if (reply) await setSetting(ctx.db, 'academy_reply_to', reply);
  await setSetting(ctx.db, 'academy_course_name', field(ctx.form, 'course', 120) || 'the Academy');
  return setupBack('emails');
}
async function saveTemplate(ctx: AuthedCtx) {
  const key = ctx.params.key ?? '';
  if (!DEFAULT_TEMPLATES.some((t) => t.key === key)) return notFound();
  if (field(ctx.form, 'reset') === '1') await ctx.db.run('DELETE FROM academy_templates WHERE key = ?', key);
  else {
    const subject = field(ctx.form, 'subject', 200);
    const body = field(ctx.form, 'body', 8000);
    if (!subject || !body) return redirect('/academy/setup?m=bad-input#emails');
    await ctx.db.run(
      `INSERT INTO academy_templates (key, subject, body, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET subject = excluded.subject, body = excluded.body, updated_at = excluded.updated_at`,
      key,
      subject,
      body,
      now(),
    );
  }
  return setupBack('emails');
}
async function addProduct(ctx: AuthedCtx) {
  const title = field(ctx.form, 'title', 140);
  const price = parseMoney(field(ctx.form, 'price', 20));
  if (!title || price === null || price < 0) return redirect('/academy/setup?m=bad-input#selling');
  await ctx.db.run(
    'INSERT INTO academy_products (id, title, price_cents, created_at) VALUES (?, ?, ?, ?)',
    newId(),
    title,
    price,
    now(),
  );
  return setupBack('selling');
}

export function registerAcademyContent(r: Router) {
  r.admin('GET', '/academy/content', contentList);
  r.admin('POST', '/academy/content/new', contentNew);
  r.admin('GET', '/academy/content/:id', contentEdit);
  r.admin('POST', '/academy/content/:id', contentSave);
  r.admin('POST', '/academy/content/:id/move', contentMove);
  r.admin('POST', '/academy/content/:id/delete', contentDelete);
  r.admin('POST', '/academy/content/:id/upload/:what', contentUpload);
  r.admin('POST', '/academy/content/:id/video/start', videoStart);
  r.admin('POST', '/academy/content/:id/video/part', videoPart);
  r.admin('POST', '/academy/content/:id/video/complete', videoComplete);
  r.admin('POST', '/academy/content/:id/video/abort', videoAbort);
  r.admin('POST', '/academy/content/:id/video/single', videoSingle);
  r.admin('POST', '/academy/content/:id/reply', reply);
  r.admin('POST', '/academy/discussion/:pid/delete', deletePost);
  r.admin('GET', '/academy/media/:id/:what', (ctx) => serveMedia(ctx, false));
  r.admin('GET', '/academy/setup', setup);
  r.admin('POST', '/academy/setup/section', addSection);
  r.admin('POST', '/academy/setup/section/:sid/delete', deleteSection);
  r.admin('POST', '/academy/setup/todo', addTodo);
  r.admin('POST', '/academy/setup/todo/:tid/delete', deleteTodo);
  r.admin('POST', '/academy/setup/question', addQuestion);
  r.admin('POST', '/academy/setup/question/:qid/delete', deleteQuestion);
  r.admin('POST', '/academy/setup/faq/:fid', saveFaq);
  r.admin('POST', '/academy/setup/sender', saveSender);
  r.admin('POST', '/academy/setup/template/:key', saveTemplate);
  r.admin('POST', '/academy/setup/product', addProduct);
}

import { brideLink, ensureBrideAccount } from '../auth';
import {
  amendmentPdf,
  balanceDueDate,
  CONTRACT_FIELDS,
  type ContractValues,
  fillContract,
  prefill,
  withSignaturePage,
} from '../contract';
// The three record tabs of a bride's profile — Inspiration & Files, Agreement,
// Payments — and everything Leti can do in them. All routes are admin-only.
import { sha256Hex } from '../crypto';
import { newId, now, stmt } from '../db';
import { afterPayment } from '../deposit';
import { agreementReadyMail, sendMail } from '../email';
import { sniffMatches, UPLOAD_TYPES } from '../files';
import { fileSize, firstName, isIsoDate, longDate, money, parseMoney, shortStamp, todayIso } from '../format';
import { html, type SafeHtml } from '../html';
import {
  type AuthedCtx,
  field,
  json,
  messagePage,
  notFound,
  page,
  plainDocument,
  type Router,
  redirect,
} from '../http';
import { chip, csrfField, details, icon } from '../layout';
import {
  type Agreement,
  audit,
  type Charge,
  type FileRow,
  getWedding,
  ledgerFor,
  type Signature,
  type Wedding,
} from '../model';
import { notifyBride } from '../notify';
import { receiptPdf } from '../receipt';
import { chargeTable, fileTile, ledgerSummary, receiptTable } from '../views';
import { profilePage, sendPortalLink } from './admin';

const MB = 1024 * 1024;
const BUFFER_LIMIT = 25 * MB; // larger uploads (video) are streamed straight to storage
const PHOTO_LIMIT = 15 * MB;
export const AGREEMENT_LIMIT = 10 * MB;

export const CONSENT_TEXT =
  'I have read this agreement in full. I agree to use an electronic record and signature, and I intend the name I type below to be my signature on this document.';

// ── Serving private bytes (shared with the client routes, which do their own checks) ──
export async function serveStored(
  ctx: AuthedCtx,
  key: string,
  contentType: string,
  filename: string,
  download = false,
) {
  const m = /^bytes=(\d+)-(\d*)$/.exec(ctx.req.headers.get('range') ?? '');
  const range = m
    ? { offset: Number(m[1]), length: m[2] ? Number(m[2]) - Number(m[1]) + 1 : undefined }
    : undefined;
  const stored = await ctx.files.get(key, range);
  if (!stored) return notFound();
  const safeName = filename.replace(/[^\w .()-]+/g, '_').slice(0, 120) || 'file';
  const headers: Record<string, string> = {
    'content-type': contentType,
    'content-disposition': `${download ? 'attachment' : 'inline'}; filename="${safeName}"`,
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=300',
  };
  if (stored.range) {
    const { offset, length } = stored.range;
    headers['content-range'] = `bytes ${offset}-${offset + length - 1}/${stored.size}`;
    headers['content-length'] = String(length);
    return new Response(stored.body, { status: 206, headers });
  }
  headers['content-length'] = String(stored.size);
  return new Response(stored.body, { headers });
}

const extOf = (contentType: string) => UPLOAD_TYPES[contentType]?.ext ?? 'bin';

// ── Inspiration & Files ───────────────────────────────────────────────────────
async function inspirationTab(ctx: AuthedCtx, w: Wedding) {
  const files = await ctx.db.all<FileRow>(
    'SELECT * FROM files WHERE wedding_id = ? AND deleted_at IS NULL ORDER BY created_at DESC',
    w.id,
  );
  const controls = (f: FileRow) =>
    html`<span class="tile-controls">
      ${f.client_visible ? chip('Visible to bride', 'ok') : chip('Hidden from bride', 'muted')}
      <form method="post" action="/admin/files/${f.id}/visibility">${csrfField(ctx)}<button class="btn btn-line btn-xs">${f.client_visible ? 'Hide' : 'Show to bride'}</button></form>
      <form method="post" action="/admin/files/${f.id}/delete">${csrfField(ctx)}<button class="btn btn-line btn-xs" data-confirm="Remove “${f.title}”?">Remove</button></form>
    </span>`;
  const storageNote =
    ctx.cfg.fileBackend === 'none'
      ? html`<p class="notice">File storage is not switched on yet, so uploads are unavailable. Links still work.</p>`
      : ctx.cfg.fileBackend === 'interim'
        ? html`<p class="notice">Preview storage: files up to ${fileSize(ctx.files.maxBytes)} each. Full-size video uploads arrive when private R2 storage is activated.</p>`
        : '';
  const content = html`
    <div class="grid-2 grid-wide-left">
      <section class="card">
        <p class="eyebrow">Inspiration &amp; files</p>
        <h2>Her private collection</h2>
        <p class="muted">Only you can add or remove anything here. The bride sees an item only after you mark it visible.</p>
        ${
          files.length
            ? html`${[
                ['Photos & videos', files.filter((f) => f.kind === 'photo' || f.kind === 'video')],
                ['Documents & links', files.filter((f) => f.kind === 'document' || f.kind === 'link')],
              ].map(([label, group]) =>
                (group as FileRow[]).length
                  ? html`<p class="eyebrow gap">${label as string}</p><div class="tiles">${(group as FileRow[]).map((f) => fileTile(f, '/admin/files', controls(f)))}</div>`
                  : '',
              )}`
            : html`<div class="empty"><p class="empty-title">Nothing added yet</p><p>Upload approved photos, short videos and documents, or save a reference link.</p></div>`
        }
      </section>
      <div class="stack">
        <section class="card">
          <p class="eyebrow">Add files</p>
          <h2>Upload</h2>
          ${storageNote}
          ${
            ctx.cfg.fileBackend === 'none'
              ? ''
              : html`<form class="uploader stack" data-upload="/admin/weddings/${w.id}/files" data-max="${ctx.files.maxBytes}">
                <label class="field"><span>Photos, short videos or PDFs</span><input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm,application/pdf" required /></label>
                <label class="check"><input type="checkbox" name="visible" value="1" /><span>Visible to the bride straight away</span></label>
                <button class="btn btn-ink">Upload</button>
                <p class="upload-status" role="status"></p>
              </form>`
          }
        </section>
        <section class="card">
          <p class="eyebrow">Reference link</p>
          <h2>Save a link</h2>
          <form method="post" action="/admin/weddings/${w.id}/links" class="stack">
            ${csrfField(ctx)}
            <label class="field"><span>Title</span><input name="title" maxlength="120" required /></label>
            <label class="field"><span>Link</span><input name="url" type="url" placeholder="https://" maxlength="500" required /></label>
            <label class="check"><input type="checkbox" name="visible" value="1" /><span>Visible to the bride</span></label>
            <button class="btn btn-line">Save link</button>
          </form>
        </section>
      </div>
    </div>`;
  return profilePage(ctx, w, 'inspiration', content);
}

/** Raw-body upload (one file per request, sent by /js/atelier.js with the CSRF header).
 *  A bride uploading to her own wedding: photos and videos only, always visible to her. */
export async function upload(ctx: AuthedCtx, weddingId: string | null, bride = false) {
  if (ctx.files.backend === 'none') return json({ ok: false, reason: 'no-storage' }, 503);
  if (weddingId && !(await getWedding(ctx.db, weddingId)))
    return json({ ok: false, reason: 'not-found' }, 404);
  const type = (ctx.req.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  const spec = UPLOAD_TYPES[type];
  if (!spec || (weddingId === null && type !== 'application/pdf') || (bride && spec.kind === 'document'))
    return json({ ok: false, reason: 'type' }, 415);
  const declared = Number(ctx.req.headers.get('content-length') ?? '0');
  const limit = Math.min(
    ctx.files.maxBytes,
    spec.kind === 'photo' ? PHOTO_LIMIT : spec.kind === 'document' ? BUFFER_LIMIT : ctx.files.maxBytes,
  );
  if (!Number.isFinite(declared) || declared <= 0 || !ctx.req.body)
    return json({ ok: false, reason: 'empty' }, 400);
  if (declared > limit) return json({ ok: false, reason: 'too-large', limit }, 413);

  const id = newId();
  const key = weddingId ? `weddings/${weddingId}/files/${id}.${spec.ext}` : `studio/${id}.${spec.ext}`;
  let size = declared;
  if (declared <= BUFFER_LIMIT) {
    const buf = await ctx.req.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > limit)
      return json({ ok: false, reason: 'too-large', limit }, 413);
    if (!sniffMatches(type, new Uint8Array(buf.slice(0, 16))))
      return json({ ok: false, reason: 'type' }, 415);
    const put = await ctx.files.put(key, buf, type);
    if (!put.ok) return json({ ok: false, reason: put.reason }, 507);
    size = buf.byteLength;
  } else {
    const put = await ctx.files.put(key, ctx.req.body, type);
    if (!put.ok) return json({ ok: false, reason: put.reason }, 507);
    const head = await ctx.files.get(key, { offset: 0, length: 16 });
    const bytes = head ? new Uint8Array(await new Response(head.body).arrayBuffer()) : new Uint8Array();
    if (!head || !sniffMatches(type, bytes)) {
      await ctx.files.remove(key);
      return json({ ok: false, reason: 'type' }, 415);
    }
    size = head.size;
  }
  const rawName = (ctx.url.searchParams.get('name') ?? '').slice(0, 200);
  const title =
    rawName
      .replace(/\.[A-Za-z0-9]{1,5}$/, '')
      .replace(/[_\s]+/g, ' ')
      .trim()
      .slice(0, 120) || 'Untitled';
  await ctx.db.run(
    'INSERT INTO files (id, wedding_id, kind, title, storage_key, content_type, size_bytes, client_visible, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    weddingId,
    spec.kind,
    title,
    key,
    type,
    size,
    bride || ctx.url.searchParams.get('visible') === '1' ? 1 : 0,
    ctx.session.user.id,
    now(),
  );
  await audit(ctx, 'file.upload', { weddingId, targetId: id, detail: `${spec.kind} ${size} bytes` });
  return json({ ok: true, id });
}

async function addLink(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  const title = field(ctx.form, 'title', 120);
  const raw = field(ctx.form, 'url', 500);
  let url: URL | null = null;
  try {
    url = new URL(raw);
  } catch {
    url = null;
  }
  if (!title || !url || url.protocol !== 'https:')
    return redirect(`/admin/weddings/${w.id}/inspiration?m=bad-input`);
  const id = newId();
  await ctx.db.run(
    `INSERT INTO files (id, wedding_id, kind, title, url, client_visible, uploaded_by, created_at) VALUES (?, ?, 'link', ?, ?, ?, ?, ?)`,
    id,
    w.id,
    title,
    url.toString(),
    field(ctx.form, 'visible') === '1' ? 1 : 0,
    ctx.session.user.id,
    now(),
  );
  await audit(ctx, 'file.link', { weddingId: w.id, targetId: id });
  return redirect(`/admin/weddings/${w.id}/inspiration?m=uploaded`);
}

const backTo = (f: { wedding_id: string | null }) =>
  f.wedding_id ? `/admin/weddings/${f.wedding_id}/inspiration` : '/admin/settings';

async function fileVisibility(ctx: AuthedCtx) {
  const f = await ctx.db.first<FileRow>(
    'UPDATE files SET client_visible = 1 - client_visible WHERE id = ? AND deleted_at IS NULL RETURNING *',
    ctx.params.fileId ?? '',
  );
  if (!f) return notFound();
  await audit(ctx, f.client_visible ? 'file.show' : 'file.hide', { weddingId: f.wedding_id, targetId: f.id });
  return redirect(`${backTo(f)}?m=saved`);
}

async function fileDelete(ctx: AuthedCtx) {
  const f = await ctx.db.first<FileRow>(
    'UPDATE files SET deleted_at = ?, client_visible = 0 WHERE id = ? AND deleted_at IS NULL RETURNING *',
    now(),
    ctx.params.fileId ?? '',
  );
  if (!f) return notFound();
  if (f.storage_key) await ctx.files.remove(f.storage_key);
  await audit(ctx, 'file.delete', { weddingId: f.wedding_id, targetId: f.id });
  return redirect(`${backTo(f)}?m=removed`);
}

async function adminFile(ctx: AuthedCtx) {
  const f = await ctx.db.first<FileRow>(
    'SELECT * FROM files WHERE id = ? AND deleted_at IS NULL',
    ctx.params.fileId ?? '',
  );
  if (!f?.storage_key || !f.content_type) return notFound();
  return serveStored(ctx, f.storage_key, f.content_type, `${f.title}.${extOf(f.content_type)}`);
}

// ── Agreement ─────────────────────────────────────────────────────────────────
const AGREEMENT_CHIP: Record<Agreement['status'], SafeHtml> = {
  draft: chip('Draft · not visible to bride', 'muted'),
  sent: chip('Sent · awaiting signature', 'solid'),
  signed: chip('Signed', 'ok'),
  superseded: chip('Replaced by a newer version', 'muted'),
  void: chip('Withdrawn', 'muted'),
};

export function signingNote(mode: 'disabled' | 'demo' | 'live', forClient: boolean) {
  if (mode === 'disabled')
    return html`<p class="notice">${forClient ? 'Online signing is not available yet. Leti will let you know how to sign.' : 'Signing is switched off. A sent agreement can be read by the bride, but nobody can sign until the agreement wording and e-signature method have been legally reviewed and signing is switched on.'}</p>`;
  if (mode === 'demo')
    return html`<p class="notice">This preview shows how signing will feel, using sample data. A signature made here is a demonstration only and is not legally binding.</p>`;
  return '';
}

async function agreementTab(ctx: AuthedCtx, w: Wedding) {
  const filled = prefill(w);
  const [agreements, signatures, responses, uploads, letiSigs] = await Promise.all([
    ctx.db.all<Agreement>('SELECT * FROM agreements WHERE wedding_id = ? ORDER BY version DESC', w.id),
    ctx.db.all<Signature>('SELECT * FROM signatures WHERE wedding_id = ?', w.id),
    ctx.db.all<{ agreement_id: string; comment: string; created_at: string }>(
      `SELECT agreement_id, comment, created_at FROM agreement_responses WHERE wedding_id = ? AND decision = 'declined' ORDER BY created_at DESC`,
      w.id,
    ),
    ctx.db.all<{ target_id: string }>(
      `SELECT target_id FROM audit_log WHERE wedding_id = ? AND action = 'agreement.upload'`,
      w.id,
    ),
    ctx.db.all<ProviderSignature>('SELECT * FROM provider_signatures WHERE wedding_id = ?', w.id),
  ]);
  const signForm = (a: Agreement, action: 'countersign', label: string, confirm: string) =>
    html`<form method="post" action="/admin/agreements/${a.id}/${action}" class="sign-inline">
      ${csrfField(ctx)}
      <label class="field"><span>Your signature (type your full name)</span><input name="signer_name" value="${ctx.session.user.name}" maxlength="120" required autocomplete="name" /></label>
      <label class="check"><input type="checkbox" name="consent" value="yes" required /><span>${CONSENT_TEXT}</span></label>
      <button class="btn btn-ink btn-sm" data-confirm="${confirm}">${label}</button>
    </form>`;
  const uploadedIds = new Set(uploads.map((u) => u.target_id));
  const hasSigned = agreements.some((a) => a.kind === 'agreement' && a.status === 'signed');
  const act = (a: Agreement, action: string, label: string, cls: string, confirm = '') =>
    html`<form method="post" action="/admin/agreements/${a.id}/${action}">${csrfField(ctx)}<button class="btn ${cls} btn-xs" ${confirm ? html`data-confirm="${confirm}"` : ''}>${label}</button></form>`;
  const content = html`
    <div class="grid-2 grid-wide-left">
      <section class="card">
        <p class="eyebrow">Agreements &amp; important details</p>
        <h2>Her agreement</h2>
        ${w.client_user_id ? '' : html`<p class="notice">${w.bride_name} isn’t in the portal yet. When you send a contract, her portal invitation goes out automatically with it.</p>`}
        <p class="muted">Each upload is a numbered version. Once sent, a version can never be edited — changed terms always mean a new version and a new signature.</p>
        ${
          agreements.length === 0
            ? html`<div class="empty"><p class="empty-title">No agreement yet</p><p>Upload the final, approved PDF when it is ready.</p></div>`
            : html`<ul class="docs">
              ${agreements.map((a) => {
                const sig = signatures.find((s) => s.agreement_id === a.id);
                return html`<li class="doc">
                  <span class="doc-ico">${icon('pdf')}</span>
                  <div class="doc-body">
                    <p class="doc-title">${a.title} <span class="muted">· Version ${a.version}</span></p>
                    <p class="muted">Uploaded ${shortStamp(a.created_at)} · ${fileSize(a.size_bytes)}${a.sent_at ? ` · Sent ${shortStamp(a.sent_at)}` : ''}${sig ? ` · Signed ${shortStamp(sig.signed_at)} by ${sig.signer_name}` : ''}</p>
                    <p class="digest" title="SHA-256 fingerprint of the exact document">SHA-256 ${a.sha256}</p>
                    <div class="btn-row">
                      ${a.kind === 'amendment' ? chip('Amendment') : uploadedIds.has(a.id) ? chip('Uploaded PDF · not filled in', 'warn') : chip('Filled in from her profile', 'ok')}${responses.some((r) => r.agreement_id === a.id) && a.status === 'sent' ? chip('Declined by bride', 'warn') : AGREEMENT_CHIP[a.status]}${sig?.mode === 'demo' ? chip('Demonstration signature', 'warn') : ''}
                      <a class="btn btn-line btn-xs" href="/admin/agreements/${a.id}/document" target="_blank" rel="noopener">${a.status === 'signed' ? 'Signed copy' : 'View'}</a>
                      ${sig ? html`<a class="btn btn-line btn-xs" href="/admin/agreements/${a.id}/record" target="_blank" rel="noopener">Signature record</a>` : ''}
                      ${a.status === 'draft' ? html`${act(a, 'delete', 'Delete draft', 'btn-line', 'Delete this draft?')}` : ''}
                      ${a.status === 'sent' ? act(a, 'resend', 'Resend to bride', 'btn-line') : ''}
                      ${a.status === 'sent' ? act(a, 'void', 'Retract', 'btn-line', 'Retract this? The bride will no longer be able to sign it.') : ''}
                    </div>
                    ${(() => {
                      const mine = letiSigs.find((x) => x.agreement_id === a.id);
                      if (mine)
                        return html`<p class="sig-ok">✓ You signed ${shortStamp(mine.signed_at)}${sig ? html` · ✓ ${sig.signer_name} signed ${shortStamp(sig.signed_at)} — fully signed` : html` · waiting for her signature`}</p>`;
                      // The bride signs first; Leti countersigns after.
                      if (a.status === 'draft')
                        return act(
                          a,
                          'send',
                          'Send to bride',
                          'btn-ink',
                          uploadedIds.has(a.id)
                            ? 'This is a PDF you uploaded — her details are NOT filled in. Send it anyway?'
                            : 'Send this version to the bride to sign? It will be locked.',
                        );
                      if (a.status === 'sent')
                        return html`<p class="muted">Waiting for her signature. Once she signs, you’ll countersign here.</p>`;
                      if (a.status === 'signed' && !sig)
                        return html`<p class="sig-ok">✓ Signed contract on file</p>`;
                      if (a.status === 'signed')
                        return html`<p class="sig-need">She signed — add your signature</p>${signForm(a, 'countersign', 'Countersign as Leti Silva Beauty', 'Add your signature to this document?')}`;
                      return '';
                    })()}
                    ${responses
                      .filter((r) => r.agreement_id === a.id)
                      .map(
                        (r) =>
                          html`<p class="decline-note"><b>She declined ${shortStamp(r.created_at)}:</b> “${r.comment}”<br /><span class="muted">Retract this version and send an updated one — or message her to talk it through.</span></p>`,
                      )}
                  </div>
                </li>`;
              })}
            </ul>`
        }
      </section>
      <div class="stack">
        <section class="card" id="amend">
          <p class="eyebrow">Changes after signing</p>
          <h2>Write an amendment</h2>
          ${
            hasSigned
              ? html`<p class="muted">Her signed contract is locked. Write what is being added or changed — the portal turns it into an “Amendment” page for her to review and sign (or decline with comments). It is saved as a draft first.</p>
                <form method="post" action="/admin/weddings/${w.id}/amendments" class="stack">
                  ${csrfField(ctx)}
                  <label class="field"><span>What is changing</span><textarea name="text" rows="6" maxlength="6000" required placeholder="For example: Add bridal touch-up services for the mother of the bride at $150. New total: $1,500."></textarea></label>
                  <div class="btn-row">
                    <button class="btn btn-ink" ${ctx.cfg.fileBackend === 'none' ? html`disabled` : ''}>Save amendment as draft</button>
                    <button class="btn btn-line" formmethod="get" formaction="/admin/weddings/${w.id}/amendments/preview" formtarget="_blank" formnovalidate>Preview PDF</button>
                  </div>
                </form>`
              : html`<p class="muted">Amendments become available once she has signed her contract. Until then, you can simply prepare a new version below and send that instead.</p>`
          }
        </section>
        ${
          hasSigned
            ? '' // Her contract is signed: changes go in an amendment, so no new agreement here.
            : html`        <section class="card">
          <p class="eyebrow">From your agreement</p>
          <h2>Prepare her agreement</h2>
          <p class="muted">Your Bridal Services Agreement, filled in with her details. Everything below comes from her profile. Check it, complete the rest, and save. It is saved as a draft for you to review before sending.</p>
          ${
            ctx.cfg.fileBackend === 'none'
              ? html`<p class="notice">File storage is not switched on yet, so agreements cannot be saved. You can still preview the filled agreement.</p>`
              : ''
          }
          <form method="post" action="/admin/weddings/${w.id}/agreements/template" class="stack" data-template-form>
            ${csrfField(ctx)}
            <div class="form-grid">
              ${CONTRACT_FIELDS.map(({ key, label }) => html`<label class="field"><span>${label}</span><input name="${key}" value="${filled[key] ?? ''}" maxlength="160" /></label>`)}
            </div>
            <div class="btn-row">
              <button class="btn btn-ink" ${ctx.cfg.fileBackend === 'none' ? html`disabled` : ''}>Save as draft</button>
              <button class="btn btn-line" formmethod="get" formaction="/admin/weddings/${w.id}/agreements/template/preview" formtarget="_blank">Preview PDF</button>
            </div>
          </form>
        </section>
        <details class="card upload-alt">
          <summary><span class="eyebrow">Other option</span> Upload your own PDF instead</summary>
          <p class="notice">An uploaded PDF is sent exactly as it is — her details are <b>not</b> filled in. For the usual contract, use “Prepare her agreement” above.</p>
          ${
            ctx.cfg.fileBackend === 'none'
              ? html`<p class="notice">File storage is not switched on yet, so uploads are unavailable.</p>`
              : html`<form method="post" action="/admin/weddings/${w.id}/agreements" enctype="multipart/form-data" class="stack">
                ${csrfField(ctx)}
                <label class="field"><span>Title</span><input name="title" value="Bridal Service Agreement" maxlength="120" required /></label>
                <label class="field"><span>PDF (up to ${fileSize(AGREEMENT_LIMIT)})</span><input type="file" name="document" accept="application/pdf" required /></label>
                <label class="check"><input type="checkbox" name="signed" value="1" /><span>This contract is already signed — keep it on file as final (she won’t be asked to sign again)</span></label>
                <button class="btn btn-ink">Save</button>
              </form>`
          }
        </details>`
        }
        <section class="card">
          <p class="eyebrow">How signing works</p>
          <h2>Simple. Personal. Secure.</h2>
          <p class="muted">You send the exact document. She reads it, confirms her consent and types her name. The portal stores the document’s fingerprint, who signed, when and from where.</p>
          ${signingNote(ctx.cfg.signingMode, false)}
        </section>
      </div>
    </div>`;
  return profilePage(ctx, w, 'agreement', content);
}

async function agreementUpload(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  const back = `/admin/weddings/${w.id}/agreement`;
  if (ctx.files.backend === 'none') return redirect(`${back}?m=no-storage`);
  const file = ctx.form?.get('document');
  const title = field(ctx.form, 'title', 120) || 'Bridal Service Agreement';
  if (!file || typeof file === 'string' || file.size === 0 || file.size > AGREEMENT_LIMIT)
    return redirect(`${back}?m=bad-file`);
  const buf = await file.arrayBuffer();
  if (!sniffMatches('application/pdf', new Uint8Array(buf.slice(0, 16))))
    return redirect(`${back}?m=bad-file`);
  if (field(ctx.form, 'signed') !== '1') return saveDraft(ctx, w, title, buf, 'agreement.upload');
  // Already signed outside the portal (an existing booking): stored as the final, signed
  // contract — nothing for her to sign; amendments work as usual.
  const res = await saveDraft(ctx, w, title, buf, 'agreement.upload');
  const a = await ctx.db.first<{ id: string }>(
    `SELECT id FROM agreements WHERE wedding_id = ? AND status = 'draft' ORDER BY version DESC LIMIT 1`,
    w.id,
  );
  if (!a) return res;
  const t = now();
  await ctx.db.run(`UPDATE agreements SET status = 'sent', sent_at = ? WHERE id = ?`, t, a.id);
  await ctx.db.run(`UPDATE agreements SET status = 'signed' WHERE id = ?`, a.id);
  await sendPortalLink(ctx, w);
  await audit(ctx, 'agreement.on_file', { weddingId: w.id, targetId: a.id });
  return redirect(`${back}?m=agreement-on-file`);
}

async function amendmentInput(ctx: AuthedCtx, w: Wedding) {
  const signed = await ctx.db.first<Agreement & { signed_at: string }>(
    `SELECT a.*, s.signed_at FROM agreements a JOIN signatures s ON s.agreement_id = a.id
      WHERE a.wedding_id = ? AND a.kind = 'agreement' AND a.status = 'signed' ORDER BY a.version DESC LIMIT 1`,
    w.id,
  );
  const count = await ctx.db.first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM agreements WHERE wedding_id = ? AND kind = 'amendment' AND status <> 'void'`,
    w.id,
  );
  const text = String(ctx.form?.get('text') ?? ctx.url.searchParams.get('text') ?? '')
    .trim()
    .slice(0, 6000);
  return { signed, number: (count?.n ?? 0) + 1, text };
}

async function amendmentBytes(w: Wedding, i: Awaited<ReturnType<typeof amendmentInput>>) {
  return amendmentPdf({
    number: i.number,
    brideName: w.bride_name,
    weddingDate: w.wedding_date,
    originalTitle: i.signed?.title ?? 'Bridal Services Agreement',
    originalSigned: i.signed?.signed_at ?? null,
    text: i.text,
  });
}

async function amendmentCreate(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  const back = `/admin/weddings/${w.id}/agreement`;
  if (ctx.files.backend === 'none') return redirect(`${back}?m=no-storage`);
  const i = await amendmentInput(ctx, w);
  if (i.text.length < 5) return redirect(`${back}?m=bad-input#amend`);
  return saveDraft(ctx, w, `Amendment No. ${i.number}`, await amendmentBytes(w, i), 'amendment.create', {
    kind: 'amendment',
    amendsId: i.signed?.id ?? null,
  });
}

async function amendmentPreview(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  const i = await amendmentInput(ctx, w);
  return new Response(await amendmentBytes(w, i), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': 'inline; filename="amendment-preview.pdf"',
    },
  });
}

/** Stores a new agreement version as a draft (not visible to the bride until sent). */
async function saveDraft(
  ctx: AuthedCtx,
  w: Wedding,
  title: string,
  buf: ArrayBuffer,
  action: string,
  amend: { kind: 'agreement' | 'amendment'; amendsId: string | null } = { kind: 'agreement', amendsId: null },
  amounts: { deposit: number | null; total: number | null; due: string | null } = {
    deposit: null,
    total: null,
    due: null,
  },
) {
  const back = `/admin/weddings/${w.id}/agreement`;
  const id = newId();
  const key = `weddings/${w.id}/agreements/${id}.pdf`;
  const put = await ctx.files.put(key, buf, 'application/pdf');
  if (!put.ok) return redirect(`${back}?m=bad-file`);
  await ctx.db.run(
    `INSERT INTO agreements (id, wedding_id, version, title, storage_key, sha256, size_bytes, status, created_by, created_at, kind, amends_id,
                             deposit_cents, total_cents, balance_due)
     SELECT ?1, ?2, COALESCE(MAX(version), 0) + 1, ?3, ?4, ?5, ?6, 'draft', ?7, ?8, ?9, ?10, ?11, ?12, ?13 FROM agreements WHERE wedding_id = ?2`,
    id,
    w.id,
    title,
    key,
    await sha256Hex(buf),
    buf.byteLength,
    ctx.session.user.id,
    now(),
    amend.kind,
    amend.amendsId,
    amounts.deposit,
    amounts.total,
    amounts.due,
  );
  await audit(ctx, action, { weddingId: w.id, targetId: id });
  return redirect(`${back}?m=agreement-added`);
}

/** Leti's own agreement, filled in with this bride's details, saved as a draft version. */
async function agreementFromTemplate(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  if (ctx.files.backend === 'none') return redirect(`/admin/weddings/${w.id}/agreement?m=no-storage`);
  const values: ContractValues = {};
  for (const { key } of CONTRACT_FIELDS) values[key] = field(ctx.form, key, 160);
  const pdf = await fillContract(values);
  // The amounts written in the contract set up her payment schedule when she signs.
  return saveDraft(ctx, w, 'Bridal Services Agreement', pdf, 'agreement.template', undefined, {
    deposit: firstAmount(values.deposit ?? ''),
    total: firstAmount(values.total ?? ''),
    due: balanceDueDate(w.wedding_date),
  });
}

/** "$1,350.00 (25%, non-refundable)" → 135000. The first dollar amount in a contract field. */
export function firstAmount(text: string): number | null {
  const m = /\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?/.exec(text);
  if (!m) return null;
  const cents = parseMoney(`${m[1]}${m[2] ?? ''}`);
  return cents && cents > 0 ? cents : null;
}

/** Preview the filled agreement without saving anything. */
async function templatePreview(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  const values: ContractValues = { ...prefill(w) };
  for (const { key } of CONTRACT_FIELDS) {
    const v = ctx.url.searchParams.get(key);
    if (v !== null) values[key] = v.slice(0, 160);
  }
  return new Response(await fillContract(values), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': 'inline; filename="agreement-preview.pdf"',
      'cache-control': 'private, no-store',
    },
  });
}

const getAgreement = (ctx: AuthedCtx) =>
  ctx.db.first<Agreement>('SELECT * FROM agreements WHERE id = ?', ctx.params.aid ?? '');

export interface ProviderSignature {
  agreement_id: string;
  signer_name: string;
  signer_email: string;
  document_sha256: string;
  signed_at: string;
}

/** Records Leti's signature on a contract (once). Returns an error message or ''. */
async function recordProviderSignature(ctx: AuthedCtx, a: Agreement): Promise<string> {
  const name = field(ctx.form, 'signer_name', 120);
  if (field(ctx.form, 'consent') !== 'yes' || name.length < 2) return 'sign-needed';
  const stored = await ctx.files.get(a.storage_key);
  const actual = stored ? await sha256Hex(await new Response(stored.body).arrayBuffer()) : '';
  if (actual !== a.sha256) return 'bad-file';
  await ctx.db.run(
    `INSERT INTO provider_signatures (id, agreement_id, wedding_id, signer_user_id, signer_name, signer_email, document_sha256, consent_text, ip, user_agent, signed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (agreement_id) DO NOTHING`,
    newId(),
    a.id,
    a.wedding_id,
    ctx.session.user.id,
    name,
    ctx.session.user.email,
    a.sha256,
    CONSENT_TEXT,
    ctx.ip,
    (ctx.req.headers.get('user-agent') ?? '').slice(0, 300),
    now(),
  );
  await audit(ctx, 'agreement.provider-sign', { weddingId: a.wedding_id, targetId: a.id });
  return '';
}

/** The document as downloaded: once anyone has signed, a signature page is added. */
export async function serveAgreementCopy(ctx: AuthedCtx, a: Agreement) {
  const [bride, leti] = await Promise.all([
    ctx.db.first<Signature>('SELECT * FROM signatures WHERE agreement_id = ?', a.id),
    ctx.db.first<ProviderSignature>('SELECT * FROM provider_signatures WHERE agreement_id = ?', a.id),
  ]);
  // ?original=1 always returns the exact signed bytes (their fingerprint is the evidence).
  if ((!bride && !leti) || ctx.url.searchParams.get('original') === '1')
    return serveStored(ctx, a.storage_key, 'application/pdf', `${a.title} v${a.version}.pdf`);
  const stored = await ctx.files.get(a.storage_key);
  if (!stored) return notFound();
  const lines = [
    ...(leti
      ? [
          {
            role: 'Leti Silva Beauty',
            name: leti.signer_name,
            email: leti.signer_email,
            signedAt: leti.signed_at,
          },
        ]
      : []),
    ...(bride
      ? [{ role: 'Bride', name: bride.signer_name, email: bride.signer_email, signedAt: bride.signed_at }]
      : []),
  ];
  try {
    const bytes = await withSignaturePage(await new Response(stored.body).arrayBuffer(), {
      title: a.title,
      version: a.version,
      sha256: a.sha256,
      lines,
    });
    const name = `${a.title} v${a.version}${bride && leti ? ' (signed)' : ''}.pdf`.replace(
      /[^\w .()-]+/g,
      '_',
    );
    return new Response(bytes, {
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `inline; filename="${name}"`,
        'cache-control': 'private, no-store',
      },
    });
  } catch {
    // A PDF the library cannot rewrite is still served exactly as signed.
    return serveStored(ctx, a.storage_key, 'application/pdf', `${a.title} v${a.version}.pdf`);
  }
}

async function agreementCountersign(ctx: AuthedCtx) {
  const a = await getAgreement(ctx);
  // Countersigning comes after the bride has signed.
  if (!a || a.status !== 'signed') return notFound();
  const err = await recordProviderSignature(ctx, a);
  return redirect(`/admin/weddings/${a.wedding_id}/agreement?m=${err || 'provider-signed'}`);
}

/** "Your contract is ready": email with her lasting sign-in link + a bell notice. */
async function contractReady(
  ctx: AuthedCtx,
  w: Wedding & { client_user_id: string },
  a: Agreement,
  dedupeKey?: string,
) {
  const mail = agreementReadyMail(
    w.bride_email,
    firstName(w.bride_name),
    await brideLink(ctx, w.client_user_id, '/my/agreement'),
    w.id,
    a.id,
  );
  ctx.defer(sendMail(ctx, dedupeKey ? { ...mail, dedupeKey } : mail));
  ctx.defer(
    notifyBride(ctx, ctx.env.PUBLIC_ORIGIN || ctx.url.origin, w.id, {
      kind: 'agreement_ready',
      title: a.kind === 'amendment' ? `${a.title} is ready to review` : 'Your contract is ready to sign',
      body: 'Read it, then sign or decline with comments — all inside your portal.',
      href: '/my/agreement',
    }),
  );
}

/** Sends a contract she already has again: her invitation if she isn't in the portal
 *  yet, otherwise a fresh "ready to sign" email and bell notice. */
async function agreementResend(ctx: AuthedCtx) {
  const a = await getAgreement(ctx);
  if (!a || a.status !== 'sent') return notFound();
  const w = await getWedding(ctx.db, a.wedding_id);
  if (!w) return notFound();
  const uid = await ensureBrideAccount(ctx.db, w);
  if (!uid) return redirect(`/admin/weddings/${w.id}/agreement?m=bride-email-taken`);
  await contractReady(ctx, { ...w, client_user_id: uid }, a, `agreement-ready:${a.id}:${Date.now()}`);
  await audit(ctx, 'agreement.resend', { weddingId: w.id, targetId: a.id });
  return redirect(`/admin/weddings/${w.id}/agreement?m=agreement-resent`);
}

async function agreementSend(ctx: AuthedCtx) {
  const a = await getAgreement(ctx);
  if (!a) return notFound();
  if (a.status !== 'draft') return redirect(`/admin/weddings/${a.wedding_id}/agreement`);
  const w = await getWedding(ctx.db, a.wedding_id);
  if (!w) return notFound();
  // Her portal opens with her contract: her account is set up (or her existing one
  // linked) before anything is locked, and the email's link signs her straight in.
  const uid = await ensureBrideAccount(ctx.db, w);
  if (!uid) return redirect(`/admin/weddings/${w.id}/agreement?m=bride-email-taken`);
  // The bride signs first; Leti countersigns once she has.
  const t = now();
  // One transaction: the previous unsigned version stops being current as this one is locked.
  const [, sent] = await ctx.db.batch([
    stmt(
      `UPDATE agreements SET status = 'superseded' WHERE wedding_id = ? AND status = 'sent' AND id <> ? AND kind = ?`,
      a.wedding_id,
      a.id,
      a.kind,
    ),
    stmt(
      `UPDATE agreements SET status = 'sent', sent_at = ? WHERE id = ? AND status = 'draft' RETURNING id`,
      t,
      a.id,
    ),
  ]);
  if (!sent?.length) return redirect(`/admin/weddings/${a.wedding_id}/agreement?m=bad-input`);
  await contractReady(ctx, { ...w, client_user_id: uid }, a);
  await audit(ctx, 'agreement.send', {
    weddingId: a.wedding_id,
    targetId: a.id,
    detail: `v${a.version} sha256 ${a.sha256}`,
  });
  return redirect(`/admin/weddings/${a.wedding_id}/agreement?m=agreement-sent`);
}

async function agreementVoid(ctx: AuthedCtx) {
  const a = await getAgreement(ctx);
  if (!a) return notFound();
  await ctx.db.run(`UPDATE agreements SET status = 'void' WHERE id = ? AND status = 'sent'`, a.id);
  await audit(ctx, 'agreement.void', { weddingId: a.wedding_id, targetId: a.id });
  return redirect(`/admin/weddings/${a.wedding_id}/agreement?m=agreement-void`);
}

async function agreementDelete(ctx: AuthedCtx) {
  const a = await getAgreement(ctx);
  if (!a) return notFound();
  const gone = await ctx.db.first(
    `DELETE FROM agreements WHERE id = ? AND status = 'draft' RETURNING id`,
    a.id,
  );
  if (gone) await ctx.files.remove(a.storage_key);
  await audit(ctx, 'agreement.delete-draft', { weddingId: a.wedding_id, targetId: a.id });
  return redirect(`/admin/weddings/${a.wedding_id}/agreement?m=${gone ? 'removed' : 'bad-input'}`);
}

async function agreementDocument(ctx: AuthedCtx) {
  const a = await getAgreement(ctx);
  if (!a) return notFound();
  return serveAgreementCopy(ctx, a);
}

/** Printable evidence page for a signature. Used by Leti and by the bride who signed. */
export function signatureRecord(a: Agreement, s: Signature, w: Wedding) {
  return page(
    plainDocument(
      'Signature record',
      html`<main class="gate-card record">
        <p class="brand-name">Leti Silva</p>
        <p class="brand-tag">The Bridal Atelier</p>
        <h1>Signature record</h1>
        ${s.mode === 'demo' ? html`<p class="notice">Demonstration signature made with sample data. Not legally binding.</p>` : ''}
        ${details([
          ['Document', `${a.title} · Version ${a.version}`],
          ['Wedding', `${w.bride_name} · ${longDate(w.wedding_date)}`],
          ['Signed by', `${s.signer_name} (${s.signer_email})`],
          ['Signed at', `${s.signed_at} (UTC)`],
          ['Document fingerprint (SHA-256)', s.document_sha256],
          ['Network address', s.ip || '—'],
          ['Browser', s.user_agent || '—'],
          ['Consent given', s.consent_text],
        ])}
        <p class="muted">The fingerprint identifies the exact document that was signed. Any change to the file, however small, produces a different fingerprint.</p>
      </main>`,
    ),
  );
}

async function agreementRecord(ctx: AuthedCtx) {
  const a = await getAgreement(ctx);
  if (!a) return notFound();
  const [s, w] = await Promise.all([
    ctx.db.first<Signature>('SELECT * FROM signatures WHERE agreement_id = ?', a.id),
    getWedding(ctx.db, a.wedding_id),
  ]);
  if (!s || !w)
    return messagePage('Not signed yet', 'This agreement has no signature record.', 404, {
      href: `/admin/weddings/${a.wedding_id}/agreement`,
      label: 'Back to the agreement',
    });
  return signatureRecord(a, s, w);
}

// ── Payments ──────────────────────────────────────────────────────────────────
const CHARGE_KINDS: Record<Charge['kind'], string> = {
  retainer: 'Retainer',
  balance: 'Balance',
  adjustment: 'Adjustment',
  other: 'Other',
};

async function paymentsTab(ctx: AuthedCtx, w: Wedding) {
  const l = await ledgerFor(ctx.db, w.id);
  const post = (action: string, label: string, confirm: string) =>
    html`<form method="post" action="${action}">${csrfField(ctx)}<button class="btn btn-line btn-xs" data-confirm="${confirm}">${label}</button></form>`;
  const retainerHint = w.quote_cents
    ? `25% of the reviewed quote is ${money(Math.round(w.quote_cents * 0.25))}.`
    : 'Set a reviewed quote on the Wedding tab to see the 25% retainer figure.';
  const content = html`
    ${ledgerSummary(l, w.quote_cents, w.wedding_date)}
    <div class="grid-2 grid-wide-left">
      <div class="stack">
        <section class="card">
          <p class="eyebrow">Schedule</p>
          <h2>Retainer and balances</h2>
          ${chargeTable(l, (c) => post(`/admin/charges/${c.id}/void`, 'Remove', `Remove “${c.label}” from the schedule?`))}
        </section>
        <section class="card">
          <p class="eyebrow">Receipts</p>
          <h2>Payments received</h2>
          ${receiptTable(l, (r) => html`<a class="btn btn-line btn-xs" href="/admin/weddings/${w.id}/receipts/${r.id}" target="_blank" rel="noopener">Receipt</a>${(r as { proof_key?: string | null }).proof_key ? html`<a class="btn btn-line btn-xs" href="/admin/weddings/${w.id}/receipts/${r.id}/proof" target="_blank" rel="noopener">Their receipt</a>` : ''}${r.source === 'manual' ? post(`/admin/receipts/${r.id}/void`, 'Void', 'Void this recorded payment?') : ''}`)}

        </section>
      </div>
      <div class="stack">
        <section class="card">
          <p class="eyebrow">Add to schedule</p>
          <h2>Retainer, balance or adjustment</h2>
          <form method="post" action="/admin/weddings/${w.id}/charges" class="stack">
            ${csrfField(ctx)}
            <label class="field"><span>Type</span><select name="kind">${Object.entries(CHARGE_KINDS).map(([k, label]) => html`<option value="${k}">${label}</option>`)}</select></label>
            <label class="field"><span>Description</span><input name="label" maxlength="120" placeholder="e.g. Retainer to reserve the date" /></label>
            <label class="field"><span>Amount (USD)</span><input name="amount" inputmode="decimal" required /><small>${retainerHint} Use a negative amount only for an adjustment.</small></label>
            <label class="field"><span>Due date (optional)</span><input type="date" name="due_date" /></label>
            <button class="btn btn-ink">Add</button>
          </form>
        </section>
        <section class="card">
          <p class="eyebrow">Record a payment</p>
          <h2>Received outside the portal</h2>
          <form method="post" action="/admin/weddings/${w.id}/receipts" enctype="multipart/form-data" class="stack">
            ${csrfField(ctx)}
            <label class="field"><span>Amount (USD)</span><input name="amount" inputmode="decimal" required /></label>
            <label class="field"><span>Date received</span><input type="date" name="received_on" value="${todayIso()}" required /></label>
            <label class="field"><span>How it was paid</span><input name="method" maxlength="60" placeholder="e.g. GlossGenius, Venmo, cash" /></label>
            <label class="field"><span>Their receipt (optional)</span><input type="file" name="proof" accept="image/jpeg,image/png,image/webp,application/pdf" /><small>A photo or PDF of the GlossGenius (or other) receipt — kept with this payment.</small></label>
            <label class="field"><span>Applies to</span>
              <select name="charge_id"><option value="">Toward her balance (applied to the earliest amount due)</option>${l.charges.filter((c) => c.amount_cents > 0).map((c) => html`<option value="${c.id}">${c.label} · ${money(c.amount_cents)}</option>`)}</select>
            </label>
            <label class="field"><span>Note (optional)</span><input name="note" maxlength="200" /></label>
            <button class="btn btn-ink">Record payment</button>
          </form>
        </section>
        <p class="notice">Card payments ${ctx.cfg.stripeMode === 'disabled' ? 'are not connected yet. No card details are collected anywhere in this portal.' : `are connected in ${ctx.cfg.stripeMode} mode.`}</p>
      </div>
    </div>`;
  return profilePage(ctx, w, 'payments', content);
}

async function addCharge(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  const back = `/admin/weddings/${w.id}/payments`;
  const kind = field(ctx.form, 'kind') as Charge['kind'];
  const amount = parseMoney(field(ctx.form, 'amount', 20));
  const due = field(ctx.form, 'due_date', 10);
  if (
    !(kind in CHARGE_KINDS) ||
    amount === null ||
    amount === 0 ||
    (amount < 0 && kind !== 'adjustment') ||
    (due && !isIsoDate(due))
  ) {
    return redirect(`${back}?m=bad-input`);
  }
  const id = newId();
  await ctx.db.run(
    'INSERT INTO charges (id, wedding_id, kind, label, amount_cents, due_date, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    w.id,
    kind,
    field(ctx.form, 'label', 120) || CHARGE_KINDS[kind],
    amount,
    due || null,
    ctx.session.user.id,
    now(),
  );
  await audit(ctx, 'charge.add', { weddingId: w.id, targetId: id, detail: `${kind} ${amount}` });
  return redirect(`${back}?m=charge-added`);
}

async function voidCharge(ctx: AuthedCtx) {
  const c = await ctx.db.first<Charge>(
    `UPDATE charges SET status = 'void' WHERE id = ? AND status = 'open' RETURNING *`,
    ctx.params.cid ?? '',
  );
  if (!c) return notFound();
  await audit(ctx, 'charge.void', { weddingId: c.wedding_id, targetId: c.id });
  return redirect(`/admin/weddings/${c.wedding_id}/payments?m=removed`);
}

async function addReceipt(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  const back = `/admin/weddings/${w.id}/payments`;
  const amount = parseMoney(field(ctx.form, 'amount', 20));
  const on = field(ctx.form, 'received_on', 10);
  const chargeId = field(ctx.form, 'charge_id', 40);
  if (amount === null || amount <= 0 || !isIsoDate(on)) return redirect(`${back}?m=bad-input`);
  if (
    chargeId &&
    !(await ctx.db.first(
      `SELECT 1 AS x FROM charges WHERE id = ? AND wedding_id = ? AND status = 'open'`,
      chargeId,
      w.id,
    ))
  ) {
    return redirect(`${back}?m=bad-input`);
  }
  const id = newId();
  // A hand-entered payment is recorded as manual + unverified. The database refuses any
  // other combination, so nothing typed here can ever be displayed as verified.
  await ctx.db.run(
    `INSERT INTO receipts (id, wedding_id, charge_id, amount_cents, source, verified, method, note, received_on, created_by, created_at)
     VALUES (?, ?, ?, ?, 'manual', 0, ?, ?, ?, ?, ?)`,
    id,
    w.id,
    chargeId || null,
    amount,
    field(ctx.form, 'method', 60),
    field(ctx.form, 'note', 200),
    on,
    ctx.session.user.id,
    now(),
  );
  // Her receipt from where she paid (photo or PDF), kept with the payment.
  const proof = ctx.form?.get('proof');
  if (proof && typeof proof !== 'string' && proof.size > 0 && proof.size <= PHOTO_LIMIT) {
    const type = proof.type.toLowerCase();
    const spec = UPLOAD_TYPES[type];
    const buf = await proof.arrayBuffer();
    if (
      spec &&
      (spec.kind === 'photo' || type === 'application/pdf') &&
      sniffMatches(type, new Uint8Array(buf.slice(0, 16)))
    ) {
      const key = `weddings/${w.id}/receipts/${id}.${spec.ext}`;
      if ((await ctx.files.put(key, buf, type)).ok)
        await ctx.db.run('UPDATE receipts SET proof_key = ?, proof_type = ? WHERE id = ?', key, type, id);
    }
  }
  await afterPayment(ctx, ctx.env.PUBLIC_ORIGIN || ctx.url.origin, w.id, amount, false);
  await audit(ctx, 'receipt.manual', { weddingId: w.id, targetId: id, detail: String(amount) });
  return redirect(`${back}?m=receipt-added`);
}

async function voidReceipt(ctx: AuthedCtx) {
  const r = await ctx.db.first<{ id: string; wedding_id: string }>(
    `UPDATE receipts SET voided_at = ? WHERE id = ? AND source = 'manual' AND voided_at IS NULL RETURNING id, wedding_id`,
    now(),
    ctx.params.rid ?? '',
  );
  if (!r) return notFound();
  await audit(ctx, 'receipt.void', { weddingId: r.wedding_id, targetId: r.id });
  return redirect(`/admin/weddings/${r.wedding_id}/payments?m=removed`);
}

export const recordTabs = { inspiration: inspirationTab, agreement: agreementTab, payments: paymentsTab };

export function registerRecords(r: Router) {
  r.admin('POST', '/admin/weddings/:id/files', (ctx) => upload(ctx, ctx.params.id ?? ''));
  r.admin('GET', '/admin/weddings/:id/receipts/:rid/proof', async (ctx) => {
    const p = await ctx.db.first<{ proof_key: string; proof_type: string }>(
      'SELECT proof_key, proof_type FROM receipts WHERE id = ? AND wedding_id = ? AND proof_key IS NOT NULL',
      ctx.params.rid ?? '',
      ctx.params.id ?? '',
    );
    return p ? serveStored(ctx, p.proof_key, p.proof_type, 'receipt') : notFound();
  });
  r.admin('GET', '/admin/weddings/:id/receipts/:rid', async (ctx) => {
    const bytes = await receiptPdf(ctx.db, ctx.params.rid ?? '', ctx.params.id ?? '');
    if (!bytes) return notFound();
    return new Response(bytes, {
      headers: { 'content-type': 'application/pdf', 'cache-control': 'private, no-store' },
    });
  });
  r.admin('POST', '/admin/studio/files', (ctx) => upload(ctx, null));
  r.admin('POST', '/admin/weddings/:id/links', addLink);
  r.admin('GET', '/admin/files/:fileId', adminFile);
  r.admin('POST', '/admin/files/:fileId/visibility', fileVisibility);
  r.admin('POST', '/admin/files/:fileId/delete', fileDelete);
  r.admin('POST', '/admin/weddings/:id/agreements', agreementUpload);
  r.admin('POST', '/admin/weddings/:id/agreements/template', agreementFromTemplate);
  r.admin('GET', '/admin/weddings/:id/agreements/template/preview', templatePreview);
  r.admin('GET', '/admin/agreements/:aid/document', agreementDocument);
  r.admin('GET', '/admin/agreements/:aid/record', agreementRecord);
  r.admin('POST', '/admin/agreements/:aid/send', agreementSend);
  r.admin('POST', '/admin/agreements/:aid/resend', agreementResend);
  r.admin('POST', '/admin/agreements/:aid/countersign', agreementCountersign);
  r.admin('POST', '/admin/weddings/:id/amendments', amendmentCreate);
  r.admin('GET', '/admin/weddings/:id/amendments/preview', amendmentPreview);
  r.admin('POST', '/admin/agreements/:aid/void', agreementVoid);
  r.admin('POST', '/admin/agreements/:aid/delete', agreementDelete);
  r.admin('POST', '/admin/weddings/:id/charges', addCharge);
  r.admin('POST', '/admin/charges/:cid/void', voidCharge);
  r.admin('POST', '/admin/weddings/:id/receipts', addReceipt);
  r.admin('POST', '/admin/receipts/:rid/void', voidReceipt);
}

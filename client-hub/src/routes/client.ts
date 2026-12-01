// The bride's portal. READ-ONLY by design: the only things a bride can change are
// (1) signing an agreement Leti has sent her, when signing is switched on, and
// (2) eventually paying through Stripe-hosted checkout.
//
// Isolation rule: no route here takes a wedding id. Her wedding is always looked up
// from her own signed-in user id (weddingForClient), and every file, agreement and
// payment query is additionally constrained to that wedding — so changing an id in the
// address bar can only ever produce "not found".
import { brideLink } from '../auth';
import { balanceDueDate } from '../contract';
import { sha256Hex } from '../crypto';
import { newId, now, stmt } from '../db';
import { scheduleFromContract } from '../deposit';
import { agreementSignedMail, sendMail } from '../email';
import { fileSize, firstName, longDate, money, parseMoney, shortStamp } from '../format';
import { html } from '../html';
import { type AuthedCtx, field, messagePage, notFound, page, type Router, redirect } from '../http';
import { chip, csrfField, details, icon, reviewCard, shell, signOutButton } from '../layout';
import {
  type Agreement,
  audit,
  balanceLeft,
  type FileRow,
  filesForClient,
  getSettings,
  journeyFor,
  ledgerFor,
  type Signature,
  type Wedding,
  weddingForClient,
} from '../model';
import { notifyAdmins } from '../notify';
import { receiptPdf } from '../receipt';
import { createCheckout } from '../stripe';
import {
  chargeTable,
  fileTile,
  hero,
  journeyTrack,
  ledgerSummary,
  partyLabel,
  receiptTable,
  whenWhere,
} from '../views';
import { avatarEditor } from './account';
import { picksCard, productsFor } from './extras';
import {
  CONSENT_TEXT,
  serveAgreementCopy,
  serveStored,
  signatureRecord,
  signingNote,
  upload,
} from './records';
import { readTimeline } from './timeline';

const noWedding = () =>
  messagePage(
    'Your portal is being prepared',
    'Leti has not finished setting up your wedding yet. Please check back soon.',
    200,
    { href: '/my', label: 'Try again' },
  );

type WithWedding = (ctx: AuthedCtx, w: Wedding) => Promise<Response> | Response;
/** Resolves the signed-in bride's own wedding before running the handler. */
const mine = (handler: WithWedding) => async (ctx: AuthedCtx) => {
  const w = await weddingForClient(ctx.db, ctx.session.user.id);
  return w ? handler(ctx, w) : noWedding();
};

function timelineStatus(w: Wedding) {
  const t = readTimeline(w);
  if (t.complete) return '✓ Your makeup timeline is complete — view or download it →';
  if (t.sent)
    return `${w.ceremony_time ? `Ceremony ${w.ceremony_time}. ` : ''}Your makeup timeline is ready — add who’s in each time slot →`;
  if (w.ceremony_time) return `Ceremony ${w.ceremony_time}. Leti is preparing your makeup timeline →`;
  return 'Add your ceremony time and when your photographer needs everyone ready →';
}

async function myWedding(ctx: AuthedCtx, w: Wedding) {
  const [s, pending, picks] = await Promise.all([
    getSettings(ctx.db),
    ctx.db.first<{ id: string }>(
      `SELECT id FROM agreements WHERE wedding_id = ? AND status = 'sent' LIMIT 1`,
      w.id,
    ),
    productsFor(ctx, w.id),
  ]);
  const body = html`
    <div class="page-head">
      <p class="eyebrow">A private place for your wedding</p>
      ${w.date_reserved ? chip('Reserved', 'ok') : chip('In planning')}
    </div>
    ${hero({
      eyebrow: `Welcome, ${firstName(w.bride_name)}`,
      title: html`Your day, <em>beautifully planned.</em>`,
      sub: whenWhere(w),
      image: '/img/hero-bride.jpg',
    })}
    ${journeyTrack(await journeyFor(ctx.db, w))}
    <a class="card card-link tl-cta" href="/my/timeline"><p class="eyebrow">Wedding day</p><h2>Your wedding-day timeline</h2><p class="muted">${timelineStatus(w)}</p></a>
    <div class="grid-2 grid-wide-left">
      <section>
        <p class="eyebrow">The beauty experience</p>
        <h2 class="section-title">Your wedding details</h2>
        <div class="card">
          ${details([
            ['Your date', longDate(w.wedding_date)],
            ['Venue', w.venue],
            ['Location', w.location],
            ['Getting ready', w.getting_ready],
            ['Ready-by time', w.ready_by],
            ['Your collection', w.collection],
            ['Makeup party', partyLabel(w.party_size)],
            ['Your quote', w.quote_cents === null ? 'Being prepared by Leti' : money(w.quote_cents)],
          ])}
          ${w.travel_notes ? html`<p class="eyebrow gap">Travel</p><p class="prose">${w.travel_notes}</p>` : ''}
        </div>
      </section>
      <section>
        <p class="eyebrow">Your next steps</p>
        <h2 class="section-title">What comes next</h2>
        <div class="card">
          <ul class="rows">
            ${w.client_notes ? html`<li class="row row-top"><span class="prose">${w.client_notes}</span></li>` : ''}
            ${pending ? html`<li class="row"><a href="/my/agreement">Your agreement is ready to review</a>${chip('For review', 'solid')}</li>` : ''}
            <li class="row"><a href="/my/inspiration">See your inspiration board</a>${icon('arrow')}</li>
            <li class="row"><a href="/my/payments">Review your payments</a>${icon('arrow')}</li>
          </ul>
          <p class="muted">Need to change something? Email <a class="text-link" href="mailto:${s.contact_email}">${s.contact_email}</a> and Leti will update your details.</p>
        </div>
      </section>
    </div>
    ${picksCard(picks)}`;
  return page(shell(ctx, { title: 'My wedding', active: 'wedding', body }));
}

async function myInspiration(ctx: AuthedCtx, w: Wedding) {
  const files = (await filesForClient(ctx.db, w.id)).filter(
    (f) => f.wedding_id !== null && f.kind !== 'document',
  );
  const me = ctx.session.user.id;
  const body = html`
    <div class="page-head"><p class="eyebrow">Photos &amp; videos</p></div>
    <p class="eyebrow eyebrow-ink">Your inspiration</p>
    <h1 class="page-title">Your photos &amp; videos</h1>
    <p class="lede">Add the looks you love — hair, makeup, dresses, anything that inspires you. Leti sees them right away and shares her own ideas here too.</p>
    ${
      ctx.cfg.fileBackend === 'none'
        ? ''
        : html`<section class="card">
            <form class="uploader stack" data-upload="/my/files" data-max="${ctx.files.maxBytes}">
              <label class="field"><span>Add your inspiration photos or short videos</span><input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm" required /></label>
              <button class="btn btn-ink">Add photos</button>
              <p class="upload-status" role="status"></p>
            </form>
          </section>`
    }
    ${
      files.length
        ? html`<div class="tiles">${files.map((f) =>
            fileTile(
              f,
              '/my/files',
              f.uploaded_by === me
                ? html`<span class="tile-meta">Shared by you</span><form method="post" action="/my/files/${f.id}/delete">${csrfField(ctx)}<button class="text-link" data-confirm="Remove this photo?">Remove</button></form>`
                : undefined,
            ),
          )}</div>`
        : html`<div class="empty"><p class="empty-title">Nothing here yet</p><p>Add your first inspiration photo above — Leti will add hers here too.</p></div>`
    }`;
  return page(shell(ctx, { title: 'Photos & videos', active: 'inspiration', body }));
}

/** Her own inspiration upload (photos/videos only, visible to her). Leti gets one bell
 *  notice per batch — not one per photo. */
async function myUpload(ctx: AuthedCtx, w: Wedding) {
  const res = await upload(ctx, w.id, true);
  if (res.ok) {
    const open = await ctx.db.first(
      `SELECT 1 AS x FROM notifications n JOIN users u ON u.id = n.user_id
        WHERE u.role = 'admin' AND n.kind = 'inspiration_added' AND n.wedding_id = ? AND n.read_at IS NULL`,
      w.id,
    );
    if (!open)
      ctx.defer(
        notifyAdmins(ctx, ctx.env.PUBLIC_ORIGIN || ctx.url.origin, {
          kind: 'inspiration_added',
          title: `${w.bride_name} added inspiration photos`,
          body: 'See them on her Inspiration tab.',
          href: `/admin/weddings/${w.id}/inspiration`,
          weddingId: w.id,
        }),
      );
  }
  return res;
}

/** She can remove only what she added herself. */
async function myFileDelete(ctx: AuthedCtx, w: Wedding) {
  const f = await ctx.db.first<{ id: string; storage_key: string | null }>(
    'SELECT id, storage_key FROM files WHERE id = ? AND wedding_id = ? AND uploaded_by = ? AND deleted_at IS NULL',
    ctx.params.fileId ?? '',
    w.id,
    ctx.session.user.id,
  );
  if (!f) return notFound();
  await ctx.db.run('UPDATE files SET deleted_at = ? WHERE id = ?', now(), f.id);
  if (f.storage_key) await ctx.files.remove(f.storage_key).catch(() => undefined);
  await audit(ctx, 'file.delete', { weddingId: w.id, targetId: f.id });
  return redirect('/my/inspiration?m=deleted-photo');
}

export function pdfResponse(bytes: Uint8Array | null) {
  if (!bytes) return notFound();
  return new Response(bytes, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': 'inline; filename="Leti Silva Beauty receipt.pdf"',
      'cache-control': 'private, no-store',
    },
  });
}

async function myFile(ctx: AuthedCtx, w: Wedding) {
  const f = await ctx.db.first<FileRow>(
    `SELECT * FROM files
      WHERE id = ? AND deleted_at IS NULL AND client_visible = 1 AND (wedding_id = ? OR wedding_id IS NULL)`,
    ctx.params.fileId ?? '',
    w.id,
  );
  if (!f?.storage_key || !f.content_type) return notFound();
  return serveStored(ctx, f.storage_key, f.content_type, f.title);
}

// ── Agreement ─────────────────────────────────────────────────────────────────
/** Only agreements Leti has actually sent (or that are signed) exist as far as a bride is concerned. */
const myAgreementById = (ctx: AuthedCtx, w: Wedding) =>
  ctx.db.first<Agreement>(
    `SELECT * FROM agreements WHERE id = ? AND wedding_id = ? AND status IN ('sent', 'signed')`,
    ctx.params.aid ?? '',
    w.id,
  );

async function myAgreement(ctx: AuthedCtx, w: Wedding) {
  const [agreements, signatures, docs, responses, letiSigs] = await Promise.all([
    ctx.db.all<Agreement>(
      `SELECT * FROM agreements WHERE wedding_id = ? AND status IN ('sent', 'signed') ORDER BY version DESC`,
      w.id,
    ),
    ctx.db.all<Signature>('SELECT * FROM signatures WHERE wedding_id = ?', w.id),
    filesForClient(ctx.db, w.id),
    ctx.db.all<{ agreement_id: string; decision: string; comment: string; created_at: string }>(
      'SELECT agreement_id, decision, comment, created_at FROM agreement_responses WHERE wedding_id = ? ORDER BY created_at DESC',
      w.id,
    ),
    ctx.db.all<{ agreement_id: string; signer_name: string; signed_at: string }>(
      'SELECT agreement_id, signer_name, signed_at FROM provider_signatures WHERE wedding_id = ?',
      w.id,
    ),
  ]);
  const declinedOf = (a: Agreement) =>
    responses.find((r) => r.agreement_id === a.id && r.decision === 'declined');
  // Every shared document: studio-wide guides first, then documents for her wedding.
  const guides = docs
    .filter((d) => d.kind === 'document')
    .sort((a, b) => Number(a.wedding_id !== null) - Number(b.wedding_id !== null));
  const toSign = agreements.find((a) => a.status === 'sent');
  const mode = ctx.cfg.signingMode;
  const body = html`
    <div class="page-head"><p class="eyebrow">Agreements &amp; important details</p></div>
    <p class="eyebrow eyebrow-ink">Everything in one place</p>
    <h1 class="page-title">Your documents</h1>
    <div class="grid-2 grid-wide-left">
      <section class="card">
        ${
          agreements.length + guides.length === 0
            ? html`<div class="empty"><p class="empty-title">Nothing to review yet</p><p>Your agreement will appear here as soon as Leti sends it.</p></div>`
            : html`<ul class="docs">
              ${guides.map(
                (g) =>
                  html`<li class="doc">
                    <span class="doc-ico">${icon('pdf')}</span>
                    <div class="doc-body">
                      <p class="doc-title">${g.title}</p>
                      <p class="muted">${g.wedding_id ? 'Your document' : 'Bride guide'} · ${fileSize(g.size_bytes)}</p>
                      <div class="btn-row">${chip('Reference')}<a class="btn btn-line btn-xs" href="/my/files/${g.id}" target="_blank" rel="noopener">Open</a></div>
                    </div>
                  </li>`,
              )}
              ${agreements.map((a) => {
                const sig = signatures.find((s) => s.agreement_id === a.id);
                return html`<li class="doc">
                  <span class="doc-ico">${icon('pdf')}</span>
                  <div class="doc-body">
                    <p class="doc-title">${a.title}</p>
                    <p class="muted">Version ${a.version} · sent ${shortStamp(a.sent_at)}${letiSigs.some((x) => x.agreement_id === a.id) ? ' · signed by Leticia' : ''}${sig ? ` · signed by you ${shortStamp(sig.signed_at)}` : ''}</p>
                    <div class="btn-row">
                      ${sig || a.status === 'signed' ? chip('Signed', 'ok') : declinedOf(a) ? chip('You declined', 'warn') : chip(a.kind === 'amendment' ? 'Amendment · for review' : 'For review', 'solid')}${sig?.mode === 'demo' ? chip('Demonstration', 'warn') : ''}
                      ${!sig && !declinedOf(a) && a.status === 'sent' && mode !== 'disabled' ? html`<a class="btn btn-ink btn-xs" href="/my/agreement/${a.id}/sign">Review &amp; sign or decline</a>` : ''}
                      <a class="btn btn-line btn-xs" href="/my/agreement/${a.id}/document" target="_blank" rel="noopener">${sig || a.status === 'signed' ? 'Download signed copy' : 'Read agreement'}</a>
                      ${sig ? html`<a class="btn btn-line btn-xs" href="/my/agreement/${a.id}/record" target="_blank" rel="noopener">Signature record</a>` : ''}
                    </div>
                    ${declinedOf(a) ? html`<p class="muted decline-note">Your comments: “${declinedOf(a)?.comment}” — Leticia has been notified and will follow up.</p>` : ''}
                  </div>
                </li>`;
              })}
            </ul>`
        }
        ${
          toSign && !declinedOf(toSign) && mode !== 'disabled'
            ? html`<a class="btn btn-ink" href="/my/agreement/${toSign.id}/sign">${mode === 'demo' ? 'Preview signing flow' : 'Review & sign'} ${icon('arrow')}</a>`
            : ''
        }
      </section>
      <section class="card">
        <p class="eyebrow">How signing works</p>
        <h2>Simple. Personal. Secure.</h2>
        <p class="muted">Leti sends your final agreement here. Read it at your own pace, confirm your consent, and type your name to sign. A copy stays in your portal to download at any time.</p>
        ${toSign || mode !== 'disabled' ? signingNote(mode, true) : ''}
      </section>
    </div>`;
  return page(shell(ctx, { title: 'Contracts & documents', active: 'agreement', body }));
}

async function myAgreementDocument(ctx: AuthedCtx, w: Wedding) {
  const a = await myAgreementById(ctx, w);
  if (!a) return notFound();
  return serveAgreementCopy(ctx, a);
}

async function myAgreementRecord(ctx: AuthedCtx, w: Wedding) {
  const a = await myAgreementById(ctx, w);
  if (!a) return notFound();
  const s = await ctx.db.first<Signature>('SELECT * FROM signatures WHERE agreement_id = ?', a.id);
  return s ? signatureRecord(a, s, w) : notFound();
}

async function signPage(ctx: AuthedCtx, w: Wedding, error = '') {
  if (ctx.cfg.signingMode === 'disabled') return notFound();
  const a = await myAgreementById(ctx, w);
  if (!a || a.status !== 'sent') return notFound();
  // Her journey shows the agreement "in progress" from the moment she opens it.
  if (!a.opened_at)
    await ctx.db.run('UPDATE agreements SET opened_at = ? WHERE id = ? AND opened_at IS NULL', now(), a.id);
  const demo = ctx.cfg.signingMode === 'demo';
  const body = html`
    <div class="page-head"><a class="text-link" href="/my/agreement">← Back to your documents</a></div>
    <p class="eyebrow">${demo ? 'Signing preview' : 'Review and sign'}</p>
    <h1 class="page-title">${a.title}</h1>
    ${signingNote(ctx.cfg.signingMode, true)}
    <div class="grid-2 grid-wide-left">
      <section class="card">
        <p class="eyebrow">Step 1 · Read</p>
        <h2>Your agreement</h2>
        <iframe class="pdf" src="/my/agreement/${a.id}/document" title="${a.title}"></iframe>
        <a class="btn btn-line btn-sm" href="/my/agreement/${a.id}/document" target="_blank" rel="noopener">Open the full document</a>
        <p class="digest">Version ${a.version} · SHA-256 ${a.sha256}</p>
      </section>
      <section class="card">
        <p class="eyebrow">Step 2 · Sign</p>
        <h2>Confirm and sign</h2>
        ${error ? html`<p class="flash flash-bad" role="alert">${error}</p>` : ''}
        <form method="post" action="/my/agreement/${a.id}/sign" class="stack">
          ${csrfField(ctx)}
          <input type="hidden" name="document_sha256" value="${a.sha256}" />
          <label class="check"><input type="checkbox" name="consent" value="yes" required /><span>${CONSENT_TEXT}</span></label>
          <label class="field"><span>Type your full name</span><input name="signer_name" autocomplete="name" maxlength="120" required /></label>
          <button class="btn btn-ink">${demo ? 'Sign (demonstration)' : 'Sign agreement'}</button>
        </form>
        <p class="muted">Signing records your name, the date and time, your network address and the fingerprint of this exact document.</p>
        <details class="decline">
          <summary>Something isn’t right? Decline and tell Leticia</summary>
          <form method="post" action="/my/agreement/${a.id}/decline" class="stack">
            ${csrfField(ctx)}
            <label class="field"><span>What would you like changed?</span><textarea name="comment" rows="4" maxlength="2000" required placeholder="For example: could we add a touch-up for my mom?"></textarea></label>
            <button class="btn btn-line">Decline &amp; send my comments</button>
          </form>
          <p class="muted">Leticia is notified right away and can send you an updated version.</p>
        </details>
      </section>
    </div>`;
  return page(shell(ctx, { title: 'Sign agreement', active: 'agreement', body }), error ? 422 : 200);
}

async function declineSubmit(ctx: AuthedCtx, w: Wedding) {
  const a = await myAgreementById(ctx, w);
  if (!a || a.status !== 'sent') return notFound();
  const comment = field(ctx.form, 'comment', 2000);
  if (comment.length < 2) return signPage(ctx, w, 'Please tell Leticia what you would like changed.');
  await ctx.db.run(
    `INSERT INTO agreement_responses (id, agreement_id, wedding_id, decision, comment, user_id, created_at)
     VALUES (?, ?, ?, 'declined', ?, ?, ?)`,
    newId(),
    a.id,
    w.id,
    comment,
    ctx.session.user.id,
    now(),
  );
  await audit(ctx, 'agreement.decline', { weddingId: w.id, targetId: a.id });
  ctx.defer(
    notifyAdmins(ctx, ctx.env.PUBLIC_ORIGIN || ctx.url.origin, {
      kind: 'agreement_declined',
      title: `${w.bride_name} declined ${a.kind === 'amendment' ? 'an amendment' : 'her contract'}`,
      body: `“${comment.length > 300 ? `${comment.slice(0, 297)}…` : comment}”`,
      href: `/admin/weddings/${w.id}/agreement`,
      weddingId: w.id,
    }),
  );
  return redirect('/my/agreement?m=declined');
}

async function signSubmit(ctx: AuthedCtx, w: Wedding) {
  const mode = ctx.cfg.signingMode;
  if (mode === 'disabled') return notFound();
  const a = await myAgreementById(ctx, w);
  if (!a || a.status !== 'sent') return notFound();
  const name = field(ctx.form, 'signer_name', 120);
  if (field(ctx.form, 'consent') !== 'yes' || name.length < 2)
    return signPage(ctx, w, 'Please tick the consent box and type your full name.');
  // She must be signing the version she was shown, and the stored file must still be
  // byte-for-byte the document that was sent.
  const stored = await ctx.files.get(a.storage_key);
  const actual = stored ? await sha256Hex(await new Response(stored.body).arrayBuffer()) : '';
  if (field(ctx.form, 'document_sha256', 64) !== a.sha256 || actual !== a.sha256) {
    return signPage(
      ctx,
      w,
      'This document changed while you were reading. Please review the current version and try again.',
    );
  }
  const t = now();
  const [, signed] = await ctx.db.batch([
    stmt(
      `INSERT INTO signatures (id, agreement_id, wedding_id, signer_user_id, signer_name, signer_email, document_sha256, consent_text, mode, ip, user_agent, signed_at)
       SELECT ?, id, wedding_id, ?, ?, ?, sha256, ?, ?, ?, ?, ? FROM agreements WHERE id = ? AND wedding_id = ? AND status = 'sent'`,
      newId(),
      ctx.session.user.id,
      name,
      ctx.session.user.email,
      CONSENT_TEXT,
      mode,
      ctx.ip,
      (ctx.req.headers.get('user-agent') ?? '').slice(0, 300),
      t,
      a.id,
      w.id,
    ),
    stmt(
      `UPDATE agreements SET status = 'signed' WHERE id = ? AND wedding_id = ? AND status = 'sent' RETURNING id`,
      a.id,
      w.id,
    ),
  ]);
  if (!signed?.length) return notFound();
  await audit(ctx, 'agreement.sign', {
    weddingId: w.id,
    targetId: a.id,
    detail: `${mode} v${a.version} sha256 ${a.sha256}`,
  });
  ctx.defer(
    sendMail(
      ctx,
      agreementSignedMail(
        ctx.session.user.email,
        firstName(w.bride_name),
        await brideLink(ctx, ctx.session.user.id, '/my/agreement'),
        w.id,
        a.id,
        false,
      ),
    ),
  );
  // Her contract: set up the payment schedule from its amounts, then straight to the deposit.
  const deposit = a.kind === 'agreement' ? await scheduleFromContract(ctx.db, w, a) : null;
  ctx.defer(
    notifyAdmins(ctx, ctx.env.PUBLIC_ORIGIN || ctx.url.origin, {
      kind: 'agreement_signed',
      title: `${w.bride_name} signed ${a.kind === 'amendment' ? 'an amendment' : 'her contract'}`,
      body: `${a.title} — countersign it to finish.${deposit ? ` Waiting for her ${money(deposit.due)} deposit.` : ''}`,
      href: `/admin/weddings/${w.id}/agreement`,
      weddingId: w.id,
    }),
  );
  if (deposit && ctx.cfg.stripeMode !== 'disabled') {
    const url = await checkoutFor(ctx, w, deposit.id);
    if (url) return redirect(url);
    return redirect('/my/payments?m=signed-pay');
  }
  return redirect('/my/agreement?m=signed');
}

// ── Payments ──────────────────────────────────────────────────────────────────
async function myPayments(ctx: AuthedCtx, w: Wedding) {
  const l = await ledgerFor(ctx.db, w.id);
  const stripeOn = ctx.cfg.stripeMode !== 'disabled';
  const body = html`
    <div class="page-head"><p class="eyebrow">Payments</p></div>
    <p class="eyebrow eyebrow-ink">Retainer, balance and receipts</p>
    <h1 class="page-title">Your payments</h1>
    ${ledgerSummary(l, w.quote_cents, w.wedding_date)}
    ${
      stripeOn && balanceLeft(l, w.quote_cents) > 0
        ? html`<section class="card" id="pay-any">
            <p class="eyebrow">Make a payment</p>
            <h2>Pay any amount, any time</h2>
            <form method="post" action="/my/payments/any" class="stack">
              ${csrfField(ctx)}
              <label class="field"><span>Amount (up to ${money(balanceLeft(l, w.quote_cents))})</span><input name="amount" inputmode="decimal" placeholder="e.g. 200" required /></label>
              <button class="btn btn-ink">Pay securely</button>
            </form>
          </section>`
        : ''
    }
    <section class="card">
      <p class="eyebrow">Schedule</p>
      <h2>What is due, and when</h2>
      ${chargeTable(
        l,
        stripeOn
          ? (c) =>
              c.amount_cents > 0 && c.state !== 'verified' && c.state !== 'unverified'
                ? html`<form method="post" action="/my/payments/${c.id}/pay">${csrfField(ctx)}<button class="btn btn-ink btn-xs">Pay securely</button></form>`
                : ''
          : undefined,
      )}
    </section>
    <section class="card">
      <p class="eyebrow">Receipts</p>
      <h2>Payments received</h2>
      ${receiptTable(l, (r) => html`<a class="btn btn-line btn-xs" href="/my/receipts/${r.id}" target="_blank" rel="noopener">Receipt</a>`)}
    </section>
    <p class="notice">
      ${
        stripeOn
          ? 'Card payments are handled on Stripe’s secure checkout page. This portal never sees or stores your card details.'
          : 'Online card payment is coming soon. For now, Leti will share payment details with you directly — this portal never asks for card numbers.'
      }
    </p>`;
  return page(shell(ctx, { title: 'Payments', active: 'payments', body }));
}

/** A Stripe checkout for what is still due on one of her lines (null if nothing is). */
async function checkoutFor(ctx: AuthedCtx, w: Wedding, chargeId: string): Promise<string | null> {
  const l = await ledgerFor(ctx.db, w.id);
  // The amount always comes from the server-side schedule — never from the request.
  const c = l.charges.find((x) => x.id === chargeId);
  if (!c || c.amount_cents <= 0 || c.state === 'verified') return null;
  const due = c.amount_cents - c.paidVerified - c.paidUnverified;
  if (due <= 0) return null;
  return createCheckout(ctx, {
    weddingId: w.id,
    chargeId: c.id,
    label: c.label,
    amountCents: due,
    email: ctx.session.user.email,
  });
}

/** Any amount up to what she still owes, whenever she likes. */
async function payAny(ctx: AuthedCtx, w: Wedding) {
  if (ctx.cfg.stripeMode === 'disabled') return notFound();
  const l = await ledgerFor(ctx.db, w.id);
  const left = balanceLeft(l, w.quote_cents);
  const amount = parseMoney(field(ctx.form, 'amount', 20));
  if (!amount || amount < 100 || amount > left) return redirect('/my/payments?m=bad-amount#pay-any');
  // The payment is credited to her first open line; with no lines yet, a balance line
  // for what she owes is set up so the payment has somewhere to land.
  let chargeId = l.charges.find(
    (c) => c.amount_cents > 0 && c.state !== 'verified' && c.state !== 'unverified',
  )?.id;
  if (!chargeId) {
    const id = newId();
    const owner = await ctx.db.first<{ id: string }>(
      `SELECT id FROM users WHERE role = 'admin' ORDER BY created_at LIMIT 1`,
    );
    await ctx.db.run(
      `INSERT INTO charges (id, wedding_id, kind, label, amount_cents, due_date, status, created_by, created_at)
       VALUES (?, ?, 'balance', 'Balance', ?, ?, 'open', ?, ?)`,
      id,
      w.id,
      left,
      balanceDueDate(w.wedding_date),
      owner?.id ?? ctx.session.user.id,
      now(),
    );
    chargeId = id;
  }
  const url = await createCheckout(ctx, {
    weddingId: w.id,
    chargeId,
    label: 'Payment toward your balance',
    amountCents: amount,
    email: ctx.session.user.email,
  });
  if (!url) return redirect('/my/payments?m=pay-failed');
  await audit(ctx, 'checkout.start', { weddingId: w.id, detail: String(amount) });
  return redirect(url);
}

async function pay(ctx: AuthedCtx, w: Wedding) {
  if (ctx.cfg.stripeMode === 'disabled') return notFound();
  const l = await ledgerFor(ctx.db, w.id);
  const c = l.charges.find((x) => x.id === ctx.params.chargeId);
  // Already paid (e.g. an old reminder link): show her payments instead.
  if (c && c.amount_cents - c.paidVerified - c.paidUnverified <= 0)
    return redirect('/my/payments?m=paid-already');
  if (!c) return notFound();
  const url = await checkoutFor(ctx, w, c.id);
  if (!url)
    return messagePage(
      'Payment unavailable',
      'We could not start a secure checkout just now. Nothing was charged. Please try again shortly.',
      502,
      { href: '/my/payments', label: 'Back to payments' },
    );
  await audit(ctx, 'checkout.start', { weddingId: w.id, targetId: c.id });
  return redirect(url);
}

async function myProfile(ctx: AuthedCtx, w: Wedding) {
  const s = await getSettings(ctx.db);
  const body = html`
    <div class="page-head"><p class="eyebrow">My profile</p>${signOutButton(ctx, 'head')}</div>
    <h1 class="page-title">${w.bride_name}</h1>
    ${avatarEditor(ctx)}
    <div class="grid-2">
      <section class="card">
        <p class="eyebrow">Your details</p>
        <h2>How you sign in</h2>
        ${details([
          ['Name', w.bride_name],
          ['Email', ctx.session.user.email],
          ['Phone', w.phone],
        ])}
        <p class="muted">There is no password to remember. Each time you sign in, a one-time link is sent to your email.</p>
      </section>
      <section class="card">
        <p class="eyebrow">Leti’s contact</p>
        <h2>Leti Silva Beauty</h2>
        ${details([
          ['Email', html`<a class="text-link" href="mailto:${s.contact_email}">${s.contact_email}</a>`],
          ['Studio', s.studio_address],
        ])}
        <p class="muted">To change anything about your wedding, message Leti here in your portal or email her — she will take care of it.</p>
      </section>
    </div>
    ${reviewCard(ctx)}
    ${signOutButton(ctx)}`;
  return page(shell(ctx, { title: 'My profile', active: 'profile', body }));
}

export function registerClient(r: Router) {
  r.client('GET', '/my', mine(myWedding));
  r.client('GET', '/my/inspiration', mine(myInspiration));
  r.client('GET', '/my/files/:fileId', mine(myFile));
  r.client('POST', '/my/files', mine(myUpload));
  r.client(
    'GET',
    '/my/receipts/:rid',
    mine(async (ctx, w) => pdfResponse(await receiptPdf(ctx.db, ctx.params.rid ?? '', w.id))),
  );
  r.client('POST', '/my/files/:fileId/delete', mine(myFileDelete));
  r.client('GET', '/my/agreement', mine(myAgreement));
  r.client('GET', '/my/agreement/:aid/document', mine(myAgreementDocument));
  r.client('GET', '/my/agreement/:aid/record', mine(myAgreementRecord));
  r.client(
    'GET',
    '/my/agreement/:aid/sign',
    mine((ctx, w) => signPage(ctx, w)),
  );
  r.client('POST', '/my/agreement/:aid/sign', mine(signSubmit));
  r.client('POST', '/my/agreement/:aid/decline', mine(declineSubmit));
  r.client('GET', '/my/payments', mine(myPayments));
  r.client('POST', '/my/payments/any', mine(payAny));
  r.client('POST', '/my/payments/:chargeId/pay', mine(pay));
  // The link in her deposit reminder: opens Stripe for that line (signed in by the link).
  r.client('GET', '/my/pay/:chargeId', mine(pay));
  r.client('GET', '/my/profile', mine(myProfile));
}

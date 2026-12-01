// Two small pieces on each bride's profile:
//  • Private notes — dated notes only Leti ever sees.
//  • Products for her — links Leti shares with this bride (e.g. her custom ShopMy
//    collection); shown on the bride's own portal under "Leticia's picks for you".
import { newId, now } from '../db';
import { shortStamp } from '../format';
import { html } from '../html';
import { type AuthedCtx, field, notFound, type Router, redirect } from '../http';
import { normalizeLink } from '../inquiries';
import { csrfField } from '../layout';
import { getWedding } from '../model';

interface Note {
  id: string;
  body: string;
  created_at: string;
}
export interface Product {
  id: string;
  title: string;
  url: string;
  note: string;
}

export const productsFor = (ctx: AuthedCtx, weddingId: string) =>
  ctx.db.all<Product>(
    'SELECT id, title, url, note FROM wedding_products WHERE wedding_id = ? AND deleted_at IS NULL ORDER BY created_at',
    weddingId,
  );

const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/** Leti's cards for the bride's Wedding tab. */
export async function extrasCards(ctx: AuthedCtx, weddingId: string) {
  const [notes, products] = await Promise.all([
    ctx.db.all<Note>(
      'SELECT id, body, created_at FROM wedding_notes WHERE wedding_id = ? AND deleted_at IS NULL ORDER BY created_at DESC',
      weddingId,
    ),
    productsFor(ctx, weddingId),
  ]);
  return html`
    <section class="card" id="notes">
      <p class="eyebrow">Only you · never shown to her</p>
      <h2>Private notes</h2>
      <form method="post" action="/admin/weddings/${weddingId}/notes" class="stack">
        ${csrfField(ctx)}
        <label class="field"><span class="vh">New note</span><textarea name="body" rows="3" maxlength="4000" required placeholder="Skin type, allergies, preferences, follow-ups…"></textarea></label>
        <button class="btn btn-ink btn-sm">Add note</button>
      </form>
      ${
        notes.length
          ? html`<ul class="notes">${notes.map(
              (n) => html`<li><p class="prose">${n.body}</p>
                <div class="note-foot"><span class="muted">${shortStamp(n.created_at)}</span>
                  <form method="post" action="/admin/notes/${n.id}/delete">${csrfField(ctx)}<button class="text-link" data-confirm="Delete this note?">Delete</button></form></div></li>`,
            )}</ul>`
          : ''
      }
    </section>
    <section class="card" id="products">
      <p class="eyebrow">Shown on her portal</p>
      <h2>Products for her</h2>
      <p class="muted">Share your custom ShopMy collection or any product links. She sees them as “Leticia’s picks for you”.</p>
      <form method="post" action="/admin/weddings/${weddingId}/products" class="stack">
        ${csrfField(ctx)}
        <label class="field"><span>Name</span><input name="title" maxlength="120" required placeholder="My bridal skin prep kit" /></label>
        <label class="field"><span>Link</span><input name="url" type="text" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="600" required placeholder="https://shopmy.us/…" /></label>
        <label class="field"><span>Note for her (optional)</span><input name="note" maxlength="300" placeholder="Start two weeks before the wedding" /></label>
        <button class="btn btn-ink btn-sm">Share with her</button>
      </form>
      ${
        products.length
          ? html`<ul class="notes">${products.map(
              (
                p,
              ) => html`<li><p><b>${p.title}</b> · <a class="text-link" href="${p.url}" target="_blank" rel="noopener">${host(p.url)}</a></p>
                ${p.note ? html`<p class="muted">${p.note}</p>` : ''}
                <div class="note-foot"><span></span><form method="post" action="/admin/products/${p.id}/delete">${csrfField(ctx)}<button class="text-link" data-confirm="Remove this from her portal?">Remove</button></form></div></li>`,
            )}</ul>`
          : ''
      }
    </section>`;
}

/** The bride's view: Leti's picks, each opening in a new tab. */
export function picksCard(products: Product[]) {
  if (!products.length) return '';
  return html`<section class="card picks">
    <p class="eyebrow">Leticia’s picks for you</p>
    <h2>Products for your big day</h2>
    <ul class="picks-list">${products.map(
      (p) => html`<li><a href="${p.url}" target="_blank" rel="noopener sponsored">
        <span class="picks-t">${p.title}</span>${p.note ? html`<span class="muted">${p.note}</span>` : ''}
        <span class="picks-go">Shop ${host(p.url) ? `on ${host(p.url)}` : ''} →</span></a></li>`,
    )}</ul>
    <p class="muted picks-fine">Some links may earn Leticia a small commission, at no extra cost to you.</p>
  </section>`;
}

async function addNote(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  const body = field(ctx.form, 'body', 4000);
  if (body)
    await ctx.db.run(
      'INSERT INTO wedding_notes (id, wedding_id, body, created_by, created_at) VALUES (?, ?, ?, ?, ?)',
      newId(),
      w.id,
      body,
      ctx.session.user.id,
      now(),
    );
  return redirect(`/admin/weddings/${w.id}/wedding?m=saved#notes`);
}

async function deleteNote(ctx: AuthedCtx) {
  const n = await ctx.db.first<{ wedding_id: string }>(
    `UPDATE wedding_notes SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL RETURNING wedding_id`,
    now(),
    ctx.params.nid ?? '',
  );
  return n ? redirect(`/admin/weddings/${n.wedding_id}/wedding?m=removed#notes`) : notFound();
}

async function addProduct(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  const title = field(ctx.form, 'title', 120);
  const url = normalizeLink(field(ctx.form, 'url', 600));
  if (!title || !/^https:\/\//.test(url))
    return redirect(`/admin/weddings/${w.id}/wedding?m=bad-link&what=Link#products`);
  await ctx.db.run(
    'INSERT INTO wedding_products (id, wedding_id, title, url, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    newId(),
    w.id,
    title,
    url,
    field(ctx.form, 'note', 300),
    ctx.session.user.id,
    now(),
  );
  return redirect(`/admin/weddings/${w.id}/wedding?m=saved#products`);
}

async function deleteProduct(ctx: AuthedCtx) {
  const p = await ctx.db.first<{ wedding_id: string }>(
    `UPDATE wedding_products SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL RETURNING wedding_id`,
    now(),
    ctx.params.pid ?? '',
  );
  return p ? redirect(`/admin/weddings/${p.wedding_id}/wedding?m=removed#products`) : notFound();
}

export function registerExtras(r: Router) {
  r.admin('POST', '/admin/weddings/:id/notes', addNote);
  r.admin('POST', '/admin/notes/:nid/delete', deleteNote);
  r.admin('POST', '/admin/weddings/:id/products', addProduct);
  r.admin('POST', '/admin/products/:pid/delete', deleteProduct);
}

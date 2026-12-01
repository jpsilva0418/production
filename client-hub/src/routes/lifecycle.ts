// Archive, restore and delete a bride's profile (Leti only).
//
// Archive hides a profile from every list and dashboard; nothing is lost and Restore
// brings it back. Delete removes the profile and everything about her for good — at any
// point, including signed contracts and payments (owner decision, 30 Nov 2026).
import { now, stmt } from '../db';
import { longDate } from '../format';
import { html } from '../html';
import { type AuthedCtx, notFound, type Router, redirect } from '../http';
import { csrfField } from '../layout';
import { audit, getWedding, type Wedding } from '../model';

/** What a delete would also remove that is worth a second thought. */
export async function deleteWarnings(ctx: AuthedCtx, weddingId: string): Promise<string[]> {
  const r = await ctx.db.first<{ binding: number; paid: number }>(
    `SELECT (SELECT COUNT(*) FROM agreements WHERE wedding_id = ?1 AND status <> 'draft') AS binding,
            (SELECT COUNT(*) FROM receipts WHERE wedding_id = ?1) AS paid`,
    weddingId,
  );
  const out: string[] = [];
  if (r?.binding) out.push('her sent/signed contract');
  if (r?.paid) out.push('her payment records');
  return out;
}

const deleteButton = (
  ctx: AuthedCtx,
  w: { id: string; bride_name: string },
  warn: string[],
  size = 'btn-sm',
) =>
  html`<form method="post" action="/admin/weddings/${w.id}/delete">${csrfField(ctx)}
    <button class="btn btn-line ${size} btn-danger" data-confirm="Delete ${w.bride_name}'s profile for good? Everything is removed permanently — details, photos, messages, notes${warn.length ? `, ${warn.join(' and ')}` : ''} and her portal access. This cannot be undone.${warn.length ? ' Tip: download her signed contract first if you may need it.' : ''}">Delete permanently</button></form>`;

export async function lifecycleCard(ctx: AuthedCtx, w: Wedding) {
  const warn = await deleteWarnings(ctx, w.id);
  const archived = w.status === 'archived';
  return html`<section class="card" id="archive">
    <p class="eyebrow">Profile</p>
    <h2>${archived ? 'Archived' : 'Archive or delete'}</h2>
    <p class="muted">${
      archived
        ? 'This profile is hidden from your lists and dashboard. Everything is kept — restore it any time.'
        : 'Archive hides her from your lists and dashboard but keeps everything; restore her any time from Settings → Archived brides. Delete removes her profile and everything in it for good.'
    }</p>
    <div class="btn-row">
      <form method="post" action="/admin/weddings/${w.id}/${archived ? 'restore' : 'archive'}">${csrfField(ctx)}
        <button class="btn btn-line btn-sm">${archived ? 'Restore profile' : 'Archive profile'}</button></form>
      ${deleteButton(ctx, w, warn)}
    </div>
  </section>`;
}

/** Settings → Archived brides. */
export async function archivedCard(ctx: AuthedCtx) {
  const rows = await ctx.db.all<{
    id: string;
    bride_name: string;
    wedding_date: string | null;
    category: string;
  }>(
    `SELECT id, bride_name, wedding_date, category FROM weddings WHERE status = 'archived' ORDER BY updated_at DESC`,
  );
  return html`<section class="card" id="archived">
    <p class="eyebrow">Archive</p>
    <h2>Archived brides</h2>
    ${
      rows.length
        ? html`<ul class="rows">${rows.map(
            (r) => html`<li class="row">
              <a href="/admin/weddings/${r.id}/wedding">${r.bride_name}<span class="muted"> · ${r.category === 'local' ? 'Local' : 'Destination'}${r.wedding_date ? ` · ${longDate(r.wedding_date)}` : ''}</span></a>
              <div class="btn-row"><form method="post" action="/admin/weddings/${r.id}/restore">${csrfField(ctx)}<button class="btn btn-line btn-xs">Restore</button></form>
              ${deleteButton(ctx, r, ['anything signed or paid'], 'btn-xs')}</div>
            </li>`,
          )}</ul>`
        : html`<p class="muted">Nothing archived. Archive a bride from her profile (Wedding tab) to tidy your lists without losing anything — or delete her there for good.</p>`
    }
  </section>`;
}

async function setStatus(ctx: AuthedCtx, status: 'archived' | 'active') {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  await ctx.db.run('UPDATE weddings SET status = ?, updated_at = ? WHERE id = ?', status, now(), w.id);
  await audit(ctx, status === 'archived' ? 'wedding.archive' : 'wedding.restore', { weddingId: w.id });
  return redirect(
    status === 'archived'
      ? `/admin/brides/${w.category}?m=archived`
      : `/admin/weddings/${w.id}/wedding?m=restored`,
  );
}

async function destroy(ctx: AuthedCtx) {
  const w = await getWedding(ctx.db, ctx.params.id ?? '');
  if (!w) return notFound();
  const keys = await ctx.db.all<{ k: string }>(
    `SELECT storage_key AS k FROM files WHERE wedding_id = ?1 AND storage_key IS NOT NULL
     UNION ALL SELECT storage_key FROM messages WHERE wedding_id = ?1 AND storage_key IS NOT NULL
     UNION ALL SELECT storage_key FROM agreements WHERE wedding_id = ?1`,
    w.id,
  );
  const u = w.client_user_id;
  // Her login and emails go too — unless the same person is also an Academy student, or
  // the address belongs to another profile.
  const keep = await ctx.db.first<{ student: number; other: number }>(
    `SELECT EXISTS (SELECT 1 FROM students WHERE user_id = ?1) AS student,
            EXISTS (SELECT 1 FROM weddings WHERE id <> ?2 AND lower(bride_email) = lower(?3)) AS other`,
    u ?? '',
    w.id,
    w.bride_email,
  );
  const profile = [
    stmt(
      'DELETE FROM message_reactions WHERE message_id IN (SELECT id FROM messages WHERE wedding_id = ?)',
      w.id,
    ),
    stmt('DELETE FROM messages WHERE wedding_id = ?', w.id),
    stmt('DELETE FROM notifications WHERE wedding_id = ?', w.id),
    stmt('DELETE FROM agreement_responses WHERE wedding_id = ?', w.id),
    stmt('DELETE FROM signatures WHERE wedding_id = ?', w.id),
    stmt('DELETE FROM provider_signatures WHERE wedding_id = ?', w.id),
    stmt('DELETE FROM agreements WHERE wedding_id = ?', w.id),
    stmt('DELETE FROM receipts WHERE wedding_id = ?', w.id),
    stmt('DELETE FROM charges WHERE wedding_id = ?', w.id),
    stmt('DELETE FROM files WHERE wedding_id = ?', w.id),
    stmt('DELETE FROM wedding_notes WHERE wedding_id = ?', w.id),
    stmt('DELETE FROM wedding_products WHERE wedding_id = ?', w.id),
    stmt('DELETE FROM invitations WHERE wedding_id = ?', w.id),
    stmt('DELETE FROM email_outbox WHERE wedding_id = ?', w.id),
    ...(keep?.other
      ? []
      : [stmt('DELETE FROM email_outbox WHERE lower(to_email) = lower(?)', w.bride_email)]),
    stmt('DELETE FROM audit_log WHERE wedding_id = ?', w.id),
    stmt(
      'DELETE FROM inquiry_events WHERE inquiry_id IN (SELECT id FROM inquiries WHERE wedding_id = ?)',
      w.id,
    ),
    stmt('DELETE FROM inquiries WHERE wedding_id = ?', w.id),
    stmt('UPDATE weddings SET client_user_id = NULL WHERE id = ?', w.id),
  ];
  const account =
    u && !keep?.student
      ? [
          stmt('DELETE FROM message_reactions WHERE user_id = ?', u),
          stmt('DELETE FROM notifications WHERE user_id = ?', u),
          stmt('DELETE FROM sessions WHERE user_id = ?', u),
          stmt('DELETE FROM login_tokens WHERE user_id = ?', u),
          stmt(`DELETE FROM users WHERE id = ? AND role = 'client'`, u),
        ]
      : [];
  // One transaction: the profile and everything attached to it go together. The purge
  // marker is what lets signed contracts and signatures be deleted — only in here.
  const run = (extra: typeof account) =>
    ctx.db.batch([
      stmt('INSERT OR IGNORE INTO profile_purges (wedding_id) VALUES (?)', w.id),
      ...profile,
      ...extra,
      stmt('DELETE FROM weddings WHERE id = ?', w.id),
      stmt('DELETE FROM profile_purges WHERE wedding_id = ?', w.id),
    ]);
  try {
    await run(account);
  } catch {
    // Her account still appears in an older profile's records: delete this profile and
    // switch her login off instead.
    await run(
      u
        ? [
            stmt('DELETE FROM sessions WHERE user_id = ?', u),
            stmt('DELETE FROM login_tokens WHERE user_id = ?', u),
          ]
        : [],
    );
  }
  for (const { k } of keys) await ctx.files.remove(k).catch(() => undefined);
  // The log keeps only that a profile was deleted — nothing about her.
  await audit(ctx, 'wedding.delete', {});
  return redirect(`/admin/brides/${w.category}?m=deleted`);
}

export function registerLifecycle(r: Router) {
  r.admin('POST', '/admin/weddings/:id/archive', (ctx) => setStatus(ctx, 'archived'));
  r.admin('POST', '/admin/weddings/:id/restore', (ctx) => setStatus(ctx, 'active'));
  r.admin('POST', '/admin/weddings/:id/delete', destroy);
}

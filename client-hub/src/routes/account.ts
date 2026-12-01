// Profile photos for Leti and her brides. The phone resizes the photo to a small square
// JPEG before upload, so each one is tiny and stored in the database.
//
// Who can see a photo: its owner; Leti (any photo); a bride can also see Leti's photo.
// Nobody can see another bride's photo, and nobody can change anyone's photo but their own.
import { now } from '../db';
import { sniffMatches } from '../files';
import { initials } from '../format';
import { html } from '../html';
import { type AuthedCtx, json, notFound, type Router, redirect, type SessionUser } from '../http';
import { audit } from '../model';

export const AVATAR_MAX = 300 * 1024;

/** The round photo (or initials) used in the top bar and on profile pages. */
export function avatarImg(
  user: Pick<SessionUser, 'id' | 'name'> & { avatarAt?: string | null },
  cls = 'avatar',
) {
  return user.avatarAt
    ? html`<span class="${cls}"><img src="/avatar/${user.id}?v=${encodeURIComponent(user.avatarAt)}" alt="" /></span>`
    : html`<span class="${cls}">${initials(user.name)}</span>`;
}

/** Photo editor bubble: tap to choose a photo; it is cropped and resized on the phone. */
export function avatarEditor(ctx: AuthedCtx) {
  const u = ctx.session.user;
  return html`<section class="card avatar-card" id="profile-photo">
    <p class="eyebrow">Profile photo</p>
    <div class="avatar-edit">
      <label class="avatar-pick" title="Change photo">
        ${avatarImg(u, 'avatar avatar-xl')}
        <span class="avatar-badge" aria-hidden="true">+</span>
        <input type="file" accept="image/*" data-avatar-upload hidden />
        <span class="sr">Choose a profile photo</span>
      </label>
      <div class="stack">
        <p class="muted">Tap the circle to ${u.avatarAt ? 'change' : 'add'} your photo.</p>
        ${
          u.avatarAt
            ? html`<form method="post" action="/account/avatar/remove"><input type="hidden" name="_csrf" value="${ctx.session.csrf}" /><button class="btn btn-line btn-xs">Remove photo</button></form>`
            : ''
        }
        <p class="upload-status" role="status" data-avatar-status></p>
      </div>
    </div>
  </section>`;
}

async function upload(ctx: AuthedCtx) {
  const type = (ctx.req.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
  if (type !== 'image/jpeg') return json({ ok: false, reason: 'type' }, 415);
  const buf = await ctx.req.arrayBuffer();
  if (buf.byteLength === 0 || buf.byteLength > AVATAR_MAX)
    return json({ ok: false, reason: 'too-large' }, 413);
  if (!sniffMatches('image/jpeg', new Uint8Array(buf.slice(0, 16))))
    return json({ ok: false, reason: 'type' }, 415);
  await ctx.db.run(
    'UPDATE users SET avatar = ?, avatar_updated_at = ? WHERE id = ?',
    buf,
    now(),
    ctx.session.user.id,
  );
  await audit(ctx, 'avatar.update', { targetId: ctx.session.user.id });
  return json({ ok: true });
}

async function remove(ctx: AuthedCtx) {
  await ctx.db.run(
    'UPDATE users SET avatar = NULL, avatar_updated_at = NULL WHERE id = ?',
    ctx.session.user.id,
  );
  await audit(ctx, 'avatar.remove', { targetId: ctx.session.user.id });
  return redirect(
    ctx.session.user.role === 'admin' ? '/admin/settings?m=saved#profile-photo' : '/my/profile?m=saved',
  );
}

async function show(ctx: AuthedCtx) {
  const id = ctx.params.userId ?? '';
  const viewer = ctx.session.user;
  const row = await ctx.db.first<{ role: string; avatar: ArrayBuffer | number[] | null }>(
    'SELECT role, avatar FROM users WHERE id = ?',
    id,
  );
  if (!row?.avatar) return notFound();
  const allowed = id === viewer.id || viewer.role === 'admin' || row.role === 'admin';
  if (!allowed) return notFound();
  const bytes = row.avatar instanceof ArrayBuffer ? new Uint8Array(row.avatar) : new Uint8Array(row.avatar);
  return new Response(bytes, {
    headers: {
      'content-type': 'image/jpeg',
      'cache-control': 'private, max-age=86400',
      'content-length': String(bytes.byteLength),
    },
  });
}

export function registerAccount(r: Router) {
  r.user('POST', '/account/avatar', upload);
  r.user('POST', '/account/avatar/remove', remove);
  r.user('GET', '/avatar/:userId', show);
}

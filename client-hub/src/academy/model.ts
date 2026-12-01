// Leti Silva Academy — shared data access for the student side (/learn) and Leti's side
// (/academy). Every query that touches a student is constrained to that student's id.
import { type Db, newId, now } from '../db';
import { sendMail } from '../email';
import type { Config, Env } from '../env';
import { academySender, personByUser, timeline } from './crm';

export type ItemKind = 'course' | 'mini' | 'resource';

export interface Item {
  id: string;
  kind: ItemKind;
  title: string;
  subtitle: string;
  description: string;
  cover_key: string | null;
  cover_type: string | null;
  cover_static: string | null;
  color: string;
  video_key: string | null;
  video_type: string | null;
  video_size: number;
  workbook_key: string | null;
  workbook_name: string | null;
  workbook_size: number;
  file_key: string | null;
  file_name: string | null;
  file_type: string | null;
  file_size: number;
  position: number;
  published: number;
  created_at: string;
  updated_at: string;
}

export interface Progress {
  item_id: string;
  max_position: number;
  duration: number;
  finished_at: string | null;
}

export const KIND_LABEL: Record<ItemKind, string> = {
  course: 'Courses',
  mini: 'Mini trainings',
  resource: 'Resources',
};

export const coverUrl = (i: Pick<Item, 'id' | 'cover_key' | 'cover_static' | 'updated_at'>, base: string) =>
  i.cover_key ? `${base}/media/${i.id}/cover?v=${encodeURIComponent(i.updated_at)}` : i.cover_static;

export const listItems = (db: Db, opts: { publishedOnly: boolean }) =>
  db.all<Item>(
    `SELECT * FROM academy_items WHERE deleted_at IS NULL ${opts.publishedOnly ? 'AND published = 1' : ''}
      ORDER BY CASE kind WHEN 'course' THEN 0 WHEN 'mini' THEN 1 ELSE 2 END, position, created_at`,
  );

export const getItem = (db: Db, id: string, publishedOnly: boolean) =>
  db.first<Item>(
    `SELECT * FROM academy_items WHERE id = ? AND deleted_at IS NULL ${publishedOnly ? 'AND published = 1' : ''}`,
    id,
  );

export async function progressFor(db: Db, userId: string) {
  const rows = await db.all<Progress>(
    'SELECT item_id, max_position, duration, finished_at FROM academy_progress WHERE user_id = ?',
    userId,
  );
  return new Map(rows.map((r) => [r.item_id, r]));
}

export interface TodoSection {
  id: string;
  period: string;
  title: string;
  subtitle: string;
  position: number;
}
export interface TodoItem {
  id: string;
  section_id: string;
  title: string;
  body: string;
  item_id: string | null;
  position: number;
}

export async function todoState(db: Db, userId: string | null) {
  const [sections, items, done] = await db.batch([
    { sql: 'SELECT * FROM academy_todo_sections ORDER BY position, rowid', params: [] },
    { sql: 'SELECT * FROM academy_todo_items ORDER BY position, rowid', params: [] },
    {
      sql: 'SELECT todo_id FROM academy_todo_done WHERE user_id = ?',
      params: [userId ?? ''],
    },
  ]);
  const doneSet = new Set(((done ?? []) as { todo_id: string }[]).map((d) => d.todo_id));
  const all = (items ?? []) as unknown as TodoItem[];
  const next = all.find((t) => !doneSet.has(t.id)) ?? null;
  return {
    sections: (sections ?? []) as unknown as TodoSection[],
    items: all,
    done: doneSet,
    next,
    total: all.length,
    completed: all.filter((t) => doneSet.has(t.id)).length,
  };
}

/** Records one analytics event. Cheap: a single insert, no reads. */
export function recordEvent(db: Db, userId: string, itemId: string | null, kind: string, detail = '') {
  return db.run(
    'INSERT INTO academy_events (user_id, item_id, kind, detail, at) VALUES (?, ?, ?, ?, ?)',
    userId,
    itemId,
    kind.slice(0, 20),
    detail.slice(0, 200),
    now(),
  );
}

/** Adds a line to the student's CRM timeline (if she has a profile). */
export async function logForUser(db: Db, userId: string, kind: string, title: string, detail = '') {
  const person = await personByUser(db, userId);
  if (person) await timeline(db, person.id, kind, title, detail);
}

/** Marks a student active (at most every 5 minutes); a new visit after an hour is logged. */
export async function touchStudent(db: Db, userId: string) {
  const t = now();
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const touched = await db.first<{ user_id: string }>(
    `UPDATE students SET last_active_at = ? WHERE user_id = ? AND (last_active_at IS NULL OR last_active_at < ?) RETURNING user_id`,
    t,
    userId,
    new Date(Date.now() - 5 * 60_000).toISOString(),
  );
  if (!touched) return;
  const person = await personByUser(db, userId);
  if (!person) return;
  await db.run('UPDATE academy_people SET last_activity_at = ? WHERE id = ?', t, person.id);
  if (!person.last_activity_at || person.last_activity_at < hourAgo)
    await timeline(db, person.id, 'login', 'Visited the Academy');
}

interface MailCtx {
  env: Env;
  cfg: Config;
  db: Db;
}

/** Bell notice (and an email with a link) for one person. */
export async function noticeTo(
  ctx: MailCtx,
  origin: string,
  user: { id: string; email: string },
  n: { kind: string; title: string; body?: string; href: string },
  email = true,
) {
  await ctx.db.run(
    `INSERT INTO notifications (id, user_id, kind, title, body, href, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    newId(),
    user.id,
    n.kind,
    n.title.slice(0, 200),
    (n.body ?? '').slice(0, 400),
    n.href,
    now(),
  );
  if (!email) return;
  await sendMail(ctx, {
    kind: 'notice',
    to: user.email,
    subject: n.title,
    text: `${n.title}${n.body ? `\n\n${n.body}` : ''}\n\nOpen it in the Academy:\n{link}\n\nWith love,\nLeticia · Leti Silva Academy`,
    link: `${origin}${n.href}`,
    ...(await academySender(ctx.db)),
  });
  const person = await personByUser(ctx.db, user.id);
  if (person) await timeline(ctx.db, person.id, 'notice', n.title, n.body ?? '');
}

export async function noticeAdmins(
  ctx: MailCtx,
  origin: string,
  n: { kind: string; title: string; body?: string; href: string },
) {
  const admins = await ctx.db.all<{ id: string; email: string }>(
    `SELECT id, email FROM users WHERE role = 'admin' AND status = 'active'`,
  );
  for (const a of admins) await noticeTo(ctx, origin, a, n);
}

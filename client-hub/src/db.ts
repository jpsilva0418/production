// A deliberately small database surface over D1. Every query in the app goes through
// here, always with bound parameters — values are never concatenated into SQL.
import m0001 from '../migrations/0001_init.sql';
import m0002 from '../migrations/0002_inquiries.sql';
import m0003 from '../migrations/0003_avatars.sql';
import m0004 from '../migrations/0004_guides.sql';
import m0005 from '../migrations/0005_messages.sql';
import m0006 from '../migrations/0006_provider_signatures.sql';
import m0007 from '../migrations/0007_academy.sql';
import m0008 from '../migrations/0008_profile_delete.sql';
import m0009 from '../migrations/0009_journey_payments.sql';
import m0010 from '../migrations/0010_receipt_proof.sql';
import m0011 from '../migrations/0011_timeline.sql';

export interface Stmt {
  sql: string;
  params: unknown[];
}

export interface Db {
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  first<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | null>;
  run(sql: string, ...params: unknown[]): Promise<void>;
  /** Runs every statement in one transaction: all succeed or none do. */
  batch(stmts: Stmt[]): Promise<Record<string, unknown>[][]>;
  /** Round trips to the database made through this handle, and the time they took. */
  stats: { trips: number; ms: number };
}

export const stmt = (sql: string, ...params: unknown[]): Stmt => ({ sql, params });

export function d1(db: D1Database): Db {
  const prep = (s: Stmt) => db.prepare(s.sql).bind(...s.params.map((p) => (p === undefined ? null : p)));
  const stats = { trips: 0, ms: 0 };
  const timed = async <R>(work: () => Promise<R>): Promise<R> => {
    const t = Date.now();
    try {
      return await work();
    } finally {
      stats.trips++;
      stats.ms += Date.now() - t;
    }
  };
  return {
    stats,
    async all<T>(sql: string, ...params: unknown[]) {
      return (await timed(() => prep({ sql, params }).all<T>())).results;
    },
    async first<T>(sql: string, ...params: unknown[]) {
      return await timed(() => prep({ sql, params }).first<T>());
    },
    async run(sql: string, ...params: unknown[]) {
      await timed(() => prep({ sql, params }).run());
    },
    async batch(stmts: Stmt[]) {
      if (stmts.length === 0) return [];
      const out = await timed(() => db.batch<Record<string, unknown>>(stmts.map(prep)));
      return out.map((r) => r.results);
    },
  };
}

export const now = () => new Date().toISOString();
export const newId = () => crypto.randomUUID();

// ── Migrations ────────────────────────────────────────────────────────────────
// The SQL files in /migrations are the single source of truth. They are applied
// automatically (no manual table creation, ever) and recorded in `d1_migrations` —
// the same bookkeeping table `wrangler d1 migrations apply` uses, so either tool can
// run them and neither will re-run what the other has done.
export const MIGRATIONS: { name: string; sql: string }[] = [
  { name: '0001_init.sql', sql: m0001 },
  { name: '0002_inquiries.sql', sql: m0002 },
  { name: '0003_avatars.sql', sql: m0003 },
  { name: '0004_guides.sql', sql: m0004 },
  { name: '0005_messages.sql', sql: m0005 },
  { name: '0006_provider_signatures.sql', sql: m0006 },
  { name: '0007_academy.sql', sql: m0007 },
  { name: '0008_profile_delete.sql', sql: m0008 },
  { name: '0009_journey_payments.sql', sql: m0009 },
  { name: '0010_receipt_proof.sql', sql: m0010 },
  { name: '0011_timeline.sql', sql: m0011 },
];

/** Splits a migration file into statements, keeping CREATE TRIGGER … END; bodies whole. */
export function splitSql(sql: string): string[] {
  const out: string[] = [];
  let current = '';
  let inTrigger = false;
  for (const rawLine of sql.split('\n')) {
    const line = rawLine.replace(/--.*$/, '').trimEnd();
    if (!line.trim()) continue;
    current += `${line}\n`;
    if (/^\s*CREATE\s+TRIGGER/i.test(line)) inTrigger = true;
    const ends = inTrigger ? /^\s*END;\s*$/i.test(line) : /;\s*$/.test(line);
    if (ends) {
      out.push(current.trim().replace(/;$/, ''));
      current = '';
      inTrigger = false;
    }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

let migrated = false;

export async function ensureMigrated(db: D1Database): Promise<string[]> {
  if (migrated) return [];
  await db
    .prepare(
      'CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)',
    )
    .run();
  const done = new Set(
    (await db.prepare('SELECT name FROM d1_migrations').all<{ name: string }>()).results.map((r) => r.name),
  );
  const applied: string[] = [];
  for (const m of MIGRATIONS) {
    if (done.has(m.name)) continue;
    // One atomic batch per migration: it applies completely or not at all.
    await db.batch([
      ...splitSql(m.sql).map((s) => db.prepare(s)),
      db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').bind(m.name),
    ]);
    applied.push(m.name);
  }
  migrated = true;
  return applied;
}

/** Test hook: forget the per-isolate "already migrated" memo. */
export const resetMigrationMemo = () => {
  migrated = false;
};

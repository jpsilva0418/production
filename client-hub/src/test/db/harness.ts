// Applies the real migrations to a throw-away PostgreSQL database, with a minimal stand-in
// for Supabase's `auth` schema (auth.users, auth.uid(), the `authenticated`/`anon` roles).
// Skips the suite when TEST_DATABASE_URL is unset.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

export const DB_URL = process.env.TEST_DATABASE_URL;
const NAME = 'client_hub_test';

const AUTH_STUB = `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email text not null, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to authenticated, anon;
grant usage on schema public to authenticated, anon;
do $$ begin if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if; end $$;
`;

export async function freshDatabase(): Promise<pg.Pool> {
  const admin = new pg.Client({ connectionString: DB_URL });
  await admin.connect();
  await admin.query(`drop database if exists ${NAME} with (force)`);
  await admin.query(`create database ${NAME}`);
  await admin.end();
  const url = new URL(DB_URL as string);
  url.pathname = `/${NAME}`;
  const pool = new pg.Pool({ connectionString: url.toString(), max: 4 });
  await pool.query(AUTH_STUB);
  const dir = join(process.cwd(), 'supabase/migrations');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) {
    await pool.query(readFileSync(join(dir, f), 'utf8'));
  }
  // Supabase grants its service role table access; mirror that for the webhook tests.
  await pool.query('grant usage on schema public, app to service_role; grant select, insert, update on all tables in schema public to service_role');
  return pool;
}

/** Runs `fn` as a signed-in user (RLS applies), inside a transaction that is rolled back
 *  unless `commit` is true. */
export async function as<T>(
  pool: pg.Pool,
  userId: string,
  fn: (q: (sql: string, params?: unknown[]) => Promise<pg.QueryResult>) => Promise<T>,
  commit = false,
): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    await c.query('set local role authenticated');
    const out = await fn((sql, params) => c.query(sql, params as unknown[]));
    await c.query(commit ? 'commit' : 'rollback');
    return out;
  } catch (err) {
    await c.query('rollback');
    throw err;
  } finally {
    c.release();
  }
}

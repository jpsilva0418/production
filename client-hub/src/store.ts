// Interim private file storage, used ONLY while Cloudflare R2 has not been activated on
// the account (R2 needs the owner to enable it in the dashboard). Files are kept inside
// a SQLite-backed Durable Object that only this Worker can reach — there is no public
// URL for anything stored here. Never used in production (see readConfig).
import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';

const CHUNK = 1024 * 1024; // SQLite values are limited to 2 MB; store 1 MB pieces
export const INTERIM_MAX_FILE = 20 * 1024 * 1024;
export const INTERIM_MAX_TOTAL = 1024 * 1024 * 1024; // stay far inside the free 5 GB

export class PortalStore extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS blob_meta (key TEXT PRIMARY KEY, size INTEGER NOT NULL, content_type TEXT NOT NULL)',
    );
    ctx.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS blob_chunks (key TEXT NOT NULL, idx INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (key, idx))',
    );
  }

  totalBytes(): number {
    return Number(this.ctx.storage.sql.exec('SELECT COALESCE(SUM(size), 0) AS n FROM blob_meta').one().n);
  }

  put(key: string, data: ArrayBuffer, contentType: string): { ok: boolean; reason?: string } {
    if (data.byteLength > INTERIM_MAX_FILE) return { ok: false, reason: 'too_large' };
    if (this.totalBytes() + data.byteLength > INTERIM_MAX_TOTAL) return { ok: false, reason: 'storage_full' };
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec('DELETE FROM blob_chunks WHERE key = ?', key);
      this.ctx.storage.sql.exec(
        'INSERT OR REPLACE INTO blob_meta (key, size, content_type) VALUES (?, ?, ?)',
        key,
        data.byteLength,
        contentType,
      );
      for (let i = 0, idx = 0; i < data.byteLength; i += CHUNK, idx++) {
        this.ctx.storage.sql.exec(
          'INSERT INTO blob_chunks (key, idx, data) VALUES (?, ?, ?)',
          key,
          idx,
          data.slice(i, Math.min(i + CHUNK, data.byteLength)),
        );
      }
    });
    return { ok: true };
  }

  get(
    key: string,
    offset = 0,
    length?: number,
  ): { size: number; contentType: string; data: ArrayBuffer } | null {
    const meta = this.ctx.storage.sql
      .exec('SELECT size, content_type FROM blob_meta WHERE key = ?', key)
      .toArray()[0];
    if (!meta) return null;
    const size = Number(meta.size);
    const start = Math.min(Math.max(0, offset), size);
    const end = Math.min(size, length === undefined ? size : start + length);
    const out = new Uint8Array(Math.max(0, end - start));
    const first = Math.floor(start / CHUNK);
    const last = Math.floor(Math.max(start, end - 1) / CHUNK);
    const rows = this.ctx.storage.sql.exec(
      'SELECT idx, data FROM blob_chunks WHERE key = ? AND idx BETWEEN ? AND ? ORDER BY idx',
      key,
      first,
      last,
    );
    for (const row of rows) {
      const chunkStart = Number(row.idx) * CHUNK;
      const chunk = new Uint8Array(row.data as ArrayBuffer);
      const from = Math.max(start, chunkStart);
      const to = Math.min(end, chunkStart + chunk.byteLength);
      if (to > from) out.set(chunk.subarray(from - chunkStart, to - chunkStart), from - start);
    }
    return { size, contentType: String(meta.content_type), data: out.buffer as ArrayBuffer };
  }

  remove(key: string): void {
    this.ctx.storage.sql.exec('DELETE FROM blob_chunks WHERE key = ?', key);
    this.ctx.storage.sql.exec('DELETE FROM blob_meta WHERE key = ?', key);
  }

  /** Preview-only: wipe everything when sample data is reset. */
  clear(): void {
    this.ctx.storage.sql.exec('DELETE FROM blob_chunks');
    this.ctx.storage.sql.exec('DELETE FROM blob_meta');
  }
}

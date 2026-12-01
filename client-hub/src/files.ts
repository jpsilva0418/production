// Private file storage. Nothing stored here ever has a public URL: every byte is served
// by an authenticated route that first checks who is asking (see routes/files.ts).
import type { Config, Env } from './env';
import { INTERIM_MAX_FILE } from './store';

export interface StoredFile {
  size: number;
  body: ReadableStream | ArrayBuffer;
  /** Present when only part of the file was requested (video seeking). */
  range?: { offset: number; length: number };
}

export interface FileStore {
  backend: 'r2' | 'interim' | 'none';
  maxBytes: number;
  put(
    key: string,
    data: ArrayBuffer | ReadableStream,
    contentType: string,
  ): Promise<{ ok: boolean; reason?: string }>;
  get(key: string, range?: { offset: number; length?: number }): Promise<StoredFile | null>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
}

// Workers accept request bodies up to 100 MB on the Free plan.
const R2_MAX_FILE = 95 * 1024 * 1024;

export const UPLOAD_TYPES: Record<string, { kind: 'photo' | 'video' | 'document'; ext: string }> = {
  'image/jpeg': { kind: 'photo', ext: 'jpg' },
  'image/png': { kind: 'photo', ext: 'png' },
  'image/webp': { kind: 'photo', ext: 'webp' },
  'image/gif': { kind: 'photo', ext: 'gif' },
  'video/mp4': { kind: 'video', ext: 'mp4' },
  'video/quicktime': { kind: 'video', ext: 'mov' },
  'video/webm': { kind: 'video', ext: 'webm' },
  'application/pdf': { kind: 'document', ext: 'pdf' },
};

/** Checks the first bytes really are what the upload claims to be. */
export function sniffMatches(contentType: string, head: Uint8Array): boolean {
  const at = (i: number) => head[i] ?? -1;
  const ascii = (from: number, len: number) => String.fromCharCode(...head.subarray(from, from + len));
  switch (contentType) {
    case 'image/jpeg':
      return at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff;
    case 'image/png':
      return at(0) === 0x89 && ascii(1, 3) === 'PNG';
    case 'image/gif':
      return ascii(0, 3) === 'GIF';
    case 'image/webp':
      return ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP';
    case 'application/pdf':
      return ascii(0, 5) === '%PDF-';
    case 'video/mp4':
    case 'video/quicktime':
      return (
        ascii(4, 4) === 'ftyp' || ascii(4, 4) === 'moov' || ascii(4, 4) === 'mdat' || ascii(4, 4) === 'wide'
      );
    case 'video/webm':
      return at(0) === 0x1a && at(1) === 0x45 && at(2) === 0xdf && at(3) === 0xa3;
    default:
      return false;
  }
}

function r2Store(bucket: R2Bucket): FileStore {
  return {
    backend: 'r2',
    maxBytes: R2_MAX_FILE,
    async put(key, data, contentType) {
      await bucket.put(key, data, { httpMetadata: { contentType } });
      return { ok: true };
    },
    async get(key, range) {
      const obj = await bucket.get(key, range ? { range } : undefined);
      if (!obj) return null;
      const r = obj.range as { offset?: number; length?: number } | undefined;
      return {
        size: obj.size,
        body: obj.body,
        range: range
          ? { offset: r?.offset ?? range.offset, length: r?.length ?? obj.size - range.offset }
          : undefined,
      };
    },
    async remove(key) {
      await bucket.delete(key);
    },
    async clear() {
      let cursor: string | undefined;
      do {
        const page = await bucket.list({ cursor });
        if (page.objects.length) await bucket.delete(page.objects.map((o) => o.key));
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
    },
  };
}

function interimStore(ns: NonNullable<Env['STORE']>): FileStore {
  const stub = () => ns.get(ns.idFromName('files'));
  return {
    backend: 'interim',
    maxBytes: INTERIM_MAX_FILE,
    async put(key, data, contentType) {
      const buf = data instanceof ArrayBuffer ? data : await new Response(data).arrayBuffer();
      return await stub().put(key, buf, contentType);
    },
    async get(key, range) {
      const res = await stub().get(key, range?.offset ?? 0, range?.length);
      if (!res) return null;
      return {
        size: res.size,
        body: res.data,
        range: range ? { offset: range.offset, length: res.data.byteLength } : undefined,
      };
    },
    async remove(key) {
      await stub().remove(key);
    },
    async clear() {
      await stub().clear();
    },
  };
}

const noStore: FileStore = {
  backend: 'none',
  maxBytes: 0,
  put: async () => ({ ok: false, reason: 'storage_unavailable' }),
  get: async () => null,
  remove: async () => {},
  clear: async () => {},
};

export function fileStore(env: Env, cfg: Config): FileStore {
  if (cfg.fileBackend === 'r2' && env.FILES) return r2Store(env.FILES);
  if (cfg.fileBackend === 'interim' && env.STORE) return interimStore(env.STORE);
  return noStore;
}

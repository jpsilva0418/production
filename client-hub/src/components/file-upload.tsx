'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { finishUpload, startUpload } from '@/lib/file-actions';

type Row = { name: string; pct: number; state: 'uploading' | 'done' | 'error'; error?: string };

/** Uploads straight to private storage (no size cap from the app), several files at once,
 *  each with its own progress bar. */
export function FileUpload({ clientId, admin = false }: { clientId: string; admin?: boolean }) {
  const router = useRouter();
  const [category, setCategory] = useState(admin ? 'deliverable' : 'brand');
  const [rows, setRows] = useState<Row[]>([]);
  const busy = rows.some((r) => r.state === 'uploading');

  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function uploadOne(file: File, i: number) {
    const type = file.type || (file.name.toLowerCase().endsWith('.heic') ? 'image/heic' : '');
    const start = await startUpload(clientId, file.name, type, file.size);
    if (!start.ok) return update(i, { state: 'error', error: start.error });
    const ok = await new Promise<boolean>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', start.signedUrl);
      xhr.setRequestHeader('content-type', type || 'application/octet-stream');
      xhr.setRequestHeader('x-upsert', 'false');
      xhr.upload.onprogress = (e) => e.lengthComputable && update(i, { pct: Math.round((e.loaded / e.total) * 100) });
      xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
      xhr.onerror = () => resolve(false);
      xhr.send(file);
    });
    if (!ok) return update(i, { state: 'error', error: 'Upload failed — the file may be over the storage limit. Try again or share a link in a request.' });
    const done = await finishUpload({ clientId, path: start.path, name: file.name, type, size: file.size, category });
    update(i, done.ok ? { state: 'done', pct: 100 } : { state: 'error', error: done.error });
  }

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!files.length) return;
    const base = rows.length;
    setRows((rs) => [...rs, ...files.map((f) => ({ name: f.name, pct: 0, state: 'uploading' as const }))]);
    await Promise.all(files.map((f, k) => uploadOne(f, base + k)));
    router.refresh();
  }

  return (
    <div className="space-y-3 rounded-2xl border border-dashed border-rule-hi p-4">
      <label className="field">
        <span>What are you uploading?</span>
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          {admin && <option value="deliverable">Delivered work (from JP)</option>}
          <option value="brand">Logo / brand files</option>
          <option value="content">Photos, videos or text for the site/posts</option>
          <option value="other">Other</option>
        </select>
      </label>
      <label className={`btn btn-primary w-full ${busy ? 'opacity-70' : ''}`}>
        {busy ? 'Uploading…' : 'Choose files'}
        <input type="file" multiple className="sr-only" onChange={onPick} disabled={busy} />
      </label>
      <p className="text-xs text-graphite">Photos, videos, PDFs, design files — any size your plan allows. You can pick several at once.</p>
      {rows.length > 0 && (
        <ul className="space-y-2" aria-live="polite">
          {rows.map((r, i) => (
            <li key={`${r.name}-${i}`} className="text-sm">
              <div className="flex justify-between gap-2">
                <span className="truncate">{r.name}</span>
                <span className={r.state === 'error' ? 'text-red-t' : r.state === 'done' ? 'text-green-t' : 'text-graphite'}>
                  {r.state === 'done' ? 'Uploaded' : r.state === 'error' ? 'Failed' : `${r.pct}%`}
                </span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-rule">
                <div className={`h-1.5 rounded-full ${r.state === 'error' ? 'bg-red-t' : 'bg-accent'}`} style={{ width: `${r.pct}%` }} />
              </div>
              {r.error && <p className="mt-1 text-xs text-red-t">{r.error}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

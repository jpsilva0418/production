'use client';
import { useActionState, useRef } from 'react';
import { type UploadState, uploadFile } from '@/lib/file-actions';

export function FileUpload({ clientId, admin = false }: { clientId: string; admin?: boolean }) {
  const [state, action, pending] = useActionState<UploadState, FormData>(uploadFile, {});
  const form = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={form}
      action={async (fd) => {
        await action(fd);
        form.current?.reset();
      }}
      className="space-y-2 rounded-2xl border border-dashed border-rule-hi p-4"
    >
      <input type="hidden" name="client_id" value={clientId} />
      <label className="field">
        <span>Upload a file (up to 4 MB)</span>
        <input type="file" name="file" required />
      </label>
      <label className="field">
        <span>What is it?</span>
        <select name="category" defaultValue={admin ? 'deliverable' : 'brand'}>
          {admin && <option value="deliverable">Delivered work (from JP)</option>}
          <option value="brand">Logo / brand files</option>
          <option value="content">Photos, videos or text for the site/posts</option>
          <option value="other">Other</option>
        </select>
      </label>
      <button className="btn btn-primary w-full" disabled={pending}>{pending ? 'Uploading…' : 'Upload'}</button>
      {state.error && <p className="text-sm text-red-t" role="alert">{state.error}</p>}
      {state.ok && <p className="text-sm text-green-t" role="status">Uploaded.</p>}
    </form>
  );
}

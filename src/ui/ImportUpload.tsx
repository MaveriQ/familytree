'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export default function ImportUpload() {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function upload(file: File) {
    setBusy(true); setMessage(null);
    const form = new FormData();
    form.set('file', file);
    const res = await fetch('/api/imports', { method: 'POST', body: form });
    const body = await res.json().catch(() => ({ message: 'Something went wrong.' }));
    setBusy(false);
    if (res.ok) router.push(`/import/${body.id}`); else setMessage(body.message);
  }
  return (
    <div>
      <p>Choose a file saved from another family tree program. Nothing is changed until you have looked at what it would add.</p>
      <label className="file">
        Choose a family file (.ged)
        <input type="file" accept=".ged,.GED,text/plain" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
      </label>
      {busy && <p role="status">Reading the file…</p>}
      {message && <p role="alert" className="error" dir="auto">{message}</p>}
    </div>
  );
}

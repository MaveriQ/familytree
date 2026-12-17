'use client';

import { useState } from 'react';

export default function ExportPanel({ canEverything }: { canEverything: boolean }) {
  const [version, setVersion] = useState<'5.5.1' | '7.0'>('7.0');
  const [living, setLiving] = useState<'include' | 'leave-out'>(canEverything ? 'include' : 'leave-out');
  const [notes, setNotes] = useState<{ recordId: string; what: string }[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function download() {
    const url = `/api/export?version=${version}&living=${living}`;
    setMessage(null);
    const a = document.createElement('a');   // a download, not a page change
    a.href = url; a.download = '';
    document.body.append(a); a.click(); a.remove();
    const res = await fetch(`${url}&report=1`);
    if (!res.ok) { setMessage((await res.json().catch(() => ({ message: 'The export did not work.' }))).message); return; }
    setNotes((await res.json()).notes);
  }
  return (
    <div>
      <fieldset>
        <legend>Which kind of file</legend>
        <label><input type="radio" name="version" checked={version === '7.0'} onChange={() => setVersion('7.0')} /> Newer (7.0)</label>
        <label><input type="radio" name="version" checked={version === '5.5.1'} onChange={() => setVersion('5.5.1')} /> Older (5.5.1), which most programs read</label>
      </fieldset>
      <fieldset>
        <legend>Details of living people</legend>
        {canEverything && <label><input type="radio" name="living" checked={living === 'include'} onChange={() => setLiving('include')} /> With everyone&apos;s details</label>}
        <label><input type="radio" name="living" checked={living === 'leave-out'} onChange={() => setLiving('leave-out')} /> Without living people&apos;s details</label>
        <p className="note">People who are not recorded as deceased are shown by name only, and notes, sources and photos only they point to are left out.</p>
      </fieldset>
      <button type="button" className="primary" onClick={() => void download()}>Download</button>
      {message && <p role="alert" className="error">{message}</p>}
      {notes && notes.length > 0 && (
        <section>
          <h3>What was written differently</h3>
          <p className="note">This file is in a different version from the one the tree was read from. These parts have no exact equivalent:</p>
          <ul>{notes.map((n, i) => <li key={i} dir="auto">{n.what}</li>)}</ul>
        </section>
      )}
    </div>
  );
}

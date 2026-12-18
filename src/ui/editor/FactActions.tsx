'use client';

import { useState } from 'react';
import { saveFactOperation } from '@/app/editor/actions';
import { allowedFact } from '@/edit/facts';
import { NAME_PARTS, type FactOperation } from '@/edit/fact-operations';

export default function FactActions({ person, family, row, token, sources, onSaved, canPrefer }: {
  person: string;
  family?: string;
  row: { index: number; label: string; tag: string; nameParts: Record<string, string>; subordinateCount: number };
  token: string;
  sources: { id: string; title: string }[];
  onSaved: () => void;
  canPrefer: boolean;
}) {
  const [mode, setMode] = useState<'remove' | 'cite' | 'name-parts'>();
  const [source, setSource] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(operation: FactOperation) {
    setBusy(true);
    setMessage('');
    try {
      const result = await saveFactOperation(person, family, row.index, token, operation);
      if (!result.ok) { setMessage(result.error); return; }
      setMode(undefined);
      setMessage('Saved.');
      onSaved();
    } catch { setMessage('This change could not be saved.'); }
    finally { setBusy(false); }
  }

  return <details>
    <summary>More for {row.label}</summary>
    {!mode && <div className="editor-buttons">
      {canPrefer && <button type="button" disabled={busy} onClick={() => void save({ kind: 'prefer' })}>Make preferred</button>}
      {row.tag === 'NAME' && <button type="button" onClick={() => setMode('name-parts')}>Edit name parts</button>}
      {(row.tag === 'NAME' || allowedFact(row.tag, !!family)) && <button type="button" onClick={() => setMode('cite')}>Add source citation</button>}
      <button type="button" onClick={() => setMode('remove')}>Remove detail…</button>
    </div>}
    {mode === 'remove' && <div>
      <p>Remove this {row.label.toLowerCase()}?
        {row.subordinateCount > 0 && ' Its attached details and citations will also be removed. Shared source records will remain.'}
      </p>
      <button type="button" disabled={busy} onClick={() => void save({ kind: 'remove', confirmed: true })}>Confirm removal</button>
    </div>}
    {mode === 'name-parts' && <form onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const fields = Object.fromEntries(Object.keys(NAME_PARTS).map((tag) => [tag, String(form.get(tag) ?? '')])
        .filter(([tag, value]) => value !== (row.nameParts[tag] ?? '')));
      void save({ kind: 'name-parts', fields });
    }}>
      <p>These parts are optional. The full name stays as entered.</p>
      {Object.entries(NAME_PARTS).map(([tag, label]) => <label key={tag}>
        {label} <input name={tag} maxLength={200} dir="auto" defaultValue={row.nameParts[tag] ?? ''} />
      </label>)}
      <button disabled={busy}>Save name parts</button>
    </form>}
    {mode === 'cite' && <form onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const value = (key: string) => String(form.get(key) ?? '');
      void save({ kind: 'cite', sourceId: source || undefined, title: value('title'), author: value('author'),
        publication: value('publication'), page: value('page'), quote: value('quote') });
    }}>
      {!!sources.length && <label>Source <select value={source} onChange={(event) => setSource(event.target.value)}>
        <option value="">Create a source</option>
        {sources.map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
      </select></label>}
      {!source && <>
        <label>Title <input name="title" maxLength={400} required dir="auto" /></label>
        <label>Author <input name="author" maxLength={300} dir="auto" /></label>
        <label>Publication details <input name="publication" maxLength={500} dir="auto" /></label>
      </>}
      <label>Page or reference <input name="page" maxLength={300} dir="auto" /></label>
      <label>Quoted text <textarea name="quote" maxLength={4000} dir="auto" /></label>
      <button disabled={busy}>Save citation</button>
    </form>}
    {mode && <button type="button" disabled={busy} onClick={() => { setMode(undefined); setMessage(''); }}>Cancel</button>}
    {message && <p role="status">{message}</p>}
  </details>;
}

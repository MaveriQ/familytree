'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { confirmUndo, previewUndo } from '@/app/editor/actions';

type Review = Extract<Awaited<ReturnType<typeof previewUndo>>, { ok: true }>['value'];

function show(value: unknown): string {
  if (value === undefined || value === null) return 'None';
  if (typeof value === 'string') return value || 'Empty';
  return JSON.stringify(value, null, 2);
}

export default function UndoButton({ id }: { id: number }) {
  const router = useRouter();
  const [review, setReview] = useState<Review>();
  const [restore, setRestore] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    setMessage('');
    setRestore([]);
    try {
      const result = await previewUndo(id);
      if (result.ok) setReview(result.value);
      else setMessage(result.error);
    } catch { setMessage('The undo review could not be loaded.'); }
    finally { setBusy(false); }
  }
  async function undo() {
    if (!review) return;
    setBusy(true);
    try {
      const result = await confirmUndo(id, review.version, restore);
      if (result.ok) { setReview(undefined); router.refresh(); }
      else { setReview(undefined); setMessage(result.error); }
    } catch { setMessage('The change could not be undone.'); }
    finally { setBusy(false); }
  }
  return <div className="undo-review">
    {!review ? <button type="button" disabled={busy} onClick={() => void load()}>Undo</button> : <>
      <p>{review.summary}</p>
      {review.later.length > 0 && <details><summary>Later tree activity</summary><ul>
        {review.later.map((action) => <li key={action.id}>{action.author} · {action.summary}</li>)}
      </ul></details>}
      {review.blocked ? <p>Later changes may depend on these relationships. Keep this action or review the affected people in the tree.</p> : <>
        <p>{review.affectedRows} records can be restored while keeping later edits. Undo can change what view-only members see.</p>
        {review.conflicts.map((conflict) => {
          const key = JSON.stringify(conflict.path);
          return <fieldset key={key}>
            <legend>{conflict.path.join(' / ')}</legend>
            <dl>
              <dt>Before</dt><dd><pre>{show(conflict.before)}</pre></dd>
              <dt>Originally saved</dt><dd><pre>{show(conflict.saved)}</pre></dd>
              <dt>Current</dt><dd><pre>{show(conflict.current)}</pre></dd>
            </dl>
            <label><input type="checkbox" checked={restore.includes(key)} onChange={(event) =>
              setRestore((previous) => event.target.checked ? [...previous, key] : previous.filter((entry) => entry !== key))} />
              Restore the earlier value
            </label>
          </fieldset>;
        })}
        <button type="button" disabled={busy || (!review.affectedRows && !restore.length)} onClick={() => void undo()}>Confirm undo</button>
      </>}
      <button type="button" disabled={busy} onClick={() => setReview(undefined)}>Cancel</button>
    </>}
    {message && <p role="alert">{message}</p>}
  </div>;
}

'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { reverseLatestEdit } from '@/app/editor/actions';

export default function UndoButton({ id }: { id: number }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function undo() {
    setBusy(true);
    try {
      const result = await reverseLatestEdit(id);
      if (result.ok) router.refresh();
      else setMessage(result.error);
    } catch { setMessage('The change could not be undone.'); }
    finally { setBusy(false); setConfirm(false); }
  }
  return <div>
    {!confirm ? <button type="button" onClick={() => setConfirm(true)}>Undo</button> : <>
      <p>Undo this change and restore the previous values? This may change which details view-only members can see.</p>
      <button type="button" disabled={busy} onClick={() => void undo()}>Confirm undo</button>
      <button type="button" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
    </>}
    {message && <p role="alert">{message}</p>}
  </div>;
}

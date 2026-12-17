'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { applyRemoval, previewRemoval } from '@/app/editor/actions';
import type { Removal } from '@/edit/remove';

type Review = Extract<Awaited<ReturnType<typeof previewRemoval>>, { ok: true }>['value'];

export default function RemovalPanel({ target }: { target: Removal }) {
  const router = useRouter();
  const [review, setReview] = useState<Review>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function run(confirm: boolean) {
    setBusy(true);
    setMessage('');
    try {
      if (confirm && review) {
        const response = await applyRemoval(target, review.version);
        if (response.ok) {
          setReview(undefined);
          setMessage('Saved. The change can be undone from History.');
          router.refresh();
        } else setMessage(response.error);
      } else {
        const response = await previewRemoval(target);
        if (response.ok) setReview(response.value);
        else setMessage(response.error);
      }
    } catch { setMessage('Could not complete the request.'); }
    finally { setBusy(false); }
  }
  return <section className="editor-fields">
    {!review && <button type="button" disabled={busy} onClick={() => void run(false)}>
      {target.family ? 'Review unlink' : 'Review deletion'}
    </button>}
    {review && <>
      <p dir="auto">{target.family ? 'Unlink ' : 'Delete '}{review.person}? Other people remain in the tree.</p>
      <ul>{review.families.map((family) => <li key={family.id} dir="auto">
        Parents or partners · {family.parents.join(', ') || 'Unknown'}. Children · {family.children.join(', ') || 'None'}.
      </li>)}</ul>
      <div className="editor-buttons">
        <button type="button" disabled={busy} onClick={() => void run(true)}>{target.family ? 'Confirm unlink' : 'Confirm deletion'}</button>
        <button type="button" disabled={busy} onClick={() => setReview(undefined)}>Cancel</button>
      </div>
    </>}
    <p role="status">{message}</p>
  </section>;
}

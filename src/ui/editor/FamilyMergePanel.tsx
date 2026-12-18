'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { applyFamilyMerge, previewFamilyMerge } from '@/app/editor/actions';

type Review = Extract<Awaited<ReturnType<typeof previewFamilyMerge>>, { ok: true }>['value'];

export default function FamilyMergePanel({ survivor, candidates }: {
  survivor: string; candidates: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [source, setSource] = useState('');
  const [review, setReview] = useState<Review>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function run(commit: boolean) {
    setBusy(true);
    setMessage('');
    try {
      if (commit && review) {
        const result = await applyFamilyMerge(survivor, source, review.version);
        if (result.ok) { setReview(undefined); setSource(''); setMessage('Family records combined.'); router.refresh(); }
        else setMessage(result.error);
      } else {
        const result = await previewFamilyMerge(survivor, source);
        if (result.ok) setReview(result.value);
        else setMessage(result.error);
      }
    } catch { setMessage('The family records could not be combined.'); }
    finally { setBusy(false); }
  }
  return <details>
    <summary>Review duplicate families</summary>
    <label>Family to combine <select value={source} onChange={(event) => { setSource(event.target.value); setReview(undefined); }}>
      <option value="">Choose another record for the couple</option>
      {candidates.map((entry) => <option value={entry.id} key={entry.id}>{entry.label}</option>)}
    </select></label>
    {!review && <button type="button" disabled={!source || busy} onClick={() => void run(false)}>Compare families</button>}
    {review && <>
      <div className="merge-columns">{review.families.map((entry, index) => <div key={entry.id}>
        <h3>{index ? 'Family to combine' : 'Family to keep'}</h3>
        <p dir="auto">{entry.children.join(', ') || 'No recorded children'}</p>
        <ul>{entry.facts.map((fact, key) => <li key={key} dir="auto">{fact}</li>)}</ul>
      </div>)}</div>
      <button type="button" disabled={busy} onClick={() => void run(true)}>Confirm family merge</button>{' '}
      <button type="button" disabled={busy} onClick={() => setReview(undefined)}>Cancel</button>
    </>}
    {message && <p role="status">{message}</p>}
  </details>;
}

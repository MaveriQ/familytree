'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { applyMerge, previewMerge } from '@/app/editor/actions';
import PersonSearch from './PersonSearch';

type Review = Extract<Awaited<ReturnType<typeof previewMerge>>, { ok: true }>['value'];

export default function MergePanel({ person }: { person: string }) {
  const router = useRouter();
  const [other, setOther] = useState<string>();
  const [swap, setSwap] = useState(false);
  const [review, setReview] = useState<Review>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function compare(id: string, reverse: boolean) {
    setOther(id);
    setSwap(reverse);
    setReview(undefined);
    setBusy(true);
    setMessage('');
    try {
      const result = await previewMerge(reverse ? id : person, reverse ? person : id);
      if (result.ok) setReview(result.value);
      else setMessage(result.error);
    } catch { setMessage('The comparison could not be loaded.'); }
    finally { setBusy(false); }
  }
  async function merge() {
    if (!review) return;
    setBusy(true);
    try {
      const result = await applyMerge(review.survivor.id, review.source.id, review.version);
      if (result.ok) {
        setReview(undefined);
        setOther(undefined);
        router.replace('/?person=' + encodeURIComponent(review.survivor.id));
        router.refresh();
      } else setMessage(result.error);
    } catch { setMessage('The merge could not be saved.'); }
    finally { setBusy(false); }
  }
  return <section className="editor-fields" aria-label="Merge review">
    {!busy && <PersonSearch onSelect={(id) => void compare(id, false)} />}
    {other && <button type="button" disabled={busy} onClick={() => void compare(other, !swap)}>Switch which person stays</button>}
    <p role="status">{message}</p>
    {review && <>
      <div className="merge-columns">{[review.survivor, review.source].map((entry, index) => <div key={entry.id}>
        <h3 dir="auto">{index ? 'Combine' : 'Keep'} · {entry.name}</h3>
        <ul>{entry.facts.map((fact, row) => <li dir="auto" key={row}>{fact}</li>)}</ul>
        {entry.families.map((family, row) => <p dir="auto" key={row}>Family · {family}</p>)}
      </div>)}</div>
      <p>The combined entry will have {review.entries} recorded details. The first person keeps their place in the tree.</p>
      {review.combinedFamilies > 0 && <p>
        {review.combinedFamilies} duplicate family records will be combined. Their children and marriage records stay in the tree.
      </p>}
      <button type="button" disabled={busy} onClick={() => void merge()}>Confirm merge</button>{' '}
      <button type="button" disabled={busy} onClick={() => { setReview(undefined); setOther(undefined); }}>Cancel</button>
    </>}
  </section>;
}

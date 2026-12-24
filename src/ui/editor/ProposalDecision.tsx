'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { reviewProposal } from '@/app/history/actions';

export default function ProposalDecision({ id }: { id: number }) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, start] = useTransition();
  function decide(approve: boolean) {
    start(async () => {
      try {
        const result = await reviewProposal(id, approve, reason, confirmed);
        if (result.error) { setMessage(result.error); return; }
        router.refresh();
      } catch {
        setMessage('The decision could not be saved. Try again.');
      }
    });
  }
  return <div>
    <label>Decision reason (optional) <input maxLength={400} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
    <label><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
      I reviewed the changes, including any effect on what view-only members can see.
    </label>
    <button type="button" disabled={busy || !confirmed} onClick={() => decide(true)}>Approve</button>
    <button type="button" disabled={busy} onClick={() => decide(false)}>Decline</button>
    {message && <p role="alert">{message}</p>}
  </div>;
}

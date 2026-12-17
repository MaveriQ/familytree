'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { acceptMyInvitation } from '@/app/accept/actions';
import { roleWithArticle } from '@/server/access';
import type { Waiting } from '@/server/dal/members';

/** The invitation screen. After a refused Join it shows the reason and the invitation as it now stands, so the person decides again. */
export default function JoinPanel({ initial }: { initial: Waiting }) {
  const router = useRouter();
  const [inv, setInv] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const join = () => start(async () => {
    let r: Awaited<ReturnType<typeof acceptMyInvitation>>;
    try { r = await acceptMyInvitation(inv.id, inv.revision); }
    catch { setError('That did not work. Sign in again and try once more.'); return; }
    if (!r) return;
    setError(r.error);
    if (r.current) setInv(r.current); else router.refresh();
  });
  if (inv.expired) {
    return (
      <>
        <h1>Your invitation has expired</h1>
        <p>{inv.invitedBy ? `Ask ${inv.invitedBy} to send it again.` : 'Run the owner command again, as the README explains.'}</p>
        {error && <p role="alert">{error}</p>}
      </>
    );
  }
  return (
    <>
      <h1>You&apos;ve been invited</h1>
      <p>{inv.invitedBy ? `${inv.invitedBy} invited you to the family tree as ${roleWithArticle(inv.role)}.` : "You've been set up as the first owner of the family tree."}</p>
      <p><button type="button" onClick={join} disabled={busy}>Join the family tree</button></p>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

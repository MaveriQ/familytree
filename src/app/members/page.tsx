import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { inviteSender } from '@/server/auth/invite-sender';
import { listMembers, retryRevocations } from '@/server/dal/members';
import { asMember } from '@/server/dal/session';
import MembersPanel from '@/ui/MembersPanel';
import Shell from '@/ui/Shell';

export default async function Page() {
  await connection();
  return (
    <Shell current="members" title="Members">
      {async ({ can }) => {
        if (!can.includes('members')) notFound();
        const rows = await asMember(async (d, m) => {
          if (m.role !== 'owner') notFound();
          try { await retryRevocations(d, await inviteSender(), { limit: 3, timeoutMs: 1000 }); } catch { /* the email service can't be reached just now: the list still shows */ }
          return listMembers(d, m);
        });
        return <MembersPanel rows={rows} />;
      }}
    </Shell>
  );
}

import { pendingCount } from '@/server/dal/approvals';
import { whoIsVisiting } from '@/server/dal/member';
import { asMember, permissionsOf } from '@/server/dal/session';
import { Forbidden } from '@/server/errors';
import { authMode } from '@/server/auth/mode';
import AccountButton from './AccountButton';
import Gate from './Gate';
import PersonSearch from './editor/PersonSearch';
import NavLinks from './NavLinks';

/**
 * A page other than the tree: a bar with the links, and the page itself. Someone who is not a member gets only the gate:
 * no bar, and the page's own code is never run. A refusal later on shows in words, not as an error.
 */
export default async function Shell({ current, title, children }: {
  current: string; title: string; children: (ctx: { can: string[] }) => Promise<React.ReactNode>;
}) {
  const visitor = await whoIsVisiting();
  if (visitor.kind === 'signed-out') return <Gate kind={authMode() === 'off' ? 'not-set-up' : 'signed-out'} />;
  if (visitor.kind === 'stranger') return <Gate kind="no-access" />;
  const can = permissionsOf(visitor.member);
  const approvals = visitor.member.role === 'owner' ? await asMember(pendingCount) : 0;
  let body: React.ReactNode;
  try {
    body = await children({ can });
  } catch (e) {
    if (!(e instanceof Forbidden)) throw e;
    body = <p>You don&apos;t have permission to see this.</p>;
  }
  return (
    <div className="page">
      <header className="bar"><h1>Family tree</h1><NavLinks approvals={approvals} can={can} current={current} /><PersonSearch /><div className="account"><AccountButton /></div></header>
      <main className="content"><h2>{title}</h2>{body}</main>
    </div>
  );
}

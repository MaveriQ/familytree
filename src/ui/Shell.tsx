import { Forbidden } from '@/server/dal/tree';
import { asMember, permissionsOf } from '@/server/dal/session';
import NavLinks from './NavLinks';

/** A page other than the tree: a bar with the links, and the page itself. A refusal shows in words, not as an error. */
export default async function Shell({ current, title, children }: {
  current: string; title: string; children: (ctx: { can: string[] }) => Promise<React.ReactNode>;
}) {
  const can = await asMember(async (_d, m) => permissionsOf(m));
  let body: React.ReactNode;
  try {
    body = await children({ can });
  } catch (e) {
    if (!(e instanceof Forbidden)) throw e;
    body = <p>You don&apos;t have permission to see this.</p>;
  }
  return (
    <div className="page">
      <header className="bar"><h1>Family tree</h1><NavLinks can={can} current={current} /></header>
      <main className="content"><h2>{title}</h2>{body}</main>
    </div>
  );
}

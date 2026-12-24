import Link from 'next/link';
import { connection } from 'next/server';
import { treePage } from '@/server/dal/page-data';
import AccountButton from '@/ui/AccountButton';
import Gate from '@/ui/Gate';
import PersonSearch from "@/ui/editor/PersonSearch";
import { AddPerson } from '@/ui/editor/EditPanel';
import TreeApp from '@/ui/TreeApp';

export default async function Page({ searchParams }: { searchParams: Promise<{ imported?: string; person?: string }> }) {
  await connection(); // read the database on every request, never at build time
  const { imported, person } = await searchParams;
  const page = await treePage();
  if (page.kind === 'signed-out') return <Gate kind={page.setUp ? 'signed-out' : 'not-set-up'} />;
  if (page.kind === 'no-access') return <Gate kind={page.invitation ? 'invited' : 'no-access'} invitation={page.invitation} />;
  if (page.kind === 'forbidden') {
    return (
      <main className="message">
        <h1>You don&apos;t have permission to see this</h1>
      </main>
    );
  }
  if (page.kind === 'empty') {
    return (
      <main className="message">
        <div className="account"><AccountButton /></div>
        <h1>There is no family tree yet</h1>
        <PersonSearch />
        {page.canEdit && <details><summary>Add the first person</summary><AddPerson version={page.version} /></details>}
        {page.canImport ? <p><Link href="/import">Import a family file</Link> to start.</p> : <p>Ask the owner to import a family file.</p>}
      </main>
    );
  }
  const { view } = page;
  const m = /^(\d+),(\d+)$/.exec(imported ?? '');
  const notice = !imported ? null : !m ? 'Imported.' : m[1] === '0' && m[2] === '0' ? 'Nothing in that file changed the tree.'
    : `Imported ${m[1]} new ${m[1] === '1' ? 'person' : 'people'} and ${m[2]} ${m[2] === '1' ? 'detail' : 'details'}.`;
  return <TreeApp approvals={page.approvals} key={person ?? ""} requestedPerson={person} version={view.version} data={view.data} start={view.start} checks={view.checks} storeKey={view.storeKey} homePerson={view.homePerson} homeNeverSet={view.homeNeverSet} showTour={view.showTour} can={view.can} notice={notice} account={<AccountButton />} />;
}

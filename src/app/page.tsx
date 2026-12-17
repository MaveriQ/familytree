import { connection } from 'next/server';
import { treePage } from '@/server/dal/page-data';
import TreeApp from '@/ui/TreeApp';

export default async function Page() {
  await connection(); // read the database on every request, never at build time
  const page = await treePage();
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
        <h1>There is no family tree yet</h1>
        {page.canImport ? <p><a href="/import">Import a family file</a> to start.</p> : <p>Ask the owner to import a family file.</p>}
      </main>
    );
  }
  const { view } = page;
  return <TreeApp data={view.data} start={view.start} checks={view.checks} storeKey={view.storeKey} can={view.can} />;
}

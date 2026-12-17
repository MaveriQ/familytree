import { connection } from 'next/server';
import { loadTree, LoadError, type Loaded } from '@/server/load-tree';
import TreeApp from '@/ui/TreeApp';

export default async function Page() {
  await connection(); // read the file on every request, never at build time
  let loaded: Loaded;
  try {
    loaded = await loadTree();
  } catch (e) {
    if (!(e instanceof LoadError)) throw e;
    return (
      <main className="message">
        <h1>The family tree can&apos;t be shown</h1>
        <p>{e.message}</p>
      </main>
    );
  }
  return <TreeApp data={loaded.data} start={loaded.start} problems={loaded.problems} fileKey={loaded.fileKey} />;
}

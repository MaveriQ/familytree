import Link from 'next/link';
import { connection } from 'next/server';
import { ImportError, reviewImport } from '@/server/dal/imports';
import { asMember } from '@/server/dal/session';
import ImportReview from '@/ui/ImportReview';
import Shell from '@/ui/Shell';

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ stale?: string }> }) {
  await connection();
  const { id } = await params;
  const { stale } = await searchParams;
  return (
    <Shell current="import" title="Review before importing">
      {async ({ can }) => {
        if (!can.includes('import')) return <p>You don&apos;t have permission to import files.</p>;
        if (!/^\d+$/.test(id)) return <p>That import is no longer there.</p>;
        try {
          const { review, based, fileName } = await asMember((d, m) => reviewImport(d, m, Number(id), {}));
          return <ImportReview id={Number(id)} fileName={fileName} initial={review} initialBased={based}
            notice={stale ? 'The tree changed while you were reviewing. Here is the updated review.' : null} />;
        } catch (e) {
          if (e instanceof ImportError) return <p>{e.message} <Link href="/import">Choose another file</Link></p>;
          throw e;
        }
      }}
    </Shell>
  );
}

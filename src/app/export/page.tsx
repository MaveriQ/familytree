import { connection } from 'next/server';
import ExportPanel from '@/ui/ExportPanel';
import Shell from '@/ui/Shell';

export default async function Page() {
  await connection();
  return (
    <Shell current="export" title="Export">
      {async ({ can }) => can.includes('export-without-living')
        ? <ExportPanel canEverything={can.includes('export-everything')} />
        : <p>You don&apos;t have permission to export files.</p>}
    </Shell>
  );
}

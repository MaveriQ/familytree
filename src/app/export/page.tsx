import { connection } from 'next/server';
import ExportPanel from '@/ui/ExportPanel';
import Shell from '@/ui/Shell';

export default async function Page() {
  await connection();
  return (
    <Shell current="export" title="Export">
      {async ({ can }) => <ExportPanel canEverything={can.includes('export-everything')} />}
    </Shell>
  );
}

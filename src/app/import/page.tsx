import { connection } from 'next/server';
import Shell from '@/ui/Shell';
import ImportUpload from '@/ui/ImportUpload';

export default async function Page() {
  await connection();
  return (
    <Shell current="import" title="Import a family file">
      {async ({ can }) => can.includes('import')
        ? <ImportUpload />
        : <p>You don&apos;t have permission to import files.</p>}
    </Shell>
  );
}

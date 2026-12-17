import { connection } from 'next/server';
import { listNotDeceased } from '@/server/dal/living';
import { asMember } from '@/server/dal/session';
import LivingList from '@/ui/LivingList';
import Shell from '@/ui/Shell';

export default async function Page() {
  await connection();
  return (
    <Shell current="living" title="Living people">
      {async () => {
        const { rows, based } = await asMember((d, m) => listNotDeceased(d, m));
        return <LivingList rows={rows} based={based} />;
      }}
    </Shell>
  );
}

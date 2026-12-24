import { connection } from "next/server";
import { whoIsVisiting } from '@/server/dal/member';
import { treePage } from '@/server/dal/page-data';
import SettingsForm from '@/ui/SettingsForm';
import Shell from '@/ui/Shell';

export default async function SettingsPage() {
  await connection();
  return (
    <Shell current="settings" title="Settings">
      {async () => {
        const page = await treePage();
        if (page.kind !== 'ok') return <p>Tree preferences are available when you have a family tree to view.</p>;
        const visitor = await whoIsVisiting();
        const canReplayTour = visitor.kind === 'member' && visitor.member.role === 'editor';
        const { storeKey, data, homePerson, homeNeverSet } = page.view;
        return <SettingsForm canReplayTour={canReplayTour} storeKey={storeKey} homePerson={homePerson} homeNeverSet={homeNeverSet} people={Object.fromEntries(data.people.map(({ id, name }) => [id, name]))} />;
      }}
    </Shell>
  );
}

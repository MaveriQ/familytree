'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { saveHomePerson, saveTourSeen } from '@/app/settings/actions';
import PersonSearch from './editor/PersonSearch';
import { defaultViewKey, selfKey, store, useStored } from './tree-preferences';
import { useBrowserHomePerson } from './useBrowserHomePerson';

export default function SettingsForm({ storeKey, people, homePerson, homeNeverSet, canReplayTour }: { canReplayTour: boolean; storeKey: string; people: Record<string, string>; homePerson: string | null; homeNeverSet: boolean }) {
  const router = useRouter();
  const [error, setError] = useState('');
  const viewKey = defaultViewKey(storeKey);
  useBrowserHomePerson(storeKey, homeNeverSet, (id) => Object.hasOwn(people, id));
  const defaultView = useStored(viewKey);
  const person = homePerson && Object.hasOwn(people, homePerson) ? people[homePerson] : null;

  async function save(id: string | null) {
    setError('');
    try {
      const r = await saveHomePerson(id);
      if ('error' in r) setError(r.error); else router.refresh();
    } catch { setError('That did not work. Check your connection and try again.'); }
  }

  async function replay() {
    setError('');
    try {
      const r = await saveTourSeen(false);
      if ('error' in r) setError(r.error); else router.push('/');
    } catch { setError('That did not work. Check your connection and try again.'); }
  }

  return (
    <>
      <p>Your Home Person is saved to your account. The default view is saved in this browser.</p>
      <p>
        <label>
          Default tree view{' '}
          <select value={defaultView === 'whole' ? 'whole' : 'around'} onChange={(event) => store(viewKey, event.target.value)}>
            <option value="around">Around a person</option>
            <option value="whole">Whole tree</option>
          </select>
        </label>
      </p>
      <section aria-labelledby="home-person" data-testid="home-person-key" data-key={selfKey(storeKey)}>
        <h3 id="home-person">Home Person</h3>
        <p>Choose your record to start the tree there and see how other people are related to you.</p>
        <p role="status" dir="auto">{person ? `Selected person: ${person}` : 'No person selected'}</p>
        <PersonSearch onSelect={(id) => { if (Object.hasOwn(people, id)) void save(id); }} />
        {person && <button type="button" onClick={() => void save(null)}>Clear selection</button>}
      </section>
      {canReplayTour && <p><button type="button" onClick={() => void replay()}>Show the tour again</button></p>}
      {error && <p role="alert">{error}</p>}
    </>
  );
}

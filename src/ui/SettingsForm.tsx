'use client';

import PersonSearch from './editor/PersonSearch';
import { defaultViewKey, selfKey, store, useStored } from './tree-preferences';

export default function SettingsForm({ storeKey, people }: { storeKey: string; people: Record<string, string> }) {
  const personKey = selfKey(storeKey);
  const viewKey = defaultViewKey(storeKey);
  const savedPerson = useStored(personKey);
  const defaultView = useStored(viewKey);
  const person = savedPerson && Object.hasOwn(people, savedPerson) ? people[savedPerson] : null;

  return (
    <>
      <p>Your choices are saved for this tree in this browser.</p>
      <p>
        <label>
          Default tree view{' '}
          <select value={defaultView === 'whole' ? 'whole' : 'around'} onChange={(event) => store(viewKey, event.target.value)}>
            <option value="around">Around a person</option>
            <option value="whole">Whole tree</option>
          </select>
        </label>
      </p>
      <section aria-labelledby="home-person">
        <h3 id="home-person">Home Person</h3>
        <p>Choose your record to start the tree there and see how other people are related to you.</p>
        <p role="status" dir="auto">{person ? `Selected person: ${person}` : 'No person selected'}</p>
        <PersonSearch onSelect={(id) => { if (Object.hasOwn(people, id)) store(personKey, id); }} />
        {savedPerson && <button type="button" onClick={() => store(personKey, null)}>Clear selection</button>}
      </section>
    </>
  );
}

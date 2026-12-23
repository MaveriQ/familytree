'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { saveHomePerson } from '@/app/settings/actions';
import { selfKey, store } from './tree-preferences';

/** Moves a Home Person chosen before it was kept on the server. Copied only if the account has never had one; then forgotten here. */
export function useBrowserHomePerson(storeKey: string, neverSet: boolean, known: (id: string) => boolean): void {
  const router = useRouter();
  useEffect(() => {
    const key = selfKey(storeKey);
    const saved = window.localStorage.getItem(key);
    if (saved === null) return;
    if (!neverSet) { store(key, null); return; }
    if (!known(saved)) return;
    saveHomePerson(saved, true).then((r) => {
      if ('error' in r) return;
      store(key, null);
      router.refresh();
    }).catch(() => undefined);   // tried again on the next visit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeKey, neverSet]);
}

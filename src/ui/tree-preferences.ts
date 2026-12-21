'use client';

import { useSyncExternalStore } from 'react';

const subscribe = (notify: () => void) => {
  window.addEventListener('storage', notify);
  window.addEventListener('familytree-storage', notify);
  return () => { window.removeEventListener('storage', notify); window.removeEventListener('familytree-storage', notify); };
};
export const useStored = (key: string) => useSyncExternalStore(subscribe, () => window.localStorage.getItem(key), () => null);
export const store = (key: string, value: string | null) => {
  if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value);
  window.dispatchEvent(new Event('familytree-storage'));
};

export const selfKey = (storeKey: string) => `familytree.me.${storeKey}`;
export const defaultViewKey = (storeKey: string) => `familytree.default-view.${storeKey}`;

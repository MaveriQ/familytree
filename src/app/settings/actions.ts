'use server';

import { setHomePerson } from '@/server/dal/home';
import { asMember } from '@/server/dal/session';
import { setTourSeen } from '@/server/dal/tour';
import { AccessError, Forbidden } from '@/server/errors';

export async function saveHomePerson(person: string | null, onlyIfNeverSet?: boolean): Promise<{ ok: true } | { error: string }> {
  try {
    await asMember((d, member) => setHomePerson(d, member, typeof person === 'string' ? person : null, { onlyIfNeverSet: onlyIfNeverSet === true }));
    return { ok: true };
  } catch (e) {
    if (e instanceof AccessError || e instanceof Forbidden) return { error: e.message };
    throw e;
  }
}

export async function saveTourSeen(seen: boolean): Promise<{ ok: true } | { error: string }> {
  try {
    await asMember((d, member) => setTourSeen(d, member, seen === true));
    return { ok: true };
  } catch (e) {
    if (e instanceof AccessError || e instanceof Forbidden) return { error: e.message };
    throw e;
  }
}

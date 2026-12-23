'use server';

import { setHomePerson } from '@/server/dal/home';
import { asMember } from '@/server/dal/session';
import { AccessError, Forbidden } from '@/server/errors';

export async function saveHomePerson(person: string | null): Promise<{ ok: true } | { error: string }> {
  try {
    await asMember((d, member) => setHomePerson(d, member, typeof person === 'string' ? person : null));
    return { ok: true };
  } catch (e) {
    if (e instanceof AccessError || e instanceof Forbidden) return { error: e.message };
    throw e;
  }
}

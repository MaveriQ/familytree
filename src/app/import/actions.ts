'use server';

import { redirect } from 'next/navigation';
import type { Decisions, Review } from '@/import/review';
import { applyPendingImport, cancelImport, ImportError, reviewImport } from '@/server/dal/imports';
import { asMember } from '@/server/dal/session';
import { Forbidden } from '@/server/dal/tree';

export type Reviewed = { review: Review; based: number } | { error: string };

/** The review again, with these answers to "is this the same person?". Nothing is stored. */
export async function reviewWith(id: number, matches: Record<string, string>): Promise<Reviewed> {
  try {
    const { review, based } = await asMember((d, m) => reviewImport(d, m, id, matches));
    return { review, based };
  } catch (e) {
    if (e instanceof Forbidden || e instanceof ImportError) return { error: e.message };
    throw e;
  }
}

export async function confirmImport(id: number, decisions: Decisions, based: number): Promise<{ error: string }> {
  let res;
  try {
    res = await asMember((d, m) => applyPendingImport(d, m, id, decisions, based));
  } catch (e) {
    if (e instanceof Forbidden || e instanceof ImportError || (e instanceof Error && /answer|matched|choice|couples/.test(e.message))) return { error: e.message };
    throw e;
  }
  if ('stale' in res) redirect(`/import/${id}?stale=1`);
  if ('alreadyApplied' in res) redirect('/?imported=done');
  if ('unchanged' in res) redirect('/?imported=0,0');
  redirect(`/?imported=${res.newPeople},${res.details}`);
}

export async function discardImport(id: number): Promise<void> {
  await asMember((d, m) => cancelImport(d, m, id));
  redirect('/');
}

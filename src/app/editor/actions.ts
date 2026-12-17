'use server';

import { addRelative, detailsFor, patchDetail, setPersonStatus, setStartingPerson } from '@/server/dal/editor';
import { AccessError, Forbidden } from '@/server/errors';
import { StaleError } from '@/server/dal/action';
import { findPeople } from '@/server/dal/search';
import { mergePerson, reviewPersonMerge } from '@/server/dal/merge';
import { removeFromTree, reviewRemoval } from '@/server/dal/remove';
import type { Removal } from '@/edit/remove';
import { undoLatest } from '@/server/dal/undo';
import { asMember } from '@/server/dal/session';

export async function searchPeople(query: string, page = 0) {
  return asMember((db, member) => findPeople(db, member, query, page));
}

export async function personDetails(id: string, family?: string) {
  return asMember((db, member) => detailsFor(db, member, id, family));
}

async function mutation<T>(work: () => Promise<T>) {
  try { return { ok: true as const, value: await work() }; }
  catch (error) {
    if (error instanceof StaleError) return { ok: false as const, error: 'The tree changed while you were editing. Review the latest values before saving.' };
    if (error instanceof AccessError || error instanceof Forbidden) return { ok: false as const, error: error.message };
    throw error;
  }
}

export async function saveDetail(id: string, family: string | undefined, token: string, patch: Parameters<typeof patchDetail>[5]) {
  return mutation(() => asMember((db, member) => patchDetail(db, member, id, family, token, patch)));
}

export async function saveRelative(input: Parameters<typeof addRelative>[2], version: number) {
  return mutation(() => asMember((db, member) => addRelative(db, member, input, version)));
}

export async function reverseLatestEdit(id: number) {
  return mutation(() => asMember((db, member) => undoLatest(db, member, id)));
}

export async function previewMerge(survivor: string, source: string) {
  return mutation(() => asMember((db, member) => reviewPersonMerge(db, member, survivor, source)));
}

export async function applyMerge(survivor: string, source: string, version: number) {
  return mutation(() => asMember((db, member) => mergePerson(db, member, survivor, source, version)));
}

export async function previewRemoval(target: Removal) {
  return mutation(() => asMember((db, member) => reviewRemoval(db, member, target)));
}

export async function applyRemoval(target: Removal, version: number) {
  return mutation(() => asMember((db, member) => removeFromTree(db, member, target, version)));
}

export async function savePersonStatus(id: string, token: string, status: Parameters<typeof setPersonStatus>[4], reveal: boolean) {
  return mutation(() => asMember((db, member) => setPersonStatus(db, member, id, token, status, reveal)));
}

export async function saveStartingPerson(id: string) {
  return mutation(() => asMember((db, member) => setStartingPerson(db, member, id)));
}

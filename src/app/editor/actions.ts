'use server';

import { addRelative, DetailConflict, detailsFor, patchDetail, setPersonStatus, setStartingPerson } from '@/server/dal/editor';
import { AccessError, Forbidden } from '@/server/errors';
import { StaleError, SubmittedForApproval } from '@/server/dal/action';
import { changeParentLink } from '@/server/dal/family';
import { changeFact } from '@/server/dal/fact-operations';
import type { FactOperation } from '@/edit/fact-operations';
import { findPeople } from '@/server/dal/search';
import { mergeFamilies, mergePerson, reviewFamilyMerge, reviewPersonMerge } from '@/server/dal/merge';
import { removeFromTree, reviewRemoval } from '@/server/dal/remove';
import type { Removal } from '@/edit/remove';
import { applyUndo, reviewUndo } from '@/server/dal/undo';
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
    if (error instanceof SubmittedForApproval) return { ok: false as const, error: error.message, proposalId: error.proposalId };
    if (error instanceof StaleError) return { ok: false as const, error: 'The tree changed while you were editing. Review the latest values before saving.' };
    if (error instanceof AccessError || error instanceof Forbidden) return { ok: false as const, error: error.message };
    if (error instanceof Error && 'code' in error &&
        ((error.code === '42703' && error.message.includes('"undo_of"')) ||
         (error.code === '42P01' && error.message.includes('"editor_requests"')))) {
      return { ok: false as const, error: 'The database needs the Plan 4 upgrade. Run npm run db:migrate from the app folder, then retry.' };
    }
    throw error;
  }
}

export async function saveDetail(id: string, family: string | undefined, token: string, patch: Parameters<typeof patchDetail>[5], resolveToken?: string, source?: string, proposalNote?: string) {
  return mutation(async () => {
    try {
      await asMember((db, member) => patchDetail(db, member, id, family, token, patch, resolveToken, source, proposalNote));
      return { conflict: null };
    } catch (error) {
      if (error instanceof DetailConflict) return {
        conflict: {
          token: error.currentToken,
          fields: error.fields.map((field) => ({ path: field.path, initial: field.saved, current: field.current, proposed: field.before })),
        },
      };
      throw error;
    }
  });
}

export async function saveRelative(input: Parameters<typeof addRelative>[2], version: number) {
  return mutation(() => asMember((db, member) => addRelative(db, member, input, version)));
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

export async function savePersonStatus(id: string, token: string, status: Parameters<typeof setPersonStatus>[4], reveal: boolean, source?: string) {
  return mutation(() => asMember((db, member) => setPersonStatus(db, member, id, token, status, reveal, source)));
}

export async function saveStartingPerson(id: string) {
  return mutation(() => asMember((db, member) => setStartingPerson(db, member, id)));
}

export async function previewUndo(id: number) {
  return mutation(() => asMember((db, member) => reviewUndo(db, member, id)));
}

export async function confirmUndo(id: number, version: number, restore: string[]) {
  return mutation(() => asMember((db, member) => applyUndo(db, member, id, version, restore)));
}

export async function saveParentLink(family: string, child: string, link: Parameters<typeof changeParentLink>[4], version: number) {
  return mutation(() => asMember((db, member) => changeParentLink(db, member, family, child, link, version)));
}

export async function saveFactOperation(person: string, family: string | undefined, index: number, token: string, operation: FactOperation) {
  return mutation(() => asMember((db, member) => changeFact(db, member, person, family, index, token, operation)));
}

export async function previewFamilyMerge(survivor: string, source: string) {
  return mutation(() => asMember((db, member) => reviewFamilyMerge(db, member, survivor, source)));
}

export async function applyFamilyMerge(survivor: string, source: string, version: number) {
  return mutation(() => asMember((db, member) => mergeFamilies(db, member, survivor, source, version)));
}

import type { Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import type { ParentLink } from '@/domain/types';
import { childrenIn, PARENT_LINKS } from '@/edit/relative';
import type { Member } from '../access';
import { AccessError, Forbidden } from '../errors';
import { withAction } from './action';
import { assertCan, loadStored, saveStored } from './tree';

export async function changeParentLink(
  db: Kysely<Database>, member: Member, familyId: string, childId: string, link: ParentLink, version: number,
) {
  assertCan(member, 'edit');
  if (member.revision === undefined) throw new Forbidden();
  if (!PARENT_LINKS.includes(link) || !Number.isSafeInteger(version) || version < 1) {
    throw new AccessError('Choose a parent relationship.');
  }
  await withAction(db, member, { kind: 'edit', summary: 'Corrected a parent relationship' }, async (tx) => {
    const before = await loadStored(tx);
    const next = structuredClone(before);
    const family = next.families.find((item) => item.id === familyId);
    const child = family?.children.find((item) => item.personId === childId);
    const person = next.people.find((item) => item.id === childId);
    if (!child || !person) throw new AccessError('That child link is no longer available.');
    if (child.link === link) return;
    if (link === 'birth' && childrenIn(next, childId).some((other) =>
      other.id !== familyId && other.children.some((entry) => entry.personId === childId && entry.link === 'birth'))) {
      throw new AccessError('This person already has a recorded birth family. Correct that link before adding another.');
    }
    if (child.link === 'adopted' && person.units.some(({ node }) =>
      node.tag === 'ADOP' && node.children.some((entry) => entry.tag === 'FAMC' && entry.ref === familyId))) {
      throw new AccessError('This parent link has a separate adoption event. Review that event before changing the relationship.');
    }
    if (link === 'not-stated' && child.pedi?.children.length) {
      throw new AccessError('This parent link has supporting details. Keep them until they can be reviewed.');
    }
    child.link = link;
    if (link === 'not-stated') delete child.pedi;
    else if (child.pedi) child.pedi.value = child.dialect === '7.0' ? link.toUpperCase() : link;
    await saveStored(tx, before, next);
  }, { basedOn: version });
}

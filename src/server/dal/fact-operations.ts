import { randomUUID } from 'node:crypto';
import type { Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import { allowedFact } from '@/edit/facts';
import { NAME_PARTS, type FactOperation } from '@/edit/fact-operations';
import type { Node } from '@/gedcom/node';
import type { Member } from '../access';
import { AccessError, Forbidden } from '../errors';
import { detailDigest } from './editor';
import { StaleError, withAction } from './action';
import { assertCan, loadStored, saveStored } from './tree';

function text(value: unknown, limit: number) {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > limit || value.includes('\0')) throw new AccessError('Check the length and contents of the text.');
  return value.trim();
}

const node = (tag: string, value: string): Node => ({ tag, value, children: [] });

export async function changeFact(db: Kysely<Database>, member: Member, personId: string, familyId: string | undefined,
  index: number, token: string, operation: FactOperation) {
  assertCan(member, 'edit');
  if (member.revision === undefined) throw new Forbidden();
  if (!operation || !Number.isSafeInteger(index) || index < 0 ||
    !['prefer', 'remove', 'cite', 'name-parts'].includes(operation.kind)) throw new AccessError('Choose a fact operation.');
  const summary = {
    prefer: 'Changed the preferred detail', remove: 'Removed a detail',
    cite: 'Added a source citation', 'name-parts': 'Edited name parts',
  }[operation.kind];
  await withAction(db, member, { kind: 'edit', summary }, async (tx) => {
    const before = await loadStored(tx);
    const next = structuredClone(before);
    const record = familyId ? next.families.find((f) => f.id === familyId &&
      [...f.partners, ...f.children].some((link) => link.personId === personId)) :
      next.people.find((p) => p.id === personId);
    if (!record || detailDigest(record.units) !== token) throw new StaleError();
    const selected = record.units[index];
    if (!selected || (!allowedFact(selected.node.tag, !!familyId) &&
      !(!familyId && ['NAME', 'SEX', 'NOTE'].includes(selected.node.tag)))) throw new AccessError('That detail cannot be edited here.');

    switch (operation.kind) {
      case 'prefer': {
        const earliest = record.units.findIndex((entry) => entry.node.tag === selected.node.tag);
        if (earliest === index) return;
        for (let cursor = index; cursor > earliest;) {
          let previous = cursor - 1;
          while (record.units[previous].node.tag !== selected.node.tag) previous--;
          record.units[cursor] = record.units[previous];
          cursor = previous;
        }
        record.units[earliest] = selected;
        break;
      }
      case 'remove': {
        if (operation.confirmed !== true) throw new AccessError('Confirm that the detail and its attached evidence will be removed.');
        const named = record.units.filter((entry) => entry.node.tag === 'NAME');
        if (selected.node.tag === 'NAME' && named.length === 1) throw new AccessError('Keep at least one name for the person.');
        if (selected.node.tag === 'ADOP' && selected.node.children.some((child) => child.tag === 'FAMC' && child.ref)) {
          throw new AccessError('This adoption event refers to a family link. Review the relationship before removing it.');
        }
        record.units.splice(index, 1);
        break;
      }
      case 'name-parts': {
        if (selected.node.tag !== 'NAME' || !operation.fields || typeof operation.fields !== 'object' || Array.isArray(operation.fields))
          throw new AccessError('Choose a name to edit.');
        for (const [tag, supplied] of Object.entries(operation.fields)) {
          if (!Object.hasOwn(NAME_PARTS, tag)) throw new AccessError('Choose a supported name field.');
          const value = text(supplied, 200);
          if (/[\r\n]/.test(value)) throw new AccessError('Enter each part on one line.');
          const matches = selected.node.children.filter((entry) => entry.tag === tag);
          if (matches.length > 1) throw new AccessError('This part occurs more than once. Review the imported values before editing it.');
          const existing = matches[0];
          if (existing) {
            if (existing.ref || existing.dangling) throw new AccessError('This name part has a recorded reference.');
            if (value || existing.children.length) existing.value = value;
            else selected.node.children.splice(selected.node.children.indexOf(existing), 1);
          } else if (value) selected.node.children.push(node(tag, value));
        }
        break;
      }
      case 'cite': {
        if (selected.node.tag !== 'NAME' && !allowedFact(selected.node.tag, !!familyId)) {
          throw new AccessError('Choose a name or fact to cite.');
        }
        const page = text(operation.page, 300);
        const quote = text(operation.quote, 4000);
        let id: string;
        if (operation.sourceId !== undefined) {
          const source = next.records.find((entry) => entry.id === operation.sourceId && entry.tag === 'SOUR');
          if (!source) throw new AccessError('That source is no longer available.');
          id = source.id;
        } else {
          const title = text(operation.title, 400);
          if (!title) throw new AccessError('Enter a title for the source.');
          id = 'S' + randomUUID().replaceAll('-', '').slice(0, 19);
          const entries = [node('TITL', title)];
          const author = text(operation.author, 300);
          const publication = text(operation.publication, 500);
          if (author) entries.push(node('AUTH', author));
          if (publication) entries.push(node('PUBL', publication));
          next.records.push({ id, tag: 'SOUR', dialect: selected.dialect,
            units: entries.map((entry) => ({ node: entry, dialect: selected.dialect })) });
        }
        const citation: Node = { tag: 'SOUR', ref: id, children: [] };
        if (page) citation.children.push(node('PAGE', page));
        if (quote) citation.children.push({ tag: 'DATA', children: [node('TEXT', quote)] });
        selected.node.children.push(citation);
        break;
      }
    }
    await saveStored(tx, before, next);
  });
}

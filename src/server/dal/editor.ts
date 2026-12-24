import { createHash, randomUUID } from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import type { ParentLink } from '@/domain/types';
import { reverseFields, type UndoConflict } from '@/edit/reverse-fields';
import { allowedFact, factPayload, isSexCode, type SexCode } from '@/edit/facts';
import { dateInput, displayDate } from '@/edit/dates';
import { childLink, childrenIn, introducesCycle, PARENT_LINKS, type Relationship } from '@/edit/relative';
import { coupleStatusOf, personOf, storedToTree } from '@/gedcom/derive';
import { FACT_LABELS } from '@/gedcom/labels';
import type { Node, Unit } from '@/gedcom/node';
import { accessFor, type Member } from '../access';
import { AccessError, Forbidden } from '../errors';
import { storedFor } from '../redact';
import { proposalsForRecord } from './approvals';
import { informationSource, latestActionId, readSnapshot, StaleError, withAction, type Tx } from './action';
import { assertCan, loadStored, saveStored } from './tree';

const unit = (tag: string, value: string): Unit => ({ dialect: '7.0', node: { tag, value, children: [] } });
const idFor = (prefix: string) => prefix + randomUUID().replaceAll('-', '').slice(0, 19);
type TextField = { tag: 'NAME' | 'SEX' | 'NOTE'; index: number; value: string };
type Add = { anchor?: string; relation?: Relationship; name?: string; sex?: SexCode; existing?: string; family?: string; separatePerson?: boolean; parentLink?: ParentLink; otherParentUnknown?: boolean; childrenToInclude?: string[]; requestId?: string; informationSource?: string; proposalNote?: string; marriage?: 'married' | 'not-married' | 'not-stated' };

export function detailDigest(units: Unit[]) {
  return createHash('sha256').update(JSON.stringify(units)).digest('hex');
}

function validText(text: unknown, limit: number): text is string {
  return typeof text === 'string' && text.length <= limit && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text) && !!text.trim();
}

function requireEdit(member: Member) {
  assertCan(member, 'edit');
  if (member.revision === undefined) throw new Forbidden();
}

export async function detailsFor(db: Kysely<Database>, member: Member, id: string, familyId?: string) {
  assertCan(member, 'read');
  const stored = await readSnapshot(db, loadStored);
  const access = accessFor(member, storedToTree(stored));
  const safe = storedFor(access, stored, 'include');
  const person = safe.people.find((p) => p.id === id);
  if (!person) return null;
  const editable = access.can('edit', id) && access.see(id) === 'full';
  const family = safe.families.find((f) => f.id === familyId &&
    (f.partners.some((p) => p.personId === id) || f.children.some((p) => p.personId === id)));
  const record = familyId ? family : person;
  if (!record) return null;
  return {
    name: personOf(person).name,
    submissions: member.role === 'editor' ? await proposalsForRecord(db, member, id, familyId) : [],
    personStatus: editable ? personOf(person).living : null,
    token: editable ? detailDigest(record.units) : null,
    sources: editable ? stored.records.filter((entry) => entry.tag === 'SOUR').map((entry) => ({
      id: entry.id,
      title: entry.units.find(({ node }) => node.tag === 'TITL')?.node.value || 'Untitled source',
    })) : [],
    rows: record.units.flatMap(({ node }, index) => {
      const label = FACT_LABELS[node.tag] ?? ({ NAME: 'Name', SEX: 'Sex', NOTE: 'Note' } as Record<string, string>)[node.tag];
      if (!label || (node.tag === 'NOTE' && !editable)) return [];
      return [{
        index, tag: node.tag, label, value: node.value ?? '',
        date: displayDate(node.children.find((n) => n.tag === 'DATE')),
        place: node.children.find((n) => n.tag === 'PLAC')?.value ?? '',
        editable: editable && !node.ref && !node.dangling,
        classification: node.children.find((n) => n.tag === 'TYPE')?.value,
        nameParts: editable && node.tag === 'NAME' ? Object.fromEntries(node.children
          .filter((entry) => ['GIVN', 'SURN', 'NPFX', 'NSFX', 'SPFX', 'NICK'].includes(entry.tag))
          .map((entry) => [entry.tag, entry.value ?? ''])) : {},
        citations: editable ? node.children.filter((child) => child.tag === 'SOUR').map((child) => ({
          title: safe.records.find((entry) => entry.id === child.ref)?.units.find(({ node }) => node.tag === 'TITL')?.node.value ||
            child.value || 'Untitled source',
          page: child.children.find((entry) => entry.tag === 'PAGE')?.value,
          quote: child.children.find((entry) => entry.tag === 'DATA')?.children.find((entry) => entry.tag === 'TEXT')?.value,
        })) : [],
        subordinateCount: editable ? node.children.length : 0,
      }];
    }),
  };
}

type FactPatch = { tag: string; index: number; date: string; place: string; description?: string; classification?: string; reveal?: boolean };
type DetailPatch = TextField | FactPatch;

export class DetailConflict extends StaleError {
  constructor(readonly fields: UndoConflict[], readonly currentToken: string) { super(); }
}

async function historicalUnits(tx: Tx, table: 'people' | 'families', id: string, token: string): Promise<Unit[]> {
  const history = await tx.selectFrom('changes').select(['before', 'after'])
    .where('table_name', '=', table).where(sql<boolean>`row_key->>'id' = ${id}`)
    .orderBy('id', 'desc').limit(100).execute();
  for (const row of history) for (const snapshot of [row.after, row.before]) {
    const units = snapshot?.units;
    if (Array.isArray(units) && detailDigest(units) === token) return units as Unit[];
  }
  throw new StaleError();
}

function editUnits(baseline: Unit[], patch: DetailPatch, familyId?: string): Unit[] {
  const units = structuredClone(baseline);
  const existing = units[patch.index];
  if (patch.index >= 0 && (existing?.node.tag !== patch.tag || existing.node.ref || existing.node.dangling)) {
    throw new AccessError('That detail is no longer available.');
  }
  if ('value' in patch) {
    if (familyId || !['NAME', 'SEX', 'NOTE'].includes(patch.tag) || !validText(patch.value, 4000) ||
        (patch.tag === 'SEX' && !isSexCode(patch.value))) throw new AccessError('Invalid detail.');
    const field = existing ?? unit(patch.tag, '');
    if (patch.tag === 'SEX' && !existing && units.some((u) => u.node.tag === 'SEX')) throw new AccessError('Edit the existing sex field.');
    const text = patch.value.trim();
    if (patch.tag === 'NAME' && (text.length > 200 || /[\r\n]/.test(text))) throw new AccessError('Enter a name on one line.');
    field.node.value = text;
    if (!existing) units.push(field);
  } else {
    if (!allowedFact(patch.tag, !!familyId) ||
        typeof patch.date !== 'string' || typeof patch.place !== 'string' ||
        patch.date.length > 200 || patch.place.length > 300 || /[\r\n\0]/.test(patch.date + patch.place)) {
      throw new AccessError('Invalid fact.');
    }
    const field = existing ?? unit(patch.tag, '');
    const payload = factPayload(patch.tag);
    if (patch.description !== undefined || (!existing && payload !== 'event')) {
      if (!validText(patch.description, 2000)) throw new AccessError('Enter the fact value.');
      if (payload === 'number' && !/^\d+$/.test(patch.description.trim())) throw new AccessError('Enter a whole number.');
      if (payload === 'event') throw new AccessError('Use the date or place to describe this event.');
      field.node.value = patch.description.trim();
    }
    if (!existing && payload === 'event' && !patch.date.trim() && !patch.place.trim()) {
      throw new AccessError('Enter a date or place.');
    }
    if (patch.classification !== undefined || (!existing && ['EVEN', 'FACT'].includes(patch.tag))) {
      if (!validText(patch.classification, 160)) throw new AccessError('Enter a classification.');
      const type = field.node.children.find((child) => child.tag === 'TYPE');
      if (type) type.value = patch.classification.trim();
      else field.node.children.push({ tag: 'TYPE', value: patch.classification.trim(), children: [] });
    }
    for (const [tag, value] of [['DATE', patch.date.trim()], ['PLAC', patch.place.trim()]]) {
      const old = field.node.children.find((n) => n.tag === tag);
      if ((tag === 'DATE' ? displayDate(old) : old?.value ?? '') === value) continue;
      const next = value && tag === 'DATE' ? dateInput(value, field.dialect) : { value, children: [] };
      if (old) {
        const preserved = tag === 'DATE' ? old.children.filter((child) => child.tag !== 'PHRASE') : old.children;
        if (!value && !preserved.length) field.node.children.splice(field.node.children.indexOf(old), 1);
        else {
          if (next.value === undefined) delete old.value;
          else old.value = next.value;
          old.children = [...preserved, ...next.children];
        }
      } else if (value) field.node.children.push({ tag, ...next } satisfies Node);
    }
    if (!existing) units.push(field);
  }
  return units;
}

export async function patchDetail(db: Kysely<Database>, member: Member, id: string, familyId: string | undefined,
  token: string, patch: DetailPatch, resolveToken?: string, source?: string, proposalNote?: string) {
  requireEdit(member);
  if (!patch || !Number.isSafeInteger(patch.index) || patch.index < -1 || typeof token !== 'string') throw new AccessError('Invalid edit.');
  await withAction(db, member, { kind: 'edit', summary: 'Edited family tree details', informationSource: source, proposalNote }, async (tx) => {
    const before = await loadStored(tx);
    const next = structuredClone(before);
    const person = next.people.find((p) => p.id === id);
    const family = next.families.find((f) => f.id === familyId &&
      (f.partners.some((p) => p.personId === id) || f.children.some((p) => p.personId === id)));
    const record = familyId ? family : person;
    if (!record || !person) throw new AccessError('That entry is no longer available.');
    const currentToken = detailDigest(record.units);
    const baseline = currentToken === token ? record.units :
      await historicalUnits(tx, familyId ? 'families' : 'people', record.id, token);
    const proposed = editUnits(baseline, patch, familyId);
    if (currentToken === token) record.units = proposed;
    else {
      if (patch.index < 0) throw new StaleError();
      const conflicts: UndoConflict[] = [];
      const merged = reverseFields(proposed, baseline, record.units, [], conflicts, new Set());
      if (!conflicts.length) record.units = merged as Unit[];
      else {
        const scalar = (value: unknown) => value === undefined || value === null || typeof value !== 'object';
        if (conflicts.some(({ before, saved, current }) => !scalar(before) || !scalar(saved) || !scalar(current))) {
          throw new StaleError();
        }
        if (resolveToken !== currentToken) throw new DetailConflict(conflicts, currentToken);
        record.units = reverseFields(proposed, baseline, record.units, [], [],
          new Set(conflicts.map(({ path }) => JSON.stringify(path)))) as Unit[];
      }
    }
    const previous = before.people.find((p) => p.id === id)!;
    if (personOf(previous).living !== 'deceased' && personOf(person).living === 'deceased' &&
        (!('reveal' in patch) || patch.reveal !== true)) {
      throw new AccessError('Confirm that marking this person deceased can make their details visible.');
    }
    await saveStored(tx, before, next);
  });
}

class PreviouslySaved extends Error {
  constructor(readonly personId: string) { super(); }
}

export async function addRelative(db: Kysely<Database>, member: Member, input: Add, version: number) {
  requireEdit(member);
  if (!input || !Number.isSafeInteger(version) || version < 0 ||
      (input.childrenToInclude !== undefined && (!Array.isArray(input.childrenToInclude) ||
        input.childrenToInclude.length > 500 || input.childrenToInclude.some((id) => typeof id !== 'string'))) ||
      (input.sex !== undefined && !isSexCode(input.sex)) ||
      (input.parentLink !== undefined && !PARENT_LINKS.includes(input.parentLink)) ||
      (input.marriage !== undefined && !['married', 'not-married', 'not-stated'].includes(input.marriage)) ||
      (input.anchor && !['parent', 'child', 'sibling', 'spouse'].includes(input.relation ?? '')) ||
      (!input.existing && (!validText(input.name, 200) || /[\r\n]/.test(input.name)))) throw new AccessError('Enter a valid name and relationship.');
  const source = informationSource(input.informationSource);
  const proposalNote = informationSource(input.proposalNote);
  const requestId = input.requestId;
  if (requestId !== undefined && (typeof requestId !== 'string' ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(requestId))) throw new AccessError('Start a new relative form.');
  const inputHash = createHash('sha256').update(JSON.stringify([
    input.anchor, input.relation, input.name, input.existing, input.family, input.separatePerson,
    input.parentLink, input.otherParentUnknown, input.childrenToInclude, input.marriage,
    ...(input.sex && input.sex !== 'U' && !input.existing ? [input.sex] : []),
    ...(source ? [{ informationSource: source }] : []),
    ...(proposalNote ? [{ proposalNote }] : []),
  ])).digest('hex');
  try {
    return await withAction(db, member, { kind: 'add', summary: 'Added the first person', informationSource: source, proposalNote }, async (tx, actionId) => {
      const before = await loadStored(tx);
      const next = structuredClone(before);
      const anchor = next.people.find((p) => p.id === input.anchor);
      const existing = next.people.find((p) => p.id === input.existing);
      if ((input.anchor && !anchor) || (input.existing && !existing)) throw new AccessError('That person is no longer available.');
      if (!anchor && next.people.length) throw new AccessError('Choose a person to link.');
      const id = existing?.id ?? idFor('I');
      if (id === anchor?.id) throw new AccessError('Choose a different person.');
      if (!existing && input.separatePerson !== true && next.people.some((entry) => {
        const person = personOf(entry);
        const comparable = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
        return [person.name, ...person.otherNames].some((name) => comparable(name) === comparable(input.name!));
      })) throw new AccessError('A person already uses that name. Find and link them, or confirm this is a different person.');
      if (!existing) {
        const units = [unit('NAME', input.name!.trim())];
        if (input.sex && input.sex !== 'U') units.push(unit('SEX', input.sex));
        next.people.push({ id, placeholder: false, units });
      }
      if (anchor) {
        const parentFamilies = childrenIn(next, anchor.id);
        const partnerFamilies = next.families.filter((f) => f.partners.some((p) => p.personId === anchor.id));
        const choices = input.relation === 'parent' || input.relation === 'sibling' ? parentFamilies : partnerFamilies;
        let family = input.family ? choices.find((f) => f.id === input.family) : undefined;
        if (input.family && !family) throw new AccessError('Choose a family linked to this person.');
        if (input.otherParentUnknown === true && input.relation === 'child') {
          if (input.family) throw new AccessError('Choose either an existing family or an unknown other parent.');
          const single = choices.filter((entry) => entry.partners.length === 1);
          if (single.length > 1) throw new AccessError('Choose which one-parent family to use.');
          family = single[0];
        } else if (!family && input.relation !== 'spouse') {
          if (choices.length > 1) throw new AccessError('Choose which family to use.');
          family = choices[0];
        }
        if (input.relation === 'spouse' && !family) {
          if (partnerFamilies.some((f) => f.partners.some((p) => p.personId === id))) throw new AccessError('These people already share a family.');
        }
        if (input.relation === 'parent' && family && input.childrenToInclude !== undefined) {
          const included = new Set(input.childrenToInclude);
          if (!included.has(anchor.id) || [...included].some((childId) => !family!.children.some((child) => child.personId === childId))) {
            throw new AccessError('Choose the children who should share the new parent.');
          }
          if (included.size < family.children.length) {
            const moved = family.children.filter((child) => included.has(child.personId));
            if (moved.some((child) => child.onFamily.length || child.onPerson.length || child.pedi?.children.length) ||
              next.people.some((person) => included.has(person.id) && person.units.some(({ node }) =>
                node.tag === 'ADOP' && node.children.some((child) => child.tag === 'FAMC' && child.ref === family!.id)))) {
              throw new AccessError('A child link has supporting details. Review the existing records before splitting this family.');
            }
            const retainedParents = family.partners.map((partner) => ({ ...partner, onPerson: [], onFamily: [] }));
            family.children = family.children.filter((child) => !included.has(child.personId));
            family = { id: idFor('F'), partners: retainedParents, children: moved, units: [] };
            next.families.push(family);
          }
        }
        if (!family) {
          family = { id: idFor('F'), partners: [], children: [], units: [] };
          next.families.push(family);
        }
        const addPartner = (personId: string) => {
          if (family.partners.some((p) => p.personId === personId)) return;
          if (family.partners.length >= 2) throw new AccessError('This family already has two parents or partners.');
          if (family.children.some((c) => introducesCycle(next, personId, c.personId))) throw new AccessError('That link would create an ancestry loop.');
          family.partners.push({ personId, tag: family.partners.some((p) => p.tag === 'HUSB') ? 'WIFE' : 'HUSB', dialect: '7.0', onFamily: [], onPerson: [] });
        };
        const addChild = (personId: string, link: ParentLink = 'not-stated') => {
          if (family.children.some((c) => c.personId === personId)) return;
          if (link === 'birth' || link === 'not-stated') {
            const recorded = childrenIn(next, personId).some((f) => f.partners.length && f.children.some((entry) =>
              entry.personId === personId && (entry.link === 'birth' || entry.link === 'not-stated')));
            if (recorded) throw new AccessError('This person already has a possible birth family. Choose adoption or fostering, or correct the existing link.');
          }
          if (family.partners.some((p) => introducesCycle(next, p.personId, personId))) throw new AccessError('That link would create an ancestry loop.');
          family.children.push(childLink(personId, link));
        };
        if (input.relation === 'sibling' || input.relation === 'parent') {
          if (!family.children.some((c) => c.personId === anchor.id)) addChild(anchor.id, input.relation === 'parent' ? input.parentLink : undefined);
          if (input.relation === 'parent') addPartner(id);
          else addChild(id, input.parentLink ?? family.children.find((c) => c.personId === anchor.id)?.link);
        } else {
          addPartner(anchor.id);
          if (input.relation === 'child') addChild(id, input.parentLink);
          if (input.relation === 'spouse') {
            addPartner(id);
            if (!family.units.some((u) => u.node.tag === 'MARR' || (u.node.tag === 'NO' && u.node.value === 'MARR'))) {
              if (input.marriage === 'not-married') family.units.push(unit('NO', 'MARR'));
              else if (input.marriage !== 'not-stated') family.units.push(unit('MARR', 'Y'));
            }
          }
        }
        const relation = input.relation === 'spouse' && coupleStatusOf(family) !== 'married'
          ? 'partner' : input.relation;
        const summary = `${existing ? 'Linked' : 'Added'} ${relation} of ${personOf(anchor).name}`;
        await tx.updateTable('actions').set({ summary }).where('id', '=', actionId).execute();
      }
      await saveStored(tx, before, next);
      if (requestId) await tx.insertInto('editor_requests').values({
        member_id: member.id, request_id: requestId, revision: member.revision!, input_hash: inputHash,
        person_id: id, action_id: actionId,
      }).execute();
      return id;
    }, { proposalRequest: requestId ? { id: requestId, content: inputHash } : undefined, check: async (tx) => {
      if (requestId) {
        const saved = await tx.selectFrom('editor_requests').select(['revision', 'input_hash', 'person_id'])
          .where('member_id', '=', member.id).where('request_id', '=', requestId).executeTakeFirst();
        if (saved) {
          if (saved.revision !== member.revision || saved.input_hash !== inputHash) {
            throw new AccessError('That save request was already used. Start a new relative form.');
          }
          const exists = await tx.selectFrom('people').select('id').where('id', '=', saved.person_id).executeTakeFirst();
          if (!exists) throw new AccessError('This save was already applied and the person is no longer in the tree.');
          throw new PreviouslySaved(saved.person_id);
        }
      }
      if (version !== await latestActionId(tx)) throw new StaleError();
    } });
  } catch (error) {
    if (error instanceof PreviouslySaved) return error.personId;
    throw error;
  }
}

export async function setStartingPerson(db: Kysely<Database>, member: Member, id: string) {
  assertCan(member, 'members');
  if (member.revision === undefined) throw new Forbidden();
  await withAction(db, member, { kind: 'edit', summary: 'Changed the starting person' }, async (tx) => {
    const exists = await tx.selectFrom('people').select('id').where('id', '=', id).executeTakeFirst();
    if (!exists) throw new AccessError('That person is no longer available.');
    await tx.updateTable('tree_info').set({ start_person: id }).where('id', '=', 1).execute();
  });
}

export async function setPersonStatus(db: Kysely<Database>, member: Member, id: string, token: string,
  status: 'living' | 'not-sure' | 'deceased', reveal: boolean, source?: string) {
  requireEdit(member);
  if (!['living', 'not-sure', 'deceased'].includes(status)) throw new AccessError('Choose a living status.');
  await withAction(db, member, { kind: 'edit', summary: 'Changed a person’s living status', informationSource: source }, async (tx) => {
    const before = await loadStored(tx);
    const next = structuredClone(before);
    const person = next.people.find((entry) => entry.id === id);
    if (!person) throw new AccessError('That person is no longer available.');
    if (detailDigest(person.units) !== token) throw new StaleError();
    const current = personOf(person).living;
    if (current === status) return;
    if (current === 'deceased') throw new AccessError('Review the recorded death, burial or cremation before changing this status.');
    const isAssertion = ({ node }: Unit) => node.tag === 'NO' && node.value?.trim().toUpperCase() === 'DEAT';
    if (person.units.some((entry) => isAssertion(entry) && entry.node.children.length)) {
      throw new AccessError('The living status has supporting details. Review them before changing it.');
    }
    person.units = person.units.filter((entry) => !isAssertion(entry));
    if (status === 'living') person.units.push(unit('NO', 'DEAT'));
    if (status === 'deceased') {
      if (reveal !== true) throw new AccessError('Confirm that this can make the person’s details visible.');
      person.units.push(unit('DEAT', 'Y'));
    }
    await saveStored(tx, before, next);
  });
}

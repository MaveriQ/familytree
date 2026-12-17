import { createHash, randomUUID } from 'node:crypto';
import type { Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import { allowedFact, factPayload } from '@/edit/facts';
import { dateInput, displayDate } from '@/edit/dates';
import { childLink, childrenIn, introducesCycle, type Relationship } from '@/edit/relative';
import { personOf, storedToTree } from '@/gedcom/derive';
import { FACT_LABELS } from '@/gedcom/labels';
import type { Node, Unit } from '@/gedcom/node';
import { accessFor, type Member } from '../access';
import { AccessError, Forbidden } from '../errors';
import { storedFor } from '../redact';
import { readSnapshot, StaleError, withAction } from './action';
import { assertCan, loadStored, saveStored } from './tree';

const unit = (tag: string, value: string): Unit => ({ dialect: '7.0', node: { tag, value, children: [] } });
const idFor = (prefix: string) => prefix + randomUUID().replaceAll('-', '');
type TextField = { tag: 'NAME' | 'SEX' | 'NOTE'; index: number; value: string };
type Add = { anchor?: string; relation?: Relationship; name?: string; existing?: string; family?: string; separatePerson?: boolean };

function digest(units: Unit[]) {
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
    personStatus: editable ? personOf(person).living : null,
    token: editable ? digest(record.units) : null,
    rows: record.units.flatMap(({ node }, index) => {
      const label = FACT_LABELS[node.tag] ?? ({ NAME: 'Name', SEX: 'Sex', NOTE: 'Note' } as Record<string, string>)[node.tag];
      if (!label || (node.tag === 'NOTE' && !editable)) return [];
      return [{
        index, tag: node.tag, label, value: node.value ?? '',
        date: displayDate(node.children.find((n) => n.tag === 'DATE')),
        place: node.children.find((n) => n.tag === 'PLAC')?.value ?? '',
        editable: editable && !node.ref && !node.dangling,
        classification: node.children.find((n) => n.tag === 'TYPE')?.value,
      }];
    }),
  };
}

export async function patchDetail(db: Kysely<Database>, member: Member, id: string, familyId: string | undefined,
  token: string, patch: TextField | { tag: string; index: number; date: string; place: string; description?: string; classification?: string; reveal?: boolean }) {
  requireEdit(member);
  if (!patch || !Number.isSafeInteger(patch.index) || patch.index < -1 || typeof token !== 'string') throw new AccessError('Invalid edit.');
  await withAction(db, member, { kind: 'edit', summary: 'Edited family tree details' }, async (tx) => {
    const before = await loadStored(tx);
    const next = structuredClone(before);
    const person = next.people.find((p) => p.id === id);
    const family = next.families.find((f) => f.id === familyId &&
      (f.partners.some((p) => p.personId === id) || f.children.some((p) => p.personId === id)));
    const record = familyId ? family : person;
    if (!record || !person) throw new AccessError('That entry is no longer available.');
    if (digest(record.units) !== token) throw new StaleError();
    const existing = record.units[patch.index];
    if (patch.index >= 0 && (existing?.node.tag !== patch.tag || existing.node.ref || existing.node.dangling)) {
      throw new AccessError('That detail is no longer available.');
    }
    if ('value' in patch) {
      if (familyId || !['NAME', 'SEX', 'NOTE'].includes(patch.tag) || !validText(patch.value, 4000) ||
          (patch.tag === 'SEX' && !['M', 'F', 'X', 'U'].includes(patch.value))) throw new AccessError('Invalid detail.');
      const field = existing ?? unit(patch.tag, '');
      if (patch.tag === 'SEX' && !existing && record.units.some((u) => u.node.tag === 'SEX')) throw new AccessError('Edit the existing sex field.');
      const text = patch.value.trim();
      if (patch.tag === 'NAME' && (text.length > 200 || /[\r\n]/.test(text))) throw new AccessError('Enter a name on one line.');
      field.node.value = text;
      if (!existing) record.units.push(field);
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
      if (!existing) record.units.push(field);
      const previous = before.people.find((p) => p.id === id)!;
      if (personOf(previous).living !== 'deceased' && personOf(person).living === 'deceased' && patch.reveal !== true)
        throw new AccessError('Confirm that marking this person deceased can make their details visible.');
    }
    await saveStored(tx, before, next);
  });
}

export async function addRelative(db: Kysely<Database>, member: Member, input: Add, version: number) {
  requireEdit(member);
  if (!input || !Number.isSafeInteger(version) || version < 0 ||
      (input.anchor && !['parent', 'child', 'sibling', 'spouse'].includes(input.relation ?? '')) ||
      (!input.existing && (!validText(input.name, 200) || /[\r\n]/.test(input.name)))) throw new AccessError('Enter a valid name and relationship.');
  return withAction(db, member, { kind: 'add', summary: 'Added or linked a relative' }, async (tx) => {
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
    if (!existing) next.people.push({ id, placeholder: false, units: [unit('NAME', input.name!.trim())] });
    if (anchor) {
      const parentFamilies = childrenIn(next, anchor.id);
      const partnerFamilies = next.families.filter((f) => f.partners.some((p) => p.personId === anchor.id));
      const choices = input.relation === 'parent' || input.relation === 'sibling' ? parentFamilies : partnerFamilies;
      let family = input.family ? choices.find((f) => f.id === input.family) : undefined;
      if (input.family && !family) throw new AccessError('Choose a family linked to this person.');
      if (!family && input.relation !== 'spouse') {
        if (choices.length > 1) throw new AccessError('Choose which family to use.');
        family = choices[0];
      }
      if (input.relation === 'spouse' && !family) {
        if (partnerFamilies.some((f) => f.partners.some((p) => p.personId === id))) throw new AccessError('These people already share a family.');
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
      const addChild = (personId: string) => {
        if (family.children.some((c) => c.personId === personId)) return;
        if (childrenIn(next, personId).some((f) => f.partners.length)) throw new AccessError('This person already has a parent family. Review their existing links first.');
        if (family.partners.some((p) => introducesCycle(next, p.personId, personId))) throw new AccessError('That link would create an ancestry loop.');
        family.children.push(childLink(personId, 'not-stated'));
      };
      if (input.relation === 'sibling' || input.relation === 'parent') {
        if (!family.children.some((c) => c.personId === anchor.id)) addChild(anchor.id);
        if (input.relation === 'parent') addPartner(id);
        else addChild(id);
      } else {
        addPartner(anchor.id);
        if (input.relation === 'child') addChild(id);
        if (input.relation === 'spouse') {
          addPartner(id);
          if (!family.units.some((u) => u.node.tag === 'MARR')) family.units.push(unit('MARR', 'Y'));
        }
      }
    }
    await saveStored(tx, before, next);
    return id;
  }, { basedOn: version });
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
  status: 'living' | 'not-sure' | 'deceased', reveal: boolean) {
  requireEdit(member);
  if (!['living', 'not-sure', 'deceased'].includes(status)) throw new AccessError('Choose a living status.');
  await withAction(db, member, { kind: 'edit', summary: 'Changed a person’s living status' }, async (tx) => {
    const before = await loadStored(tx);
    const next = structuredClone(before);
    const person = next.people.find((entry) => entry.id === id);
    if (!person) throw new AccessError('That person is no longer available.');
    if (digest(person.units) !== token) throw new StaleError();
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

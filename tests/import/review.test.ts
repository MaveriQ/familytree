import { expect, test } from 'vitest';
import { storedToTree } from '@/gedcom/derive';
import { emptyStored } from '@/gedcom/node';
import { parseGedcom } from '@/gedcom/parse';
import { toStored } from '@/gedcom/store';
import { applyImport, buildReview, idAllocator } from '@/import/review';
import { file551 } from '../fixtures/gedcom-text';
import {
  allSuggested, allSuggestedFor, answersFor, birthDates, familyStatus, idOf, richSecond, sample, second, twoCitations,
  withFamilies, withPhrase, withUnit, withUnitOnFamily,
} from '../fixtures/stored';

const EMPTY = emptyStored();
const noAnswers = { matches: {}, details: {}, markMarried: [] };

test('into an empty tree: everyone new, nothing asked, marriages asked once', () => {
  const r = buildReview(EMPTY, sample, []);
  expect([r.questions.length, r.details.length, r.newPeople.length, r.unmarried.length]).toEqual([0, 0, 17, 1]);
});
test('into an empty tree the file\'s own ids are kept', () => {
  const after = applyImport(EMPTY, sample, allSuggestedFor(EMPTY, sample), idAllocator(EMPTY, sample));
  expect(after.people.map((p) => p.id)).toEqual(sample.people.map((p) => p.id));
  expect(storedToTree(after).families.size).toBe(4);
});
test('the second file: four questions with no default, then new details, then nothing new', () => {
  const r1 = buildReview(sample, second, []);
  expect(r1.questions.map((q) => q.likely).sort()).toEqual(['I3', 'I4', 'I5', 'I9']);
  expect(r1.questions.every((q) => q.answer === null)).toBe(true);
  expect(() => applyImport(sample, second, noAnswers, idAllocator(sample, second))).toThrow(/answer/i);
  const matches = answersFor(sample, second);                  // the test chooses; the app never does
  const r2 = buildReview(sample, second, [], matches);
  expect(r2.details.filter((d) => d.label === 'Birth')).toHaveLength(3);
  expect(r2.details.filter((d) => d.label === 'Name' && d.kind === 'new')).toHaveLength(4);   // the other spellings
  expect(r2.newPeople).toEqual([]);
  const after = applyImport(sample, second, allSuggested(r2, matches), idAllocator(sample, second));
  const t = storedToTree(after);
  expect([t.people.size, t.families.size]).toEqual([17, 4]);
  expect(birthDates(after)).toBe(3);
  const again = buildReview(after, second, []);
  expect(again.nothingNew).toBe(true);
  expect(again.ignoredChangeDates).toBe(12);
});
test('a death record for someone in the tree is a question with no default; for someone new it is not', () => {
  const r = buildReview(sample, withUnit(second, 'Adam', '1 DEAT Y'), [], answersFor(sample, second));
  expect(r.details.find((d) => d.kind === 'death')!.suggested).toBeNull();
  const fresh = buildReview(EMPTY, withUnit(second, 'Adam', '1 DEAT Y'), []);
  expect(fresh.details).toEqual([]);                                             // a new person is simply deceased
});
test('an unanswered death row stops the apply', () => {
  const inc = withUnit(second, 'Adam', '1 DEAT Y'), m = answersFor(sample, inc);
  const r = buildReview(sample, inc, [], m);
  const d = allSuggested(r, m);
  delete d.details[r.details.find((x) => x.kind === 'death')!.key];
  expect(() => applyImport(sample, inc, d, idAllocator(sample, inc))).toThrow(/answer/i);
});
test('an empty death entry is not a disclosure and leaves the person not sure', () => {
  const r = buildReview(sample, withUnit(second, 'Adam', '1 DEAT'), [], answersFor(sample, second));
  expect(r.details.find((d) => d.label === 'Death')).toMatchObject({ kind: 'new' });
  expect(r.details.some((d) => d.kind === 'death')).toBe(false);
});
test('the marriage question covers only this file\'s couples', () => {
  const tree = withFamilies(sample, { f9: ['Ben', 'Amy'] });                     // an unrelated existing couple with no marriage record
  const noMarr = withUnitOnFamily(second, 'F2', '1 NO MARR');
  const r = buildReview(tree, noMarr, [], answersFor(tree, noMarr));
  expect(r.unmarried.map((u) => u.incomingId)).not.toContain('F2');             // explicit NO MARR
  expect(r.unmarried.map((u) => u.incomingId)).toEqual(['F1']);
  const after = applyImport(tree, second, { ...allSuggestedFor(tree, second), markMarried: r.unmarried.filter((u) => u.incomingId === 'F1').map((u) => u.key) }, idAllocator(tree, second));
  expect(familyStatus(after, 'f9')).toBe('not-stated');                          // the unrelated couple is untouched
  expect(familyStatus(after, 'F3')).toBe('married');
  expect(() => applyImport(tree, second, { ...allSuggestedFor(tree, second), markMarried: ['f9'] }, idAllocator(tree, second))).toThrow();
});
test('importing the same file twice never copies a shared source or note', () => {
  const once = applyImport(EMPTY, richSecond, allSuggestedFor(EMPTY, richSecond), idAllocator(EMPTY, richSecond));
  const twice = applyImport(once, richSecond, allSuggestedFor(once, richSecond), idAllocator(once, richSecond));
  expect(twice.records.length).toBe(once.records.length);
  expect(buildReview(once, richSecond, []).nothingNew).toBe(true);
});
test('two facts citing one source share one record; unattached records are kept', () => {
  const s = applyImport(EMPTY, twoCitations, allSuggestedFor(EMPTY, twoCitations), idAllocator(EMPTY, twoCitations));
  expect(s.records.filter((r) => r.tag === 'SOUR')).toHaveLength(1);
  expect(s.records.map((r) => r.tag)).toContain('NOTE');                         // the one nothing points to
});
test('a record that comes in later gets a new id, and what points to it follows', () => {
  const dest = applyImport(EMPTY, richSecond, allSuggestedFor(EMPTY, richSecond), idAllocator(EMPTY, richSecond));
  const incoming = toStored(parseGedcom(file551('0 @I1@ INDI', '1 NAME Dee /Other/', '1 SEX F', '1 SOUR @S1@', '0 @S1@ SOUR', '1 TITL Another register'))).stored;
  const after = applyImport(dest, incoming, allSuggestedFor(dest, incoming), idAllocator(dest, incoming));
  const dee = after.people.find((p) => p.units.some((u) => u.node.value === 'Dee /Other/'))!;
  expect(dee.id).toBe('I3');
  const ref = dee.units.find((u) => u.node.tag === 'SOUR')!.node.ref!;
  expect(ref).toBe('S2');
  expect(after.records.find((r) => r.id === ref)!.units[0].node.value).toBe('Another register');
});
test('a pointer to a missing record never becomes a real one', () => {
  const dest = toStored(parseGedcom(file551('0 @I1@ INDI', '1 BIRT', '2 SOUR @S9@'))).stored;   // S9 dangles here
  const incoming = toStored(parseGedcom(file551('0 @I2@ INDI', '1 NAME B', '1 SOUR @S1@', '0 @S1@ SOUR', '1 TITL t'))).stored;
  const after = applyImport(dest, incoming, allSuggestedFor(dest, incoming), idAllocator(dest, incoming));
  expect(after.records.map((r) => r.id)).not.toContain('S9');
  expect(after.records.map((r) => r.id)).toEqual(['S10']);
});
test('a changed link detail with the same relationship type is shown', () => {
  const tree = withPhrase(sample, 'I7', 'adopted-by-choice');
  const r = buildReview(tree, second, [], answersFor(tree, second));
  expect(r.details.some((d) => d.ownerKind === 'link')).toBe(true);
});
test('two birth dates are shown side by side, and both are kept by default', () => {
  const s = withUnit(sample, 'I7', '1 BIRT\n2 DATE 1990');
  const inc = withUnit(second, 'Adam', '1 BIRT\n2 DATE 1991');
  const r = buildReview(s, inc, [], answersFor(s, inc));
  const c = r.details.find((d) => d.kind === 'conflict')!;
  expect([c.existing, c.incoming, c.suggested]).toEqual(['1990', '1991', 'both']);
});
test('two people matched to one is refused', () => {
  const matches = { ...answersFor(sample, second), [idOf(second, 'Saalma')]: 'I3' };   // Rana is already answered I3
  expect(buildReview(sample, second, [], matches).problems.some((p) => /matched to/.test(p.message))).toBe(true);
  expect(() => applyImport(sample, second, { ...allSuggestedFor(sample, second), matches }, idAllocator(sample, second))).toThrow(/matched to/);
});
test('a person can be changed from the automatic match to a new person', () => {
  const m = { ...answersFor(sample, second), [idOf(second, 'Sara')]: 'new' };
  const r = buildReview(sample, second, [], m);
  expect(r.autoMatches.find((a) => a.name === 'Sara Aziz')).toMatchObject({ choice: 'new' });
  expect(r.newPeople.map((p) => p.name)).toEqual(['Sara Aziz']);
});
test('a detail nobody answered is never applied by default', () => {
  const m = answersFor(sample, second);
  const r = buildReview(sample, second, [], m);
  const d = allSuggested(r, m);
  const dropped = r.details.find((x) => x.kind === 'new')!;
  delete d.details[dropped.key];                                   // a review that was out of date: this row was never shown
  expect(() => applyImport(sample, second, d, idAllocator(sample, second))).toThrow(/answer/i);
});

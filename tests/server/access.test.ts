import { expect, test } from 'vitest';
import { ALL_ACTIONS, accessFor, type Member } from '@/server/access';
import { cousins } from '../fixtures/families';

test.each([
  ['owner', ['read', 'edit', 'import', 'export-without-living', 'export-everything', 'history', 'originals', 'merge', 'members', 'photos']],
  ['editor', ['read', 'edit', 'import', 'export-without-living', 'history', 'photos']],
  ['viewer', ['read', 'export-without-living']],
] as const)('%s may', (role, allowed) => {
  const a = accessFor({ id: 'x', name: 'X', role } as Member, cousins);
  expect(ALL_ACTIONS.filter((x) => a.can(x))).toEqual(allowed);
});
test('who is seen how', () => {
  const t = { ...cousins, people: new Map(cousins.people) };
  t.people.set('Omar', { ...t.people.get('Omar')!, living: 'deceased' });
  const v = accessFor({ id: 'v', name: 'V', role: 'viewer' }, t);
  expect([v.see('Omar'), v.see('Adam')]).toEqual(['public', 'basic']);
  expect(accessFor({ id: 'e', name: 'E', role: 'editor' }, t).see('Adam')).toBe('full');
});

import { describe, expect, test } from 'vitest';
import { sql } from 'kysely';
import { compareClaim, compareSource, compareUpgrade, takeSnapshot, type Snapshot } from '../../scripts/rehearsal-snapshot';
import { claimLocalOwner } from '@/server/dal/members';
import { migrate } from '@/db/migrations';
import { makeDb } from '@/db/client';
import { plan2Db } from './plan2-db';

const clone = (s: Snapshot): Snapshot => JSON.parse(JSON.stringify(s));
/** Three real snapshots: the Plan 2 state, after the upgrade, and after the first owner claim. */
async function states() {
  const p = await plan2Db();
  const base = await takeSnapshot(p.url);
  const d = makeDb(p.url);
  await migrate(d);
  const migrated = await takeSnapshot(p.url);
  await claimLocalOwner(d, { name: 'Test Owner', email: 'owner@example.com' });
  const claimed = await takeSnapshot(p.url);
  await d.destroy();
  return { base, migrated, claimed };
}

describe('the rehearsal comparisons fire, one check at a time', () => {
  test('an honest upgrade, claim and source all pass', async () => {
    const { base, migrated, claimed } = await states();
    expect(base.counts).toMatchObject({ people: 3, families: 1, actions: 2 });
    expect(compareUpgrade(base, migrated)).toEqual([]);
    expect(compareClaim(migrated, claimed)).toEqual([]);
    expect(compareSource(base, clone(base))).toEqual([]);
  });
  test('upgrade: history, tree and imports changes are each named', async () => {
    const { base, migrated } = await states();
    const edit = (f: (s: Snapshot) => void) => { const s = clone(migrated); f(s); return compareUpgrade(base, s); };
    expect(edit((s) => { s.actions[0].summary = 'Changed'; })).toEqual(['actions-identical']);
    expect(edit((s) => { s.actions[0].information_source = 'Invented source'; })).toEqual(['actions-identical']);
    expect(edit((s) => { s.actions[1].member_id = 'local-owner'; })).toEqual(['actions-identical']);
    expect(edit((s) => { (s.changes[0].after as Record<string, unknown>).placeholder = true; })).toEqual(['changes-identical']);
    expect(edit((s) => { s.changes.pop(); })).toEqual(['changes-identical']);
    expect(edit((s) => { s.digests.people = 'edited'; })).toEqual(['tree-digests-identical']);
    expect(edit((s) => { s.digests.family_children = 'edited'; })).toEqual(['tree-digests-identical']);
    expect(edit((s) => { s.actions.push({ id: 99 }); })).toEqual(['actions-identical']);
    expect(edit((s) => { s.imports.push({ id: 1 }); })).toEqual(['imports-identical']);
    expect(edit((s) => { s.members.find((m) => m.id === 'local-editor')!.status = 'active'; })).toEqual(['stand-ins-removed']);
  });
  test('a person edited without changing the count shows in the digest', async () => {
    const p = await plan2Db();
    const before = await takeSnapshot(p.url);
    const d = makeDb(p.url);
    await d.transaction().execute(async (tx) => {
      await sql`select set_config('familytree.action', (select max(id)::text from actions), true)`.execute(tx);
      await sql`update people set units = '[{"tag":"NAME","value":"Someone /Else/"}]' where id = 'I1'`.execute(tx);
    });
    const after = await takeSnapshot(p.url);
    await d.destroy();
    expect(after.counts.people).toBe(before.counts.people);
    expect(compareSource(before, after)).toContain('tree-digests-identical');
  });
  test('claim: each rule is named', async () => {
    const { migrated, claimed } = await states();
    const edit = (f: (s: Snapshot) => void) => { const s = clone(claimed); f(s); return compareClaim(migrated, s); };
    expect(edit((s) => { s.actions.push({ id: 98, kind: 'access', member_id: 'local-owner', summary: 'x' }); })).toContain('one-new-action');
    expect(edit((s) => { s.actions[s.actions.length - 1].member_id = 'local-editor'; })).toContain('one-new-action');
    expect(edit((s) => { (s.changes[s.changes.length - 1].before as Record<string, unknown>).status = 'invited'; })).toEqual(['one-new-change']);
    expect(edit((s) => { s.actions.shift(); })).toContain('history-preserved');
    expect(edit((s) => { s.changes.shift(); })).toContain('history-preserved');
    expect(edit((s) => { s.digests.people = 'edited'; })).toEqual(['tree-digests-identical']);
    expect(edit((s) => { s.members = s.members.filter((m) => m.id !== 'local-viewer'); })).toEqual(['members-three']);
  });
  test('source: a changed member row is named', async () => {
    const { base } = await states();
    const s = clone(base); s.members[0].name = 'Changed';
    expect(compareSource(base, s)).toEqual(['members-identical']);
  });
});

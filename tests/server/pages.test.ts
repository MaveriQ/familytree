import { expect, test, vi } from 'vitest';
vi.mock('@/server/auth/identity');
import { closeDb } from '@/db/client';
import { treePage } from '@/server/dal/page-data';
import { inviteMember } from '@/server/dal/members';
import { testInviteSender } from '@/server/auth/invite-sender';
import { db } from '@/db/client';
import { signInAs } from './sign-in';
import { readTreeFor } from '@/server/dal/tree';
import { editor, freshDb, owner, seeded, urlOf, viewer } from '../db/helpers';

test('an empty tree reads as nothing, for anyone who may read', async () => {
  const d = await freshDb();
  expect(await readTreeFor(d, owner)).toBeNull();
  expect(await readTreeFor(d, viewer)).toBeNull();
});
test("the viewer-role page data has no living person's details", async () => {
  const d = await seeded('rich-70.ged');
  const v = (await readTreeFor(d, viewer))!;
  expect(JSON.stringify(v)).not.toMatch(/Lenny|1960|private note text|chess/);
  expect(v.can).toEqual(['read', 'export-without-living']);
});
test('the editor sees everything but cannot export everything', async () => {
  const d = await seeded('rich-70.ged');
  const v = (await readTreeFor(d, editor))!;
  expect(v.can).not.toContain('export-everything');
  expect(v.can).toContain('import');
});
test('start is the configured person when they are visible, and the first person otherwise', async () => {
  const d = await seeded('sample.ged');
  process.env.FAMILY_START = 'I7';
  try { expect((await readTreeFor(d, owner))!.start).toBe('I7'); } finally { delete process.env.FAMILY_START; }
  expect((await readTreeFor(d, owner))!.start).toBe('I1');
});

test('the front page reads nothing for a visitor who is signed out or a stranger', async () => {
  await closeDb();
  process.env.DATABASE_URL = urlOf(await seeded('sample.ged'));
  try {
    signInAs(null);
    expect(await treePage()).toEqual({ kind: 'signed-out', setUp: false });
    signInAs('test-stranger');
    const p = await treePage();
    expect(p).toEqual({ kind: 'no-access', invitation: null });
    expect(JSON.stringify(p)).not.toMatch(/Aziz/);
    signInAs('test-viewer');
    expect((await treePage()).kind).toBe('ok');
  } finally { await closeDb(); }
});

test('a stranger with a waiting invitation is shown it, and nothing of the tree', async () => {
  await closeDb();
  process.env.DATABASE_URL = urlOf(await seeded('sample.ged'));
  try {
    await inviteMember(db(), owner, { name: 'Sam Example', email: 'sam@example.com', role: 'viewer' }, testInviteSender);
    signInAs('test-sam', ['sam@example.com']);
    const p = await treePage();
    expect(p).toMatchObject({ kind: 'no-access', invitation: { name: 'Sam Example', role: 'viewer', revision: 0, invitedBy: 'Local owner', expired: false } });
    expect(JSON.stringify(p)).not.toMatch(/Aziz/);
  } finally { await closeDb(); }
});

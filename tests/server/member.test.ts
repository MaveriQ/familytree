import { beforeEach, expect, test, vi } from 'vitest';
vi.mock('@/server/auth/identity');
import { currentMember, databaseName, whoIsVisiting } from '@/server/dal/member';
import { withAction } from '@/server/dal/action';
import { NotAMember, NotSignedIn } from '@/server/errors';
import { addMember, freshDb, owner } from '../db/helpers';
import { signInAs } from './sign-in';

let d: Awaited<ReturnType<typeof freshDb>>;
beforeEach(async () => { d = await freshDb(); });

test('nobody signed in: NotSignedIn', async () => {
  signInAs(null);
  expect(await whoIsVisiting(d)).toEqual({ kind: 'signed-out' });
  await expect(currentMember(d)).rejects.toBeInstanceOf(NotSignedIn);
});
test('signed in with no membership: a stranger, refused', async () => {
  signInAs('test-nobody');
  expect(await whoIsVisiting(d)).toEqual({ kind: 'stranger', userId: 'test-nobody' });
  await expect(currentMember(d)).rejects.toBeInstanceOf(NotAMember);
});
test('a member gets the role held in the database', async () => {
  signInAs('test-viewer');
  expect(await currentMember(d)).toEqual({ id: 'local-viewer', name: 'Local viewer', role: 'viewer', revision: 0 });
});
test('a role change shows on the very next call', async () => {
  const sam = await addMember(d, { role: 'editor', userId: 'test-sam' });
  signInAs('test-sam');
  expect((await currentMember(d)).role).toBe('editor');
  await withAction(d, owner, { kind: 'access', summary: 't' }, (tx) => tx.updateTable('members').set({ role: 'viewer' }).where('id', '=', sam.id).execute());
  expect((await currentMember(d)).role).toBe('viewer');
});
test('a removed member with a valid session is a stranger', async () => {
  await addMember(d, { role: 'editor', userId: 'test-gone', status: 'removed' });
  signInAs('test-gone');
  await expect(currentMember(d)).rejects.toBeInstanceOf(NotAMember);
});
test('someone invited but not yet joined has no access', async () => {
  await addMember(d, { role: 'editor', status: 'invited', email: 'new@example.com' });
  signInAs('test-new', ['new@example.com']);
  await expect(currentMember(d)).rejects.toBeInstanceOf(NotAMember);
});
test('the database name is the one connected to', async () => {
  expect(await databaseName(d)).toMatch(/^t_[0-9a-f]{12}$/);
});

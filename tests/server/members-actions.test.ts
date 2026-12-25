import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { testInviteSender } from '@/server/auth/invite-sender';
vi.mock('@/server/auth/identity');
import { closeDb, db } from '@/db/client';
import { cancelInvite, invite, remove, sendAgain, setRole } from '@/app/members/actions';
import { addMember, freshDb, memberRow, urlOf } from '../db/helpers';
import { signInAs } from './sign-in';

beforeEach(async () => { await closeDb(); process.env.DATABASE_URL = urlOf(await freshDb()); process.env.FAMILY_TEST_SIGN_IN = '1'; });
afterEach(async () => { process.env.FAMILY_TEST_SIGN_IN = ''; await closeDb(); });

test('the owner invites, and the row is saved as waiting', async () => {
  signInAs('test-owner');
  expect(await invite('Sam Example', ' Sam@example.com ', 'viewer')).toEqual({ message: 'Invitation sent to sam@example.com.' });
  expect(await db().selectFrom('members').select(['role', 'status']).where('email', '=', 'sam@example.com').executeTakeFirst()).toEqual({ role: 'viewer', status: 'invited' });
});
test('the owner sends again, changes a role, cancels and removes, each with its message', async () => {
  signInAs('test-owner');
  await invite('Sam Example', 'sam@example.com', 'viewer');
  const id = (await db().selectFrom('members').select('id').where('email', '=', 'sam@example.com').executeTakeFirstOrThrow()).id;
  expect(await sendAgain(id)).toEqual({ message: 'Invitation sent to sam@example.com again.' });
  expect(await setRole(id, 'editor')).toEqual({ message: 'Sam Example is now an editor.' });
  expect(await setRole(id, 'viewer')).toEqual({ message: 'Sam Example is now view-only.' });
  expect(await cancelInvite(id)).toEqual({ message: 'Invitation cancelled.' });
  const pat = await addMember(db(), { role: 'editor', name: 'Pat Example' });
  expect(await setRole(pat.id, 'owner')).toEqual({ message: 'Pat Example is now an owner.' });
  expect(await remove(pat.id)).toEqual({ message: 'Pat Example has been removed.' });
  expect(await memberRow(db(), pat.id)).toMatchObject({ status: 'removed' });
});
test('an unknown role is refused before anything happens', async () => {
  signInAs('test-owner');
  expect(await invite('Sam', 'sam@example.com', 'admin')).toEqual({ error: 'Choose a role.' });
  expect(await setRole('local-editor', 'admin')).toEqual({ error: 'Choose a role.' });
});
test.each(['test-editor', 'test-viewer'])('%s calling the actions by address is refused and changes nothing', async (who) => {
  const sam = await addMember(db(), { role: 'viewer', name: 'Sam Example' });
  signInAs(who);
  expect(await setRole(sam.id, 'owner')).toEqual({ error: "You don't have permission to do that." });
  expect(await remove(sam.id)).toEqual({ error: "You don't have permission to do that." });
  expect(await sendAgain(sam.id)).toEqual({ error: "You don't have permission to do that." });
  expect(await cancelInvite(sam.id)).toEqual({ error: "You don't have permission to do that." });
  expect(await invite('Pat', 'pat@example.com', 'owner')).toEqual({ error: "You don't have permission to do that." });
  expect(await memberRow(db(), sam.id)).toMatchObject({ role: 'viewer', status: 'active' });
});
test('the last owner is told why they cannot remove themselves', async () => {
  signInAs('test-owner');
  expect(await remove('local-owner')).toEqual({ error: 'There must always be at least one owner. Make someone else an owner first.' });
});

test('when the email service fails, the owner gets a plain message and nothing is saved', async () => {
  signInAs('test-owner');
  const spy = vi.spyOn(testInviteSender, 'send').mockRejectedValue(new Error('upstream 429'));
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    expect(await invite('Sam Example', 'sam@example.com', 'viewer')).toEqual({ error: "The invitation couldn't be sent just now. Try again in a minute." });
  } finally { spy.mockRestore(); quiet.mockRestore(); }
  expect(await db().selectFrom('members').select('id').where('email', '=', 'sam@example.com').execute()).toEqual([]);
});

test('when the email service rejects the invitation, the owner is told to check the address and the reason is logged without it', async () => {
  signInAs('test-owner');
  const rejected = Object.assign(new Error('Unprocessable Entity'), {
    status: 422, clerkTraceId: 'trace_1',
    errors: [{ code: 'form_param_format_invalid', message: 'is invalid', longMessage: 'Sam@Example.com is not a valid email address.', meta: { paramName: 'email_address' } }],
  });
  const spy = vi.spyOn(testInviteSender, 'send').mockRejectedValue(rejected);
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    expect(await invite('Sam Example', 'sam@example.com', 'viewer')).toEqual({ error: "The sign-in service didn't accept the invitation. Check the email address and try again." });
    const logged = log.mock.calls.flat().join(' ');
    for (const part of ['Unprocessable Entity', '422', 'form_param_format_invalid', 'email_address', 'is not a valid email address', 'trace_1']) expect(logged).toContain(part);
    expect(logged.toLowerCase()).not.toContain('sam@example.com');
  } finally { spy.mockRestore(); log.mockRestore(); }
});

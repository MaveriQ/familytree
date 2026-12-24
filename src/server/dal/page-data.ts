import { pendingCount } from './approvals';
import { latestActionId } from './action';
import { db } from '@/db/client';
import { accessFor } from '../access';
import { authMode } from '../auth/mode';
import { verifiedEmails } from '../auth/identity';
import { whoIsVisiting } from './member';
import { pendingInvitationFor, type Waiting } from './members';
import { Forbidden, readTreeFor, type TreeView } from './tree';

export type TreePage =
  | { kind: 'ok'; view: TreeView; approvals: number }
  | { kind: 'empty'; canImport: boolean; canEdit: boolean; version: number }
  | { kind: 'forbidden' }
  | { kind: 'signed-out'; setUp: boolean }
  | { kind: 'no-access'; invitation: Waiting | null };

/** What the front page shows for whoever is acting: the tree they may see, an invitation to import, or a refusal. */
export async function treePage(): Promise<TreePage> {
  const d = db();
  const visitor = await whoIsVisiting(d);
  if (visitor.kind === 'signed-out') return { kind: 'signed-out', setUp: authMode() !== 'off' };   // nothing is read for anyone not signed in
  if (visitor.kind === 'stranger') return { kind: 'no-access', invitation: await pendingInvitationFor(d, await verifiedEmails()) };
  const member = visitor.member;
  try {
    const view = await readTreeFor(d, member);
    if (view) return { kind: 'ok', view, approvals: await pendingCount(d, member) };
    const access = accessFor(member, { people: new Map(), families: new Map() });
    return { kind: 'empty', canImport: access.can('import'), canEdit: access.can('edit'), version: await latestActionId(d) };
  } catch (e) {
    if (e instanceof Forbidden) return { kind: 'forbidden' };
    throw e;
  }
}

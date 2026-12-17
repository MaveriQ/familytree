import { db } from '@/db/client';
import { accessFor } from '../access';
import { authMode } from '../auth/mode';
import { whoIsVisiting } from './member';
import { Forbidden, readTreeFor, type TreeView } from './tree';

export type TreePage =
  | { kind: 'ok'; view: TreeView }
  | { kind: 'empty'; canImport: boolean }
  | { kind: 'forbidden' }
  | { kind: 'signed-out'; setUp: boolean }
  | { kind: 'no-access' };

/** What the front page shows for whoever is acting: the tree they may see, an invitation to import, or a refusal. */
export async function treePage(): Promise<TreePage> {
  const d = db();
  const visitor = await whoIsVisiting(d);
  if (visitor.kind === 'signed-out') return { kind: 'signed-out', setUp: authMode() !== 'off' };   // nothing is read for anyone not signed in
  if (visitor.kind === 'stranger') return { kind: 'no-access' };
  const member = visitor.member;
  try {
    const view = await readTreeFor(d, member);
    if (view) return { kind: 'ok', view };
    return { kind: 'empty', canImport: accessFor(member, { people: new Map(), families: new Map() }).can('import') };
  } catch (e) {
    if (e instanceof Forbidden) return { kind: 'forbidden' };
    throw e;
  }
}

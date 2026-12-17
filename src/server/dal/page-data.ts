import { db } from '@/db/client';
import { accessFor } from '../access';
import { currentMember } from './member';
import { Forbidden, readTreeFor, type TreeView } from './tree';

export type TreePage =
  | { kind: 'ok'; view: TreeView }
  | { kind: 'empty'; canImport: boolean }
  | { kind: 'forbidden' };

/** What the front page shows for whoever is acting: the tree they may see, an invitation to import, or a refusal. */
export async function treePage(): Promise<TreePage> {
  const d = db();
  const member = await currentMember(d);
  try {
    const view = await readTreeFor(d, member);
    if (view) return { kind: 'ok', view };
    return { kind: 'empty', canImport: accessFor(member, { people: new Map(), families: new Map() }).can('import') };
  } catch (e) {
    if (e instanceof Forbidden) return { kind: 'forbidden' };
    throw e;
  }
}

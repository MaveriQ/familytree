import type { Dialect, Node, Unit } from './node';

/** Something that was represented differently in the other version, in plain English. */
export interface ConversionNote { recordId: string; what: string }
export interface Converted { nodes: Node[]; notes: ConversionNote[] }

/** Task 6 fills this in. Until then only parts already in the target version can be written. */
export function convertUnit(u: Unit, to: Dialect, _recordId: string): Converted {
  void _recordId;
  if (u.dialect === to) return { nodes: [u.node], notes: [] };
  throw new Error(`Converting ${u.node.tag} from ${u.dialect} to ${to} isn't supported yet.`);
}

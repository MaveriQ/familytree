import type { ParentLink } from '@/domain/types';

export type Dialect = '5.5.1' | '7.0';
/** One line of a GEDCOM file with everything under it. `ref` is an internal id, in place of a pointer value. */
export interface Node { tag: string; value?: string; ref?: string; dangling?: true; children: Node[] }
/** One level-1 structure, with everything under it, and the version it was written in. */
export interface Unit { node: Node; dialect: Dialect }
export interface PartnerLink { personId: string; tag: 'HUSB' | 'WIFE'; onFamily: Node[]; onPerson: Node[]; dialect: Dialect }
export interface ChildLink {
  personId: string; link: ParentLink;
  pedi?: Node;                        // the whole PEDI node when there is one, with its PHRASE and any other children
  onFamily: Node[]; onPerson: Node[]; dialect: Dialect;
}
export interface StoredPerson { id: string; placeholder: boolean; units: Unit[] }
export interface StoredFamily { id: string; units: Unit[]; partners: PartnerLink[]; children: ChildLink[] }
export interface StoredRecord { id: string; tag: string; value?: string; units: Unit[]; dialect: Dialect }
export interface StoredTree {
  header: Unit[]; schema: { tag: string; uri: string }[];
  people: StoredPerson[]; families: StoredFamily[]; records: StoredRecord[];   // in file order
}
export interface Problem { line: number; personId?: string; message: string }
export const emptyStored = (): StoredTree => ({ header: [], schema: [], people: [], families: [], records: [] });

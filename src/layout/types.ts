import type { Pill } from './focus-members';

// x and y are always the centre.
export const BOX = { w: 150, h: 48, gap: 24, minRowGap: 102 };
export interface Box { personId: string; x: number; y: number }
export interface FoldBox { key: string; label: string; x: number; y: number }
export interface Label { text: string; lines: string[]; x: number; y: number; w: number; h: number }
export interface PlacedPill extends Pill { x: number; y: number; w: number; h: number }
export interface TreeLine {
  id: string; familyId: string; kind: 'couple' | 'child';
  people: string[];              // both partners, or the one child (a fold's key for a fold)
  points: [number, number][];    // horizontal and vertical segments only
  dashed: boolean;               // adopted or foster
  related: boolean;              // couple related by blood
  label?: Label;                 // "married · first cousins", or "first cousins"
}
export interface Layout {
  boxes: Box[]; folds: FoldBox[]; pills: PlacedPill[];
  junctions: { familyId: string; x: number; y: number }[]; lines: TreeLine[];
  bounds: { x: number; y: number; w: number; h: number };
}

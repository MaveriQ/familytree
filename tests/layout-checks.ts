import type { Fold } from '@/layout/focus-members';
import { BOX, type Layout } from '@/layout/types';
import type { Tree } from '@/domain/types';

export interface Expected {
  people: string[]; folds: string[];
  couples: string[];   // family ids
  children: string[];  // "f2>Adam", or "f2>siblings:Adam:f2:birth"
}

/** Works out, from the tree alone, which couples and children a person would expect to see drawn. */
export function expectedFrom(tree: Tree, people: string[], folds: Fold[]): Expected {
  const shown = new Set(people);
  const couples: string[] = [];
  const children: string[] = [];
  for (const f of tree.families.values()) {
    const partners = f.partners.filter((p) => shown.has(p));
    const entries = [
      ...f.children.filter((c) => shown.has(c.personId)).map((c) => c.personId),
      ...folds.filter((x) => x.familyId === f.id).map((x) => x.key),
    ];
    if (partners.length === 2) couples.push(f.id);
    const hasJunction = partners.length === 2 || (partners.length === 1 ? entries.length >= 1 : entries.length >= 2);
    if (hasJunction) for (const e of entries) children.push(`${f.id}>${e}`);
  }
  return { people: [...people], folds: folds.map((f) => f.key), couples, children };
}

interface Rect { x0: number; x1: number; y0: number; y1: number; name: string; owner: string; kind: 'box' | 'fold' | 'label' | 'pill'; family?: string }
const TOL = 0.75;
const centred = (x: number, y: number, w: number, h: number) => ({ x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 });

function tally(list: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of list) m.set(s, (m.get(s) ?? 0) + 1);
  return m;
}
function compare(what: string, want: string[], got: string[]): string[] {
  const out: string[] = [];
  const w = tally(want), g = tally(got);
  for (const [k, n] of w) {
    const have = g.get(k) ?? 0;
    if (have === 0) out.push(`${what} ${k} is missing`);
    else if (have > n) out.push(`${what} ${k} appears ${have} times`);
  }
  for (const [k] of g) if (!w.has(k)) out.push(`${what} ${k} should not be there`);
  return out;
}
const onBoundary = (r: { x0: number; x1: number; y0: number; y1: number }, [px, py]: [number, number]) => {
  const inX = px >= r.x0 - TOL && px <= r.x1 + TOL, inY = py >= r.y0 - TOL && py <= r.y1 + TOL;
  if (!inX || !inY) return false;
  return Math.abs(px - r.x0) <= TOL || Math.abs(px - r.x1) <= TOL || Math.abs(py - r.y0) <= TOL || Math.abs(py - r.y1) <= TOL;
};
const near = (a: [number, number], b: [number, number]) => Math.abs(a[0] - b[0]) <= TOL && Math.abs(a[1] - b[1]) <= TOL;
const overlaps = (a: Rect, b: Rect) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.5 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.5;

function segmentHits(p: [number, number], q: [number, number], r: Rect): boolean {
  const x0 = r.x0 + 1, x1 = r.x1 - 1, y0 = r.y0 + 1, y1 = r.y1 - 1;
  if (x0 > x1 || y0 > y1) return false;
  const sx0 = Math.min(p[0], q[0]), sx1 = Math.max(p[0], q[0]), sy0 = Math.min(p[1], q[1]), sy1 = Math.max(p[1], q[1]);
  return sx1 >= x0 && sx0 <= x1 && sy1 >= y0 && sy0 <= y1;
}
function onPolyline(points: [number, number][], pt: [number, number]): boolean {
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i], points[i + 1]];
    if (pt[0] >= Math.min(a[0], b[0]) - TOL && pt[0] <= Math.max(a[0], b[0]) + TOL &&
        pt[1] >= Math.min(a[1], b[1]) - TOL && pt[1] <= Math.max(a[1], b[1]) + TOL) return true;
  }
  return false;
}

/** Empty when the layout is correct. Everything is reported in words, with ids. */
export function layoutProblems(layout: Layout, expected: Expected): string[] {
  const out: string[] = [];
  out.push(...compare('Person', expected.people, layout.boxes.map((b) => b.personId)));
  out.push(...compare('Fold', expected.folds, layout.folds.map((f) => f.key)));
  out.push(...compare('Couple line of family', expected.couples, layout.lines.filter((l) => l.kind === 'couple').map((l) => l.familyId)));
  out.push(...compare('Child line', expected.children, layout.lines.filter((l) => l.kind === 'child').map((l) => `${l.familyId}>${l.people[0]}`)));

  const boxRect = new Map<string, Rect>();
  const rects: Rect[] = [];
  for (const b of layout.boxes) {
    const r: Rect = { ...centred(b.x, b.y, BOX.w, BOX.h), name: `box of ${b.personId}`, owner: b.personId, kind: 'box' };
    boxRect.set(b.personId, r); rects.push(r);
  }
  for (const f of layout.folds) {
    const r: Rect = { ...centred(f.x, f.y, BOX.w, BOX.h), name: `fold ${f.key}`, owner: f.key, kind: 'fold' };
    boxRect.set(f.key, r); rects.push(r);
  }
  const pillOf = new Map<string, Rect>();
  for (const p of layout.pills) {
    const r: Rect = { ...centred(p.x, p.y, p.w, p.h), name: `${p.side} pill of ${p.personId}`, owner: p.personId, kind: 'pill' };
    rects.push(r);
    if (p.side === 'above') pillOf.set(p.personId, r);
  }
  for (const l of layout.lines) {
    if (l.label) rects.push({ ...centred(l.label.x, l.label.y, l.label.w, l.label.h), name: `label "${l.label.text}"`, owner: l.id, kind: 'label', family: l.familyId });
  }

  // Overlaps
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i], b = rects[j];
      const pair = [a, b];
      if (pair.some((r) => r.kind === 'pill') && pair.some((r) => r.kind === 'box') && a.owner === b.owner) continue;
      if (overlaps(a, b)) out.push(`The ${a.name} overlaps the ${b.name}`);
    }
  }

  const junction = new Map(layout.junctions.map((j) => [j.familyId, j]));
  for (const l of layout.lines) {
    const pts = l.points;
    if (pts.length < 2) { out.push(`Line ${l.id} has no length`); continue; }
    for (let i = 0; i + 1 < pts.length; i++) {
      if (Math.abs(pts[i][0] - pts[i + 1][0]) > 0.01 && Math.abs(pts[i][1] - pts[i + 1][1]) > 0.01) {
        out.push(`Line ${l.id} has a slanted part`);
        break;
      }
    }
    const first = pts[0], last = pts[pts.length - 1];
    const j = junction.get(l.familyId);
    if (l.kind === 'couple') {
      const [a, b] = l.people.map((p) => boxRect.get(p));
      if (!a || !b) out.push(`Couple line ${l.id} joins someone who isn't drawn`);
      else if (!(onBoundary(a, first) && onBoundary(b, last)) && !(onBoundary(b, first) && onBoundary(a, last))) {
        out.push(`Couple line ${l.id} does not start and end at its two people`);
      }
      if (!j) out.push(`Couple line ${l.id} has no junction`);
      else if (!onPolyline(pts, [j.x, j.y])) out.push(`The junction of ${l.familyId} is not on its couple line`);
    } else {
      const child = boxRect.get(l.people[0]);
      if (!child) { out.push(`Child line ${l.id} goes to someone who isn't drawn`); continue; }
      if (!j) out.push(`Child line ${l.id} has no junction`);
      else {
        // A family with one partner may draw the partner's own edge as the first part of the child line.
        const fromPartner = onPolyline(pts, [j.x, j.y]) && [...boxRect.values()].some((r) => r.owner !== l.people[0] && onBoundary(r, first));
        if (!near(first, [j.x, j.y]) && !fromPartner) out.push(`Child line ${l.id} does not start at the junction of ${l.familyId}`);
      }
      const target = pillOf.get(l.people[0]) ?? child;
      if (!near(last, [(target.x0 + target.x1) / 2, target.y0])) out.push(`Child line ${l.id} does not end at the top of ${l.people[0]}`);
    }
    // Passing through things it doesn't belong to
    for (const r of rects) {
      if (r.kind === 'pill') continue;
      if (r.kind === 'label' ? r.family === l.familyId : l.people.includes(r.owner)) continue;
      for (let i = 0; i + 1 < pts.length; i++) {
        if (segmentHits(pts[i], pts[i + 1], r)) { out.push(`Line ${l.id} passes through the ${r.name}`); break; }
      }
    }
  }
  return [...new Set(out)];
}

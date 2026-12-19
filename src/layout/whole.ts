import { coupleLabel } from '@/domain/kinship';
import type { Tree } from '@/domain/types';
import ELK from 'elkjs/lib/elk.bundled.js';
import { labelSize } from './measure';
import { BOX, type Box, type Label, type Layout, type TreeLine } from './types';

type Pt = [number, number];
const JUNCTION = 8;

interface ElkSection { startPoint: { x: number; y: number }; endPoint: { x: number; y: number }; bendPoints?: { x: number; y: number }[] }
interface ElkNode { id: string; layoutOptions?: Record<string, string>; x?: number; y?: number; width?: number; height?: number; children?: ElkNode[]; edges?: ElkEdge[] }
interface ElkEdge { id: string; sources: string[]; targets: string[]; sections?: ElkSection[] }

const pathOf = (e: ElkEdge): Pt[] => {
  const s = e.sections![0];
  return [[s.startPoint.x, s.startPoint.y], ...(s.bendPoints ?? []).map((b): Pt => [b.x, b.y]), [s.endPoint.x, s.endPoint.y]];
};

/** The path ends on the edge of a junction; carry it on, along that edge, to the junction's centre. */
function toCentre(path: Pt[], jx: number, jy: number): Pt[] {
  const end = path[path.length - 1];
  const prev = path[path.length - 2];
  const out = path.slice();
  if (Math.abs(end[0] - jx) < 1e-6 && Math.abs(end[1] - jy) < 1e-6) return out;
  const vertical = prev ? Math.abs(prev[0] - end[0]) < 1e-6 : Math.abs(end[1] - jy) > Math.abs(end[0] - jx);
  if (vertical) { if (Math.abs(end[0] - jx) > 1e-6) out.push([jx, end[1]]); }
  else if (Math.abs(end[1] - jy) > 1e-6) out.push([end[0], jy]);
  out.push([jx, jy]);
  return out;
}

function simplify(points: Pt[], keep?: Pt): Pt[] {
  const out: Pt[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last[0] - p[0]) < 1e-6 && Math.abs(last[1] - p[1]) < 1e-6) continue;
    out.push(p);
  }
  for (let i = out.length - 2; i > 0; i--) {
    const [a, b, c] = [out[i - 1], out[i], out[i + 1]];
    if (keep && Math.abs(b[0] - keep[0]) < 1e-6 && Math.abs(b[1] - keep[1]) < 1e-6) continue;
    if ((Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(b[0] - c[0]) < 1e-6) || (Math.abs(a[1] - b[1]) < 1e-6 && Math.abs(b[1] - c[1]) < 1e-6)) out.splice(i, 1);
  }
  return out;
}

/**
 * The generation of everyone: 0 for the oldest line, one more for each step down.
 * - Partners share a generation (a spouse who married in joins the partner's line).
 * - Children of the same family share one, so brothers, sisters and their cousins stay level.
 * - Children are always below their parents.
 * Whoever has nobody recorded above them is then moved down to sit just above their own children, so a line
 * whose ancestry is known further back does not pull its cousins out of step.
 */
export function generations(tree: Tree): Map<string, number> {
  const parent = new Map<string, string>();
  const find = (x: string): string => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; for (let n = x; n !== r;) { const next = parent.get(n)!; parent.set(n, r); n = next; } return r; };
  const join = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  for (const p of tree.people.keys()) parent.set(p, p);
  const fams = [...tree.families.values()].map((f) => ({
    partners: f.partners.filter((p) => parent.has(p)), kids: f.children.map((c) => c.personId).filter((c) => parent.has(c)),
  }));
  for (const f of fams) for (const p of f.partners.slice(1)) join(f.partners[0], p);
  // Brothers and sisters are only levelled when that does not put someone level with their own parent
  // (an uncle who marries his niece is the usual case), so a partner link always wins.
  const wouldTangle = (a: string, b: string) => {
    const ra = find(a), rb = find(b), merged = (x: string) => { const r = find(x); return r === ra || r === rb ? 'm' : r; };
    return fams.some((f) => f.partners.length > 0 && f.kids.some((k) => merged(f.partners[0]) === merged(k)));
  };
  for (const f of fams) for (const k of f.kids.slice(1)) if (find(f.kids[0]) !== find(k) && !wouldTangle(f.kids[0], k)) join(f.kids[0], k);
  // one step down, from a generation group to the group of its children
  const down: [string, string][] = [];
  for (const f of fams) if (f.partners.length && f.kids.length) down.push([find(f.partners[0]), find(f.kids[0])]);

  const level = new Map<string, number>();
  for (const p of tree.people.keys()) level.set(find(p), 0);
  // Levels only move down, so this settles; the cap stops a person who is their own ancestor from looping.
  for (let pass = 0, changed = true; changed && pass <= level.size + 1; pass++) {
    changed = false;
    for (const [from, to] of down) if (from !== to && level.get(to)! <= level.get(from)!) { level.set(to, level.get(from)! + 1); changed = true; }
  }
  const hasParents = new Set(down.map(([, to]) => to));
  const lowestChild = new Map<string, number>();
  for (const [from, to] of down) if (from !== to) lowestChild.set(from, Math.min(lowestChild.get(from) ?? Infinity, level.get(to)!));
  for (const [g, below] of lowestChild) if (!hasParents.has(g) && below - 1 > level.get(g)!) level.set(g, below - 1);

  const gen = new Map<string, number>();
  for (const p of tree.people.keys()) gen.set(p, level.get(find(p))!);
  return gen;
}

/** ELK reads the vertical position as the layer to use; the gap is wide enough that layers never merge. */
const LAYER_Y = 1000;

export async function layoutWhole(tree: Tree): Promise<Layout> {
  const children: ElkNode[] = [];
  const edges: ElkEdge[] = [];
  const gen = generations(tree);
  // a person is on layer 2 × generation; the junction under their family is on the odd layer between
  for (const p of tree.people.keys()) children.push({ id: `p:${p}`, width: BOX.w, height: BOX.h, x: 0, y: 2 * gen.get(p)! * LAYER_Y });

  interface Fam { id: string; partners: string[]; kids: { id: string; dashed: boolean }[]; label: ReturnType<typeof labelSize> & { text: string } | null }
  const fams: Fam[] = [];
  for (const f of tree.families.values()) {
    const partners = f.partners.filter((p) => tree.people.has(p));
    const kids = f.children.filter((c) => tree.people.has(c.personId)).map((c) => ({ id: c.personId, dashed: c.link === 'adopted' || c.link === 'foster' }));
    const hasJunction = partners.length === 2 || (partners.length === 1 ? kids.length >= 1 : kids.length >= 2);
    if (!hasJunction) continue;
    let label: Fam['label'] = null;
    if (partners.length === 2) {
      const cl = coupleLabel(tree, partners[0], partners[1]);
      if (cl) { const text = (f.coupleStatus === 'married' ? 'married · ' : '') + cl; label = { text, ...labelSize(text, 2) }; }
    }
    fams.push({ id: f.id, partners, kids, label });
    const top = Math.max(0, ...partners.map((p) => gen.get(p)!), ...(partners.length ? [] : kids.map((k) => gen.get(k.id)! - 1)));
    children.push({ id: `j:${f.id}`, width: label ? label.w : JUNCTION, height: label ? label.h : JUNCTION, x: 0, y: (2 * top + 1) * LAYER_Y });
    for (const p of partners) edges.push({ id: `e:${f.id}:p:${p}`, sources: [`p:${p}`], targets: [`j:${f.id}`] });
    for (const k of kids) edges.push({ id: `e:${f.id}:c:${k.id}`, sources: [`j:${f.id}`], targets: [`p:${k.id}`] });
  }

  const elk = new ELK();
  const laid = (await elk.layout({
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'DOWN',
      'elk.layered.layering.strategy': 'INTERACTIVE',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': '24',
      'elk.layered.spacing.nodeNodeBetweenLayers': '60',
      'elk.layered.spacing.edgeNodeBetweenLayers': '20',
      'elk.spacing.edgeNode': '16',
      'elk.spacing.edgeEdge': '12',
    },
    children,
    edges,
  } as never)) as unknown as ElkNode;

  const centre = new Map<string, Pt>();
  for (const n of laid.children ?? []) centre.set(n.id, [n.x! + n.width! / 2, n.y! + n.height! / 2]);
  const byId = new Map((laid.edges ?? []).map((e) => [e.id, e]));

  const boxes: Box[] = [...tree.people.keys()].map((id) => ({ personId: id, x: centre.get(`p:${id}`)![0], y: centre.get(`p:${id}`)![1] }));
  const junctions: Layout['junctions'] = [];
  const lines: TreeLine[] = [];
  for (const fam of fams) {
    const [jx, jy] = centre.get(`j:${fam.id}`)!;
    junctions.push({ familyId: fam.id, x: jx, y: jy });
    const partnerPaths = fam.partners.map((p) => toCentre(pathOf(byId.get(`e:${fam.id}:p:${p}`)!), jx, jy));
    if (fam.partners.length === 2) {
      let label: Label | undefined;
      if (fam.label) label = { text: fam.label.text, lines: fam.label.lines, w: fam.label.w, h: fam.label.h, x: jx, y: jy };
      const points = simplify([...partnerPaths[0], ...partnerPaths[1].slice(0, -1).reverse()], [jx, jy]);
      lines.push({ id: `${fam.id}:couple`, familyId: fam.id, kind: 'couple', people: [...fam.partners], points, dashed: false, related: !!fam.label, label });
    }
    for (const k of fam.kids) {
      const raw = pathOf(byId.get(`e:${fam.id}:c:${k.id}`)!);
      // the edge starts on the junction's border; begin at its centre
      const start = raw[0];
      const first: Pt[] = Math.abs(start[0] - jx) > 1e-6 && Math.abs(start[1] - jy) > 1e-6 ? [[jx, jy], [jx, start[1]]] : [[jx, jy]];
      const vertical = raw[1] ? Math.abs(raw[1][0] - start[0]) < 1e-6 : true;
      const lead: Pt[] = vertical && Math.abs(start[0] - jx) > 1e-6 ? [[jx, jy], [jx, start[1]]] : !vertical && Math.abs(start[1] - jy) > 1e-6 ? [[jx, jy], [start[0], jy]] : first.slice(0, 1);
      const [cx, cy] = centre.get(`p:${k.id}`)!;
      const top = cy - BOX.h / 2;
      const end = raw[raw.length - 1];
      // the edge meets the child's top edge somewhere along it; bring it to the middle
      if (Math.abs(end[0] - cx) > 1e-6 && raw.length >= 2 && Math.abs(raw[raw.length - 2][0] - end[0]) < 1e-6) {
        const above = raw[raw.length - 2][1];
        const jog = top - Math.min(8, Math.max(0, (top - above) / 2));
        raw.splice(raw.length - 1, 1, [end[0], jog], [cx, jog], [cx, top]);
      }
      let points = simplify([...lead, ...raw], [jx, jy]);
      if (fam.partners.length === 1) points = simplify([...partnerPaths[0], ...points.slice(1)], [jx, jy]);
      lines.push({ id: `${fam.id}>${k.id}`, familyId: fam.id, kind: 'child', people: [k.id], points, dashed: k.dashed, related: false });
    }
  }

  const xs: number[] = [], ys: number[] = [];
  const cover = (x0: number, x1: number, y0: number, y1: number) => { xs.push(x0, x1); ys.push(y0, y1); };
  for (const b of boxes) cover(b.x - BOX.w / 2, b.x + BOX.w / 2, b.y - BOX.h / 2, b.y + BOX.h / 2);
  for (const l of lines) {
    for (const [x, y] of l.points) cover(x, x, y, y);
    if (l.label) cover(l.label.x - l.label.w / 2, l.label.x + l.label.w / 2, l.label.y - l.label.h / 2, l.label.y + l.label.h / 2);
  }
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  return { boxes, folds: [], pills: [], junctions, lines, bounds: { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 } };
}

import { coupleLabel } from '@/domain/kinship';
import type { Tree } from '@/domain/types';
import ELK from 'elkjs/lib/elk.bundled.js';
import { labelSize } from './measure';
import { BOX, type Box, type Label, type Layout, type TreeLine } from './types';

type Pt = [number, number];
const JUNCTION = 8;

interface ElkSection { startPoint: { x: number; y: number }; endPoint: { x: number; y: number }; bendPoints?: { x: number; y: number }[] }
interface ElkNode { id: string; x?: number; y?: number; width?: number; height?: number; children?: ElkNode[]; edges?: ElkEdge[] }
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

export async function layoutWhole(tree: Tree): Promise<Layout> {
  const children: ElkNode[] = [];
  const edges: ElkEdge[] = [];
  for (const p of tree.people.keys()) children.push({ id: `p:${p}`, width: BOX.w, height: BOX.h });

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
    children.push({ id: `j:${f.id}`, width: label ? label.w : JUNCTION, height: label ? label.h : JUNCTION });
    for (const p of partners) edges.push({ id: `e:${f.id}:p:${p}`, sources: [`p:${p}`], targets: [`j:${f.id}`] });
    for (const k of kids) edges.push({ id: `e:${f.id}:c:${k.id}`, sources: [`j:${f.id}`], targets: [`p:${k.id}`] });
  }

  const elk = new ELK();
  const laid = (await elk.layout({
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'DOWN',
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

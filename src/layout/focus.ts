import { coupleLabel } from '@/domain/kinship';
import type { Family, ParentLink, Tree } from '@/domain/types';
import { focusMembers, type FocusMembers } from './focus-members';
import { labelSize } from './measure';
import { packRow } from './pack';
import { BOX, type Box, type FoldBox, type Label, type Layout, type PlacedPill, type TreeLine } from './types';

const PILL_H = 20;
const HALF_H = BOX.h / 2;
const CLEAR = 12;

interface Item { id: string; fold: boolean; row: number; x: number; w: number; above?: string; below?: string }
interface Entry { id: string; link: ParentLink; row: number }
interface Fam {
  f: Family; vp: string[]; entries: Entry[];
  kind: 'none' | 'mid' | 'apart' | 'single' | 'top';
  labelText: string | null;
}

export function layoutFocus(tree: Tree, selected: string, opened: Set<string>): Layout {
  return placeMembers(tree, focusMembers(tree, selected, opened));
}

function placeMembers(tree: Tree, m: FocusMembers): Layout {
  // ---- items -------------------------------------------------------------
  const items = new Map<string, Item>();
  const pillWidth = (text: string) => labelSize(text, 1).w;
  for (const [id, row] of m.rows) items.set(id, { id, fold: false, row, x: NaN, w: BOX.w });
  for (const f of m.folds) items.set(f.key, { id: f.key, fold: true, row: 0, x: NaN, w: BOX.w });
  for (const p of m.pills) {
    const it = items.get(p.personId)!;
    it.w = Math.max(it.w, pillWidth(p.text));
    if (p.side === 'above') it.above = p.text; else it.below = p.text;
  }
  const rowNumbers = [...new Set([...items.values()].map((i) => i.row))].sort((a, b) => a - b);
  const rowIds = new Map<number, string[]>();

  // ---- families ----------------------------------------------------------
  const fams: Fam[] = [];
  for (const f of tree.families.values()) {
    const vp = f.partners.filter((p) => m.rows.has(p));
    const entries: Entry[] = f.children.filter((c) => m.rows.has(c.personId)).map((c) => ({ id: c.personId, link: c.link, row: m.rows.get(c.personId)! }));
    for (const fold of m.folds) if (fold.familyId === f.id) entries.push({ id: fold.key, link: fold.link, row: 0 });
    let labelText: string | null = null;
    if (vp.length === 2) {
      const cl = coupleLabel(tree, vp[0], vp[1]);
      if (cl) labelText = (f.coupleStatus === 'married' ? 'married · ' : '') + cl;
    }
    fams.push({ f, vp, entries, kind: 'none', labelText });
  }
  const labelGap = (a: string, b: string) => {
    const fam = fams.find((x) => x.vp.length === 2 && x.labelText && x.vp.includes(a) && x.vp.includes(b));
    return fam ? labelSize(fam.labelText!, 2).w + BOX.gap : BOX.gap;
  };
  const gapBetween = (a: string, b: string) => labelGap(a, b);

  const sequence = (ids: string[]) => {
    let x = 0;
    ids.forEach((id, i) => {
      const it = items.get(id)!;
      if (i === 0) x = it.w / 2;
      else x += items.get(ids[i - 1])!.w / 2 + gapBetween(ids[i - 1], id) + it.w / 2;
      it.x = x;
    });
  };

  // ---- row 0 -------------------------------------------------------------
  rowIds.set(0, m.row0);
  sequence(m.row0);

  // ---- rows above: blocks of partners, as near their children as possible ----
  const wantFor = (members: string[], row: number): number => {
    const xs: number[] = [];
    for (const fam of fams) {
      if (!fam.vp.some((p) => members.includes(p))) continue;
      for (const e of fam.entries) {
        const it = items.get(e.id)!;
        if (it.row > row && !Number.isNaN(it.x)) xs.push(it.x);
      }
    }
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
  };
  for (const row of [-1, -2]) {
    const here = [...items.values()].filter((i) => i.row === row && !i.fold).map((i) => i.id);
    if (!here.length) continue;
    const parent = new Map(here.map((id) => [id, id]));
    const find = (a: string): string => (parent.get(a) === a ? a : (parent.set(a, find(parent.get(a)!)), parent.get(a)!));
    const degree = new Map<string, string[]>(here.map((id) => [id, []]));
    for (const fam of fams) {
      if (fam.vp.length === 2 && fam.vp.every((p) => items.get(p)!.row === row)) {
        parent.set(find(fam.vp[0]), find(fam.vp[1]));
        degree.get(fam.vp[0])!.push(fam.vp[1]);
        degree.get(fam.vp[1])!.push(fam.vp[0]);
      }
    }
    const comps = new Map<string, string[]>();
    for (const id of here) { const r = find(id); comps.set(r, [...(comps.get(r) ?? []), id]); }
    const blocks: { ids: string[]; w: number; want: number; offsets: number[] }[] = [];
    for (const comp of comps.values()) {
      let ordered = comp;
      if (comp.length === 2) {
        const fam = fams.find((x) => x.vp.length === 2 && x.vp.includes(comp[0]) && x.vp.includes(comp[1]))!;
        ordered = fam.vp;
      } else if (comp.length > 2) {
        const centre = comp.reduce((a, b) => (degree.get(b)!.length > degree.get(a)!.length ? b : a));
        const others = comp.filter((c) => c !== centre);
        ordered = [others[0], centre, ...others.slice(1)];
      }
      const offsets: number[] = [];
      let x = 0;
      ordered.forEach((id, i) => {
        const it = items.get(id)!;
        if (i === 0) x = it.w / 2; else x += items.get(ordered[i - 1])!.w / 2 + gapBetween(ordered[i - 1], id) + it.w / 2;
        offsets.push(x);
      });
      const last = items.get(ordered[ordered.length - 1])!;
      blocks.push({ ids: ordered, w: x + last.w / 2, want: wantFor(ordered, row), offsets });
    }
    blocks.sort((a, b) => a.want - b.want);
    const centres = packRow(blocks.map((b) => ({ width: b.w, want: b.want })), BOX.gap);
    const order: string[] = [];
    blocks.forEach((b, bi) => {
      const left = centres[bi] - b.w / 2;
      b.ids.forEach((id, i) => { items.get(id)!.x = left + b.offsets[i]; order.push(id); });
    });
    rowIds.set(row, order);
  }

  // ---- helper geometry that only needs rows 0 and above -------------------
  const orderIndex = (id: string) => rowIds.get(items.get(id)!.row)?.indexOf(id) ?? -1;
  const adjacent = (a: string, b: string) =>
    items.get(a)!.row === items.get(b)!.row && Math.abs(orderIndex(a) - orderIndex(b)) === 1;
  const singlesOf = (p: string) => fams.filter((x) => x.vp.length === 1 && x.vp[0] === p && x.entries.length >= 1);
  const meanKnownX = (fam: Fam) => {
    const xs = fam.entries.map((e) => items.get(e.id)!.x).filter((x) => !Number.isNaN(x));
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : Infinity;
  };
  const spreadX = (fam: Fam): number => {
    const mine = singlesOf(fam.vp[0]);
    const sorted = [...mine].sort((a, b) => meanKnownX(a) - meanKnownX(b) || mine.indexOf(a) - mine.indexOf(b));
    return items.get(fam.vp[0])!.x + (sorted.indexOf(fam) - (sorted.length - 1) / 2) * 24;
  };
  const midX = (a: string, b: string) => {
    const [l, r] = [items.get(a)!, items.get(b)!].sort((p, q) => p.x - q.x);
    return (l.x + l.w / 2 + r.x - r.w / 2) / 2;
  };
  const earlyJunctionX = (fam: Fam): number | null => {
    // A partner that is not placed yet (it sits in the row being placed) has no position to hang from.
    if (fam.vp.some((p) => Number.isNaN(items.get(p)!.x))) return null;
    if (fam.vp.length === 2) {
      return adjacent(fam.vp[0], fam.vp[1]) ? midX(fam.vp[0], fam.vp[1]) : (items.get(fam.vp[0])!.x + items.get(fam.vp[1])!.x) / 2;
    }
    if (fam.vp.length === 1 && fam.entries.length >= 1) return spreadX(fam);
    return null;
  };

  // ---- row 1: children under their family's junction ------------------------
  if (rowNumbers.includes(1)) {
    const placed = new Set<string>();
    const seq: { id: string; want: number }[] = [];
    const withX = fams
      .map((fam, i) => ({ fam, i, jx: earlyJunctionX(fam) }))
      .filter((x) => x.jx !== null && x.fam.entries.some((e) => e.row === 1))
      .sort((a, b) => a.jx! - b.jx! || a.i - b.i);
    for (const { fam, jx } of withX) {
      const kids = fam.entries.filter((e) => e.row === 1 && !placed.has(e.id));
      kids.forEach((e, i) => {
        placed.add(e.id);
        seq.push({ id: e.id, want: jx! + (i - (kids.length - 1) / 2) * (BOX.w + BOX.gap) });
      });
    }
    for (const it of items.values()) {
      if (it.row === 1 && !placed.has(it.id)) {
        seq.push({ id: it.id, want: seq.length ? seq[seq.length - 1].want + BOX.w + BOX.gap : 0 });
        placed.add(it.id);
      }
    }
    const centres = packRow(seq.map((s) => ({ width: items.get(s.id)!.w, want: s.want })), BOX.gap);
    seq.forEach((s, i) => { items.get(s.id)!.x = centres[i]; });
    rowIds.set(1, seq.map((s) => s.id));
  }

  // ---- what kind of junction each family has -------------------------------
  for (const fam of fams) {
    if (fam.vp.length === 2) fam.kind = adjacent(fam.vp[0], fam.vp[1]) ? 'mid' : 'apart';
    else if (fam.vp.length === 1) fam.kind = fam.entries.length >= 1 ? 'single' : 'none';
    else fam.kind = fam.entries.length >= 2 ? 'top' : 'none';
  }
  const active = fams.filter((x) => x.kind !== 'none');

  // ---- vertical placement --------------------------------------------------
  const aboveH = (r: number) => ([...items.values()].some((i) => i.row === r && i.above) ? PILL_H : 0);
  const belowH = (r: number) => ([...items.values()].some((i) => i.row === r && i.below) ? PILL_H : 0);
  const lowerRow = (fam: Fam) => Math.max(...fam.vp.map((p) => items.get(p)!.row));
  const apartByRow = new Map<number, Fam[]>();
  for (const fam of active.filter((x) => x.kind === 'apart')) {
    const r = lowerRow(fam);
    apartByRow.set(r, [...(apartByRow.get(r) ?? []), fam]);
  }
  const span = (fam: Fam) => Math.abs(items.get(fam.vp[0])!.x - items.get(fam.vp[1])!.x);
  const apartIndex = new Map<Fam, number>();
  for (const list of apartByRow.values()) [...list].sort((a, b) => span(a) - span(b)).forEach((fam, i) => apartIndex.set(fam, i));
  const runFams = new Map<number, Fam[]>();  // child row -> families with a child line into it
  for (const fam of active) {
    for (const r of new Set(fam.entries.map((e) => e.row))) runFams.set(r, [...(runFams.get(r) ?? []), fam]);
  }
  const rowY = new Map<number, number>();
  rowNumbers.forEach((r, i) => {
    if (i === 0) { rowY.set(r, 0); return; }
    const prev = rowNumbers[i - 1];
    const nApart = apartByRow.get(prev)?.length ?? 0;
    const nRuns = runFams.get(r)?.length ?? 0;
    const parentless = (runFams.get(r) ?? []).some((x) => x.kind === 'top');
    const need = HALF_H + belowH(prev) + (nApart ? 20 + 22 * (nApart - 1) : 0) + CLEAR +
      (parentless ? 32 : 0) + (nRuns ? 28 + 12 * (nRuns - 1) : 0) + aboveH(r) + HALF_H;
    rowY.set(r, rowY.get(prev)! + Math.max(BOX.minRowGap, need));
  });
  const yOf = (id: string) => rowY.get(items.get(id)!.row)!;
  const runY = (fam: Fam, row: number) =>
    rowY.get(row)! - HALF_H - aboveH(row) - 28 - 12 * runFams.get(row)!.indexOf(fam);

  // ---- junctions, lines ----------------------------------------------------
  const junctions: Layout['junctions'] = [];
  const lines: TreeLine[] = [];
  const labels: Label[] = [];
  const sliding: { label: Label; lo: number; hi: number }[] = [];
  for (const fam of active) {
    let jx: number, jy: number;
    if (fam.kind === 'mid') {
      jx = midX(fam.vp[0], fam.vp[1]); jy = yOf(fam.vp[0]);
    } else if (fam.kind === 'apart') {
      const low = fam.vp.reduce((a, b) => (yOf(b) > yOf(a) ? b : a));
      jx = (items.get(fam.vp[0])!.x + items.get(fam.vp[1])!.x) / 2;
      jy = yOf(low) + HALF_H + belowH(items.get(low)!.row) + 20 + 22 * apartIndex.get(fam)!;
    } else if (fam.kind === 'single') {
      jx = spreadX(fam); jy = yOf(fam.vp[0]) + HALF_H;
    } else {
      jx = fam.entries.reduce((s, e) => s + items.get(e.id)!.x, 0) / fam.entries.length;
      jy = Math.min(...[...new Set(fam.entries.map((e) => e.row))].map((r) => runY(fam, r))) - 32;
    }
    junctions.push({ familyId: fam.f.id, x: jx, y: jy });

    if (fam.kind === 'mid' || fam.kind === 'apart') {
      const [a, b] = fam.vp.map((p) => items.get(p)!);
      let points: [number, number][];
      let label: Label | undefined;
      if (fam.kind === 'mid') {
        const [l, r] = a.x < b.x ? [a, b] : [b, a];
        points = [[l.x + BOX.w / 2, yOf(l.id)], [r.x - BOX.w / 2, yOf(r.id)]];
        if (a.x > b.x) points.reverse();
        if (fam.labelText) {
          const s = labelSize(fam.labelText, 2);
          label = { text: fam.labelText, ...s, x: jx, y: jy - 4 - s.h / 2 };
        }
      } else {
        const ay = yOf(a.id), by = yOf(b.id);
        points = [[a.x, ay + HALF_H], [a.x, jy], [b.x, jy], [b.x, by + HALF_H]];
        if (fam.labelText) {
          const s = labelSize(fam.labelText, 1);
          label = { text: fam.labelText, ...s, x: (jx + b.x) / 2, y: jy };
          sliding.push({ label, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x) });
        }
      }
      if (label) labels.push(label);
      lines.push({ id: `${fam.f.id}:couple`, familyId: fam.f.id, kind: 'couple', people: [...fam.vp], points, dashed: false, related: !!fam.labelText, label });
    }
    for (const e of fam.entries) {
      const c = items.get(e.id)!;
      const ry = runY(fam, c.row);
      const target = rowY.get(c.row)! - HALF_H - (c.above ? PILL_H : 0);
      lines.push({
        id: `${fam.f.id}>${e.id}`, familyId: fam.f.id, kind: 'child', people: [e.id],
        points: simplify([[jx, jy], [jx, ry], [c.x, ry], [c.x, target]]),
        dashed: e.link === 'adopted' || e.link === 'foster', related: false,
      });
    }
  }

  // A label that sits on a long line slides along it until no other line crosses it.
  const verticals = lines.flatMap((l) => l.points.slice(1).map((q, i) => ({ a: l.points[i], b: q })).filter(({ a, b }) => Math.abs(a[0] - b[0]) < 1e-9));
  const crossed = (x: number, w: number, y: number, h: number, self: Label) =>
    verticals.some(({ a, b }) => a[0] > x - w / 2 - 2 && a[0] < x + w / 2 + 2 && Math.max(a[1], b[1]) > y - h / 2 && Math.min(a[1], b[1]) < y + h / 2) ||
    labels.some((o) => o !== self && Math.abs(o.x - x) < (o.w + w) / 2 && Math.abs(o.y - y) < (o.h + h) / 2);
  for (const { label, lo, hi } of sliding) {
    if (!crossed(label.x, label.w, label.y, label.h, label)) continue;
    const from = label.x;
    const options: number[] = [];
    for (let x = lo + label.w / 2 + 4; x <= hi - label.w / 2 - 4; x += 6) options.push(x);
    options.sort((p, q) => Math.abs(p - from) - Math.abs(q - from));
    const free = options.find((x) => !crossed(x, label.w, label.y, label.h, label));
    if (free !== undefined) label.x = free;
  }

  // ---- output ----------------------------------------------------------------
  const boxes: Box[] = [];
  const foldBoxes: FoldBox[] = [];
  for (const it of items.values()) {
    const y = yOf(it.id);
    if (it.fold) foldBoxes.push({ key: it.id, label: m.folds.find((f) => f.key === it.id)!.label, x: it.x, y });
    else boxes.push({ personId: it.id, x: it.x, y });
  }
  const pills: PlacedPill[] = m.pills.map((p) => {
    const it = items.get(p.personId)!;
    const w = pillWidth(p.text);
    return { ...p, x: it.x, y: yOf(p.personId) + (p.side === 'above' ? -1 : 1) * (HALF_H + PILL_H / 2), w, h: PILL_H };
  });

  const xs: number[] = [], ys: number[] = [];
  const cover = (x0: number, x1: number, y0: number, y1: number) => { xs.push(x0, x1); ys.push(y0, y1); };
  for (const b of [...boxes, ...foldBoxes]) cover(b.x - BOX.w / 2, b.x + BOX.w / 2, b.y - HALF_H, b.y + HALF_H);
  for (const p of pills) cover(p.x - p.w / 2, p.x + p.w / 2, p.y - p.h / 2, p.y + p.h / 2);
  for (const l of labels) cover(l.x - l.w / 2, l.x + l.w / 2, l.y - l.h / 2, l.y + l.h / 2);
  for (const l of lines) for (const [x, y] of l.points) cover(x, x, y, y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  return { boxes, folds: foldBoxes, pills, junctions, lines, bounds: { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 } };
}

/** Drops repeated points and points in the middle of a straight run. */
function simplify(points: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last[0] - p[0]) < 1e-9 && Math.abs(last[1] - p[1]) < 1e-9) continue;
    out.push(p);
  }
  for (let i = out.length - 2; i > 0; i--) {
    const [a, b, c] = [out[i - 1], out[i], out[i + 1]];
    if ((Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(b[0] - c[0]) < 1e-9) || (Math.abs(a[1] - b[1]) < 1e-9 && Math.abs(b[1] - c[1]) < 1e-9)) out.splice(i, 1);
  }
  return out;
}

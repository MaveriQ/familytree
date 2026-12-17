import { birthFamily, bloodParents } from './tree';
import type { Tree } from './types';

export interface Kinship {
  up: number; down: number; // generations from a, and from b, to what they share
  half: boolean; ways: number;
  pathA: string[]; pathB: string[]; // a, parent, grandparent… ending just below the shared family
}

const MAX_GENERATIONS = 12;

/** Every distinct upward chain from a person, the person alone included. Nobody appears twice on a chain. */
function chainsFrom(tree: Tree, start: string): string[][] {
  const out: string[][] = [];
  const walk = (chain: string[]) => {
    out.push(chain);
    if (chain.length > MAX_GENERATIONS) return;
    for (const p of bloodParents(tree, chain[chain.length - 1])) {
      if (!chain.includes(p)) walk([...chain, p]);
    }
  };
  walk([start]);
  return out;
}

const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };

export function findKinship(tree: Tree, a: string, b: string): Kinship | null {
  if (a === b) return null;
  const chainsA = chainsFrom(tree, a);
  const chainsB = chainsFrom(tree, b);
  const found: Kinship[] = [];

  for (const c of chainsA) {
    if (c.length > 1 && c[c.length - 1] === b) {
      found.push({ up: c.length - 1, down: 0, half: false, ways: 0, pathA: c, pathB: [b] });
    }
  }
  for (const c of chainsB) {
    if (c.length > 1 && c[c.length - 1] === a) {
      found.push({ up: 0, down: c.length - 1, half: false, ways: 0, pathA: [a], pathB: c });
    }
  }

  const byFamily = new Map<string, string[][]>();
  const byParent = new Map<string, string[][]>();
  for (const c of chainsB) {
    const fam = birthFamily(tree, c[c.length - 1]);
    if (!fam) continue;
    push(byFamily, fam.id, c);
    for (const p of fam.partners) push(byParent, p, c);
  }
  for (const ca of chainsA) {
    const x = ca[ca.length - 1];
    const fam = birthFamily(tree, x);
    if (!fam) continue;
    const mine = new Set(ca);
    const consider = (cb: string[], half: boolean) => {
      if (cb[cb.length - 1] === x || cb.some((p) => mine.has(p))) return;
      found.push({ up: ca.length, down: cb.length, half, ways: 0, pathA: ca, pathB: cb });
    };
    for (const cb of byFamily.get(fam.id) ?? []) consider(cb, false);
    const seen = new Set<string[]>();
    for (const p of fam.partners) {
      for (const cb of byParent.get(p) ?? []) {
        if (seen.has(cb)) continue;
        seen.add(cb);
        if (birthFamily(tree, cb[cb.length - 1])!.id !== fam.id) consider(cb, true);
      }
    }
  }
  if (found.length === 0) return null;

  const rank = (k: Kinship) => [k.up + k.down, k.half ? 1 : 0, Math.abs(k.up - k.down)];
  let best = found[0];
  for (const k of found) {
    const r = rank(k), s = rank(best);
    if (r[0] < s[0] || (r[0] === s[0] && (r[1] < s[1] || (r[1] === s[1] && r[2] < s[2])))) best = k;
  }
  return { ...best, ways: found.length };
}

export const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

export function coupleLabel(tree: Tree, a: string, b: string): string | null {
  const k = findKinship(tree, a, b);
  if (!k) return null;
  const { up, down } = k;
  let label: string;
  if (up === 0 || down === 0) {
    const n = Math.max(up, down);
    label = n === 1 ? 'parent and child' : n === 2 ? 'grandparent and grandchild' : 'direct ancestor';
  } else {
    const lo = Math.min(up, down), hi = Math.max(up, down);
    if (lo === 1 && hi === 1) {
      label = 'siblings';
    } else if (lo === 1) {
      const elder = tree.people.get(up < down ? a : b)?.sex;
      const younger = tree.people.get(up < down ? b : a)?.sex;
      const great = 'great-'.repeat(hi - 2);
      const e = elder === 'male' ? 'uncle' : elder === 'female' ? 'aunt' : 'aunt or uncle';
      const y = younger === 'female' ? 'niece' : younger === 'male' ? 'nephew' : 'niece or nephew';
      label = `${great}${e} and ${great}${y}`;
    } else {
      const degree = lo - 1;
      const removed = hi - lo;
      const ord = ORDINALS[degree - 1] ?? `${degree}th`;
      const rem = removed === 0 ? '' : removed === 1 ? ' once removed' : removed === 2 ? ' twice removed' : ` ${removed} times removed`;
      label = `${ord} cousins${rem}`;
    }
  }
  if (k.half) label = `half ${label}`;
  if (k.ways > 1) label += ', and in other ways';
  return label;
}

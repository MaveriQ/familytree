import type { Tree } from './types';

export interface Check { personId?: string; familyId?: string; message: string }

/** Things about the tree as a whole that someone should look at. */
export function treeChecks(tree: Tree): Check[] {
  const out: Check[] = [];
  const nameOf = (id: string) => tree.people.get(id)?.name ?? 'Someone';

  // A child with more than one possible birth family.
  for (const id of tree.people.keys()) {
    const links = [...tree.families.values()].flatMap((f) => f.children.filter((c) => c.personId === id).map((c) => c.link));
    const births = links.filter((l) => l === 'birth').length;
    const unstated = links.filter((l) => l === 'not-stated').length;
    if (births > 1 || (births === 0 && unstated > 1)) {
      out.push({ personId: id, message: `${nameOf(id)} is recorded as a child in more than one family, and it isn't clear which is the birth family. Both are kept.` });
    }
  }

  // Anyone who is their own ancestor: strongly connected groups in the parent graph (Tarjan).
  const parentsOf = new Map<string, Set<string>>();
  for (const f of tree.families.values()) {
    for (const c of f.children) {
      const s = parentsOf.get(c.personId) ?? new Set<string>();
      f.partners.forEach((p) => s.add(p));
      parentsOf.set(c.personId, s);
    }
  }
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const loops: string[][] = [];
  const visit = (root: string) => {
    const work: { v: string; it: Iterator<string> }[] = [];
    const open = (v: string) => {
      index.set(v, counter); low.set(v, counter); counter++;
      stack.push(v); onStack.add(v);
      work.push({ v, it: (parentsOf.get(v) ?? new Set<string>())[Symbol.iterator]() });
    };
    open(root);
    while (work.length) {
      const top = work[work.length - 1];
      const nx = top.it.next();
      if (!nx.done) {
        const w = nx.value;
        if (!index.has(w)) open(w);
        else if (onStack.has(w)) low.set(top.v, Math.min(low.get(top.v)!, index.get(w)!));
      } else {
        work.pop();
        if (work.length) {
          const p = work[work.length - 1].v;
          low.set(p, Math.min(low.get(p)!, low.get(top.v)!));
        }
        if (low.get(top.v) === index.get(top.v)) {
          const comp: string[] = [];
          let w: string;
          do { w = stack.pop()!; onStack.delete(w); comp.push(w); } while (w !== top.v);
          if (comp.length > 1 || parentsOf.get(top.v)?.has(top.v)) loops.push(comp);
        }
      }
    }
  };
  for (const id of tree.people.keys()) if (!index.has(id)) visit(id);
  for (const comp of loops) {
    for (const id of comp) {
      out.push({ personId: id, message: `${nameOf(id)} is recorded as their own ancestor, which can't be right. Please check the parents in this part of the file.` });
    }
  }

  // The same two people recorded as a couple more than once.
  const seen = new Set<string>();
  for (const f of tree.families.values()) {
    if (f.partners.length !== 2) continue;
    const key = [...f.partners].sort().join('|');
    if (seen.has(key)) {
      out.push({ familyId: f.id, message: `${nameOf(f.partners[0])} and ${nameOf(f.partners[1])} are recorded as a couple twice. Merging them comes later.` });
    } else seen.add(key);
  }
  return out;
}

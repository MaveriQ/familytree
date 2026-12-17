import type { CoupleStatus, Family, ParentLink, Person, Sex, Tree } from '@/domain/types';
import type { GedcomFile, GedcomRecord } from './parse';

export interface Problem { line: number; personId?: string; message: string }

const VOID = '@VOID@';
const idOf = (xref: string) => xref.replace(/@/g, '');
const clean = (s: string) => s.replace(/\//g, ' ').replace(/\s+/g, ' ').trim();
const SEXES: Record<string, Sex> = { M: 'male', F: 'female', X: 'other', U: 'unknown' };
const PEDI: Record<string, ParentLink> = { birth: 'birth', adopted: 'adopted', foster: 'foster' };

function livingOf(rec: GedcomRecord): Person['living'] {
  const deat = rec.children.find((c) => c.tag === 'DEAT');
  const deceased =
    (deat && (deat.value?.trim().toUpperCase() === 'Y' || deat.children.some((c) => c.tag === 'DATE' || c.tag === 'PLAC'))) ||
    rec.children.some((c) => c.tag === 'BURI' || c.tag === 'CREM');
  if (deceased) return 'deceased';
  if (rec.children.some((c) => c.tag === 'NO' && c.value?.trim().toUpperCase() === 'DEAT')) return 'living';
  return 'not-sure';
}

export function toTree(file: GedcomFile): { tree: Tree; problems: Problem[] } {
  const problems: Problem[] = [];
  const people = new Map<string, Person>();
  const indi = new Map<string, GedcomRecord>();
  const fam = new Map<string, GedcomRecord>();
  for (const r of file.records) {
    if (!r.xref) continue;
    if (r.tag === 'INDI') indi.set(idOf(r.xref), r);
    else if (r.tag === 'FAM') fam.set(idOf(r.xref), r);
  }

  for (const [id, rec] of indi) {
    const names = rec.children.filter((c) => c.tag === 'NAME').map((c) => clean(c.value ?? '')).filter(Boolean);
    const sex = SEXES[(rec.children.find((c) => c.tag === 'SEX')?.value ?? '').trim().toUpperCase()] ?? 'unknown';
    const name = names[0] ?? 'Unknown';
    people.set(id, {
      id, name, otherNames: names.slice(1), sex, living: livingOf(rec),
      placeholder: /^(father|mother) of\b/i.test(name),
    });
  }
  const nameOf = (id: string) => people.get(id)?.name ?? 'Someone';

  // What each person says about their own families.
  const asChild = new Map<string, Map<string, ParentLink>>();  // person -> family -> link
  const asPartner = new Map<string, Set<string>>();
  const missing = (rec: GedcomRecord, what: string) =>
    problems.push({ line: rec.line, message: `Line ${rec.line}: ${what} points to someone or something that isn't in this file, so it was left out.` });
  const known = (ptr: GedcomRecord | undefined, set: Map<string, GedcomRecord>) =>
    !!ptr?.value && ptr.value !== VOID && set.has(idOf(ptr.value));

  for (const [id, rec] of indi) {
    for (const c of rec.children) {
      if (c.tag === 'FAMC') {
        if (!c.value || c.value === VOID) continue;
        if (!known(c, fam)) { missing(c, `${nameOf(id)}'s parents' family`); continue; }
        const pedi = c.children.find((x) => x.tag === 'PEDI')?.value?.trim().toLowerCase() ?? '';
        const m = asChild.get(id) ?? new Map<string, ParentLink>();
        if (!m.has(idOf(c.value))) m.set(idOf(c.value), PEDI[pedi] ?? 'not-stated');
        asChild.set(id, m);
      } else if (c.tag === 'FAMS') {
        if (!c.value || c.value === VOID) continue;
        if (!known(c, fam)) { missing(c, `${nameOf(id)}'s own family`); continue; }
        const s = asPartner.get(id) ?? new Set<string>();
        s.add(idOf(c.value));
        asPartner.set(id, s);
      }
    }
  }

  const families = new Map<string, Family>();
  for (const [fid, rec] of fam) {
    const partners: string[] = [];
    const sideFor = (tag: string) => rec.children.filter((c) => c.tag === tag);
    const addPartner = (pid: string, at: GedcomRecord) => {
      if (partners.includes(pid)) return;
      if (partners.length >= 2) {
        problems.push({ line: at.line, personId: pid, message: `Line ${at.line}: a family can have two partners here, so ${nameOf(pid)} was left out of it.` });
        return;
      }
      partners.push(pid);
    };
    for (const c of [...sideFor('HUSB'), ...sideFor('WIFE')]) {
      if (!c.value || c.value === VOID) continue;
      if (!known(c, indi)) { missing(c, 'A partner'); continue; }
      const pid = idOf(c.value);
      if (!asPartner.get(pid)?.has(fid)) {
        problems.push({ line: c.line, personId: pid, message: `Line ${c.line}: ${nameOf(pid)} is listed as a partner in a family, but their own entry doesn't say so. The link was used.` });
      }
      addPartner(pid, c);
    }
    for (const [pid, set] of asPartner) {
      if (set.has(fid) && !partners.includes(pid) && !sideFor('HUSB').concat(sideFor('WIFE')).some((c) => c.value && idOf(c.value) === pid)) {
        problems.push({ line: indi.get(pid)!.line, personId: pid, message: `${nameOf(pid)}'s entry says they are a partner in a family that doesn't list them. The link was used.` });
        addPartner(pid, indi.get(pid)!);
      }
    }

    const children: Family['children'] = [];
    for (const c of sideFor('CHIL')) {
      if (!c.value || c.value === VOID) continue;
      if (!known(c, indi)) { missing(c, 'A child'); continue; }
      const pid = idOf(c.value);
      if (children.some((x) => x.personId === pid)) continue;
      const link = asChild.get(pid)?.get(fid);
      if (!link) {
        problems.push({ line: c.line, personId: pid, message: `Line ${c.line}: ${nameOf(pid)} is listed as a child in a family, but their own entry doesn't say so. The link was used.` });
      }
      children.push({ personId: pid, link: link ?? 'not-stated' });
    }
    for (const [pid, m] of asChild) {
      if (m.has(fid) && !children.some((x) => x.personId === pid)) {
        problems.push({ line: indi.get(pid)!.line, personId: pid, message: `${nameOf(pid)}'s entry says they are a child in a family that doesn't list them. The link was used.` });
        children.push({ personId: pid, link: m.get(fid)! });
      }
    }

    const marr = rec.children.find((c) => c.tag === 'MARR');
    const coupleStatus: CoupleStatus =
      marr && (marr.value?.trim().toUpperCase() === 'Y' || marr.children.length > 0) ? 'married' : 'not-stated';
    families.set(fid, { id: fid, partners, children, coupleStatus });
  }

  // A child with more than one possible birth family.
  const parentsOf = new Map<string, Set<string>>();
  for (const id of people.keys()) {
    const links = [...families.values()].flatMap((f) => f.children.filter((c) => c.personId === id).map((c) => c.link));
    const births = links.filter((l) => l === 'birth').length;
    const unstated = links.filter((l) => l === 'not-stated').length;
    if (births > 1 || (births === 0 && unstated > 1)) {
      problems.push({ line: indi.get(id)!.line, personId: id, message: `${nameOf(id)} is recorded as a child in more than one family, and it isn't clear which is the birth family. Both are kept.` });
    }
  }
  for (const f of families.values()) {
    for (const c of f.children) {
      const s = parentsOf.get(c.personId) ?? new Set<string>();
      f.partners.forEach((p) => s.add(p));
      parentsOf.set(c.personId, s);
    }
  }

  // Anyone who is their own ancestor: strongly connected groups in the parent graph (Tarjan).
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const loops: string[][] = [];
  const visit = (root: string) => {
    // iterative to cope with deep trees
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
  for (const id of people.keys()) if (!index.has(id)) visit(id);
  for (const comp of loops) {
    for (const id of comp) {
      problems.push({ line: indi.get(id)!.line, personId: id, message: `${nameOf(id)} is recorded as their own ancestor, which can't be right. Please check the parents in this part of the file.` });
    }
  }

  problems.sort((a, b) => a.line - b.line);
  return { tree: { people, families }, problems };
}

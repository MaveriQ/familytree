import type { ParentLink } from '@/domain/types';
import { isPlaceholderName, personOf } from './derive';
import type { ChildLink, Dialect, Node, PartnerLink, Problem, StoredFamily, StoredPerson, StoredRecord, StoredTree, Unit } from './node';
import type { GedcomFile, GedcomRecord } from './parse';

export type Kind = 'INDI' | 'FAM' | 'other';
export type IdFor = (xref: string, kind: Kind) => string;

const VOID = '@VOID@';
const POINTER = /^@[^@\s]+@$/;
const PEDI: Record<string, ParentLink> = { birth: 'birth', adopted: 'adopted', foster: 'foster' };
const HEADER_REGENERATED = new Set(['GEDC', 'CHAR', 'SOUR', 'DATE', 'FILE', 'DEST', 'SCHMA']);

/** '@I35@' becomes 'I35'. Anything outside letters, digits and underscore is replaced. */
export const keepIds: IdFor = (xref) => xref.replace(/@/g, '').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 20) || 'X';

export interface StoreResult {
  stored: StoredTree; problems: Problem[];
  lines: { people: Map<string, number>; families: Map<string, number> };
}

export function toStored(file: GedcomFile, idFor: IdFor = keepIds): StoreResult {
  const dialect: Dialect = file.version.startsWith('7') ? '7.0' : '5.5.1';
  const problems: Problem[] = [];
  const ids = new Map<string, string>();          // '@I1@' -> internal id
  const used = new Set<string>();
  const indi = new Map<string, GedcomRecord>();   // by internal id
  const fam = new Map<string, GedcomRecord>();
  const unique = (want: string) => { let id = want, n = 2; while (used.has(id)) id = `${want}_${n++}`; used.add(id); return id; };
  for (const r of file.records) {
    if (!r.xref || r.tag === 'HEAD' || r.tag === 'TRLR') continue;
    const kind: Kind = r.tag === 'INDI' ? 'INDI' : r.tag === 'FAM' ? 'FAM' : 'other';
    const id = unique(idFor(r.xref, kind));
    ids.set(r.xref, id);
    if (kind === 'INDI') indi.set(id, r); else if (kind === 'FAM') fam.set(id, r);
  }

  const conv = (rec: GedcomRecord): Node => {
    const n: Node = { tag: rec.tag, children: rec.children.map(conv) };
    const v = rec.value;
    if (v !== undefined) {
      if (POINTER.test(v) && v !== VOID) {
        const id = ids.get(v);
        if (id !== undefined) n.ref = id;
        else {
          n.value = v; n.dangling = true;
          problems.push({ line: rec.line, message: `Line ${rec.line}: this points to something that isn't in this file. It was kept as written.` });
        }
      } else n.value = v;
    }
    return n;
  };
  const unit = (rec: GedcomRecord): Unit => ({ node: conv(rec), dialect });

  // People first, so messages can use names.
  const people = new Map<string, StoredPerson>();
  const lines = { people: new Map<string, number>(), families: new Map<string, number>() };
  for (const [id, rec] of indi) {
    const units = rec.children.filter((c) => c.tag !== 'FAMC' && c.tag !== 'FAMS').map(unit);
    const p: StoredPerson = { id, placeholder: false, units };
    p.placeholder = isPlaceholderName(personOf(p).name);
    people.set(id, p);
    lines.people.set(id, rec.line);
  }
  const nameOf = (id: string) => (people.has(id) ? personOf(people.get(id)!).name : 'Someone');
  const missing = (rec: GedcomRecord, what: string) =>
    problems.push({ line: rec.line, message: `Line ${rec.line}: ${what} points to someone or something that isn't in this file, so it was left out.` });
  const known = (ptr: GedcomRecord, set: Map<string, GedcomRecord>) =>
    !!ptr.value && ptr.value !== VOID && ids.has(ptr.value) && set.has(ids.get(ptr.value)!);

  // What each person says about their own families.
  const asChild = new Map<string, Map<string, { link: ParentLink; pedi?: Node; onPerson: Node[] }>>();
  const asPartner = new Map<string, Map<string, Node[]>>();
  for (const [id, rec] of indi) {
    for (const c of rec.children) {
      if (c.tag !== 'FAMC' && c.tag !== 'FAMS') continue;
      if (!c.value || c.value === VOID) continue;
      if (!known(c, fam)) { missing(c, c.tag === 'FAMC' ? `${nameOf(id)}'s parents' family` : `${nameOf(id)}'s own family`); continue; }
      const fid = ids.get(c.value)!;
      if (c.tag === 'FAMC') {
        const m = asChild.get(id) ?? new Map();
        if (!m.has(fid)) {
          const pediRec = c.children.find((x) => x.tag === 'PEDI');
          const pedi = pediRec ? conv(pediRec) : undefined;
          m.set(fid, {
            link: PEDI[pediRec?.value?.trim().toLowerCase() ?? ''] ?? 'not-stated', pedi,
            onPerson: c.children.filter((x) => x.tag !== 'PEDI').map(conv),
          });
        }
        asChild.set(id, m);
      } else {
        const m = asPartner.get(id) ?? new Map<string, Node[]>();
        if (!m.has(fid)) m.set(fid, c.children.map(conv));
        asPartner.set(id, m);
      }
    }
  }

  const families: StoredFamily[] = [];
  for (const [fid, rec] of fam) {
    lines.families.set(fid, rec.line);
    const partners: PartnerLink[] = [];
    const extra: Unit[] = [];
    const sideFor = (tag: string) => rec.children.filter((c) => c.tag === tag);
    const listed = new Set<string>();
    for (const c of [...sideFor('HUSB'), ...sideFor('WIFE')]) {
      if (!c.value || c.value === VOID) continue;
      if (!known(c, indi)) { missing(c, 'A partner'); continue; }
      const pid = ids.get(c.value)!;
      listed.add(pid);
      if (!asPartner.get(pid)?.has(fid)) {
        problems.push({ line: c.line, personId: pid, message: `Line ${c.line}: ${nameOf(pid)} is listed as a partner in a family, but their own entry doesn't say so. The link was used.` });
      }
      if (partners.some((p) => p.personId === pid)) continue;
      if (partners.length >= 2) {
        problems.push({ line: c.line, personId: pid, message: `Line ${c.line}: a family can have two partners here, so ${nameOf(pid)} was left out of it.` });
        extra.push(unit(c)); // still kept, so nothing is lost
        continue;
      }
      partners.push({ personId: pid, tag: c.tag as 'HUSB' | 'WIFE', onFamily: c.children.map(conv), onPerson: asPartner.get(pid)?.get(fid) ?? [], dialect });
    }
    for (const [pid, m] of asPartner) {
      if (!m.has(fid) || listed.has(pid) || partners.some((p) => p.personId === pid)) continue;
      problems.push({ line: indi.get(pid)!.line, personId: pid, message: `${nameOf(pid)}'s entry says they are a partner in a family that doesn't list them. The link was used.` });
      if (partners.length >= 2) continue;
      const sex = personOf(people.get(pid)!).sex;
      const tag = sex === 'male' ? 'HUSB' : sex === 'female' ? 'WIFE' : partners.some((p) => p.tag === 'HUSB') ? 'WIFE' : 'HUSB';
      partners.push({ personId: pid, tag, onFamily: [], onPerson: m.get(fid)!, dialect });
    }

    const children: ChildLink[] = [];
    for (const c of sideFor('CHIL')) {
      if (!c.value || c.value === VOID) continue;
      if (!known(c, indi)) { missing(c, 'A child'); continue; }
      const pid = ids.get(c.value)!;
      if (children.some((x) => x.personId === pid)) continue;
      const own = asChild.get(pid)?.get(fid);
      if (!own) {
        problems.push({ line: c.line, personId: pid, message: `Line ${c.line}: ${nameOf(pid)} is listed as a child in a family, but their own entry doesn't say so. The link was used.` });
      }
      children.push({ personId: pid, link: own?.link ?? 'not-stated', pedi: own?.pedi, onFamily: c.children.map(conv), onPerson: own?.onPerson ?? [], dialect });
    }
    for (const [pid, m] of asChild) {
      const own = m.get(fid);
      if (!own || children.some((x) => x.personId === pid)) continue;
      problems.push({ line: indi.get(pid)!.line, personId: pid, message: `${nameOf(pid)}'s entry says they are a child in a family that doesn't list them. The link was used.` });
      children.push({ personId: pid, link: own.link, pedi: own.pedi, onFamily: [], onPerson: own.onPerson, dialect });
    }
    const units = [...rec.children.filter((c) => !['HUSB', 'WIFE', 'CHIL'].includes(c.tag)).map(unit), ...extra];
    families.push({ id: fid, units, partners, children });
  }

  // Header, schema and every other record.
  const head = file.records.find((r) => r.tag === 'HEAD');
  const header = (head?.children ?? []).filter((c) => !HEADER_REGENERATED.has(c.tag)).map(unit);
  const schema = (head?.children.find((c) => c.tag === 'SCHMA')?.children ?? [])
    .filter((c) => c.tag === 'TAG' && c.value)
    .map((c) => { const [tag, ...rest] = c.value!.trim().split(/\s+/); return { tag, uri: rest.join(' ') }; });
  const records: StoredRecord[] = [];
  let anon = 0;
  for (const r of file.records) {
    if (r.tag === 'HEAD' || r.tag === 'TRLR' || r.tag === 'INDI' || r.tag === 'FAM') continue;
    const id = r.xref ? ids.get(r.xref)! : unique(`R_${++anon}`);
    records.push({ id, tag: r.tag, value: r.value, units: r.children.map(unit), dialect });
  }

  return { stored: { header, schema, people: [...people.values()], families, records }, problems, lines };
}

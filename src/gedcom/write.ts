import { convertRecordTag, convertUnit, type ConversionNote } from './convert';
import type { Dialect, Node, StoredTree } from './node';

export type { ConversionNote } from './convert';
const POINTER = /^@[^@\s]+@$/;

/** The text of a value, not yet escaped, and whether it is a pointer (which is written as it is). */
function valueOf(n: Node): { text: string; plain: boolean } | undefined {
  if (n.ref !== undefined) return { text: `@${n.ref}@`, plain: true };
  const v = n.value;
  if (v === undefined || v === '') return undefined;
  return { text: v, plain: !!n.dangling || POINTER.test(v) };
}
/** Each line of a value is escaped on its own, the way the reader undoes it. */
const escapeLine = (p: string, version: Dialect) =>
  version === '7.0' ? (p.startsWith('@') ? `@${p}` : p) : p.replace(/@#D[^@]*@|@/g, (m) => (m.length > 1 ? m : '@@'));

/** Pieces of `text` no longer than `first` and then `rest` characters, never split at a space or an @. */
function chunks(text: string, first: number, rest: number): string[] {
  const out: string[] = [];
  let at = 0, room = first;
  while (text.length - at > room) {
    let i = at + room;
    while (i > at + 1 && (text[i - 1] === ' ' || text[i] === ' ' || text[i - 1] === '@' || text[i] === '@')) i--;
    if (i <= at + 1) i = at + room;
    out.push(text.slice(at, i));
    at = i; room = rest;
  }
  out.push(text.slice(at));
  return out;
}

function emit(n: Node, level: number, version: Dialect, out: string[], xref?: string): void {
  const prefix = `${level} ${xref ? `@${xref}@ ` : ''}${n.tag}`;
  const v = valueOf(n);
  if (v === undefined) out.push(prefix);
  else {
    const parts = v.text.split('\n').map((p) => (v.plain ? p : escapeLine(p, version)));
    const lineFor = (p: string, head: string) => (version === '5.5.1' ? chunks(p, 255 - head.length - 1, 255 - `${level + 1} CONC `.length) : [p]);
    const first = lineFor(parts[0], prefix);
    out.push(first[0] === '' ? prefix : `${prefix} ${first[0]}`);
    for (const c of first.slice(1)) out.push(`${level + 1} CONC ${c}`);
    for (const p of parts.slice(1)) {
      const cs = lineFor(p, `${level + 1} CONT`);
      out.push(cs[0] === '' ? `${level + 1} CONT` : `${level + 1} CONT ${cs[0]}`);
      for (const c of cs.slice(1)) out.push(`${level + 1} CONC ${c}`);
    }
  }
  for (const c of n.children) emit(c, level + 1, version, out);
}

function pediNode(link: string, version: Dialect): Node {
  return { tag: 'PEDI', value: version === '7.0' ? link.toUpperCase() : link, children: [] };
}

export function writeGedcom(s: StoredTree, version: Dialect): { text: string; notes: ConversionNote[] } {
  const out: string[] = [];
  const notes: ConversionNote[] = [];
  const nodesOf = (units: { node: Node; dialect: Dialect }[], recordId: string): Node[] =>
    units.flatMap((u) => { const c = convertUnit(u, version, recordId); notes.push(...c.notes); return c.nodes; });
  const nodesFrom = (nodes: Node[], dialect: Dialect, recordId: string): Node[] => nodesOf(nodes.map((node) => ({ node, dialect })), recordId);

  const taken = new Set([...s.people.map((p) => p.id), ...s.families.map((f) => f.id), ...s.records.map((r) => r.id)]);
  const headerSubm = s.header.some((u) => u.node.tag === 'SUBM');
  const submitter = s.records.find((r) => r.tag === 'SUBM');
  let generated: string | null = null;
  if (version === '5.5.1' && !headerSubm && !submitter) {
    generated = 'SUBM';
    for (let i = 2; taken.has(generated); i++) generated = `SUBM${i}`;
  }

  out.push('0 HEAD');
  out.push('1 SOUR FAMILYTREE');
  out.push('1 GEDC', `2 VERS ${version}`);
  if (version === '5.5.1') { out.push('2 FORM LINEAGE-LINKED'); out.push('1 CHAR UTF-8'); }
  if (version === '5.5.1' && s.schema.length) {
    notes.push({ recordId: 'HEAD', what: 'GEDCOM 7.0 declares custom tags at the top of the file, which 5.5.1 has no place for. The tags themselves are kept as they are.' });
  }
  if (version === '7.0' && s.schema.length) {
    out.push('1 SCHMA');
    for (const t of s.schema) out.push(`2 TAG ${t.tag} ${t.uri}`);
  }
  for (const n of nodesOf(s.header, 'HEAD')) emit(n, 1, version, out);
  if (version === '5.5.1' && !headerSubm) out.push(`1 SUBM @${submitter?.id ?? generated}@`);

  const famsOf = (pid: string) => s.families.filter((f) => f.partners.some((p) => p.personId === pid));
  const famcOf = (pid: string) => s.families.filter((f) => f.children.some((c) => c.personId === pid));
  for (const p of s.people) {
    out.push(`0 @${p.id}@ INDI`);
    for (const n of nodesOf(p.units, p.id)) emit(n, 1, version, out);
    for (const f of famcOf(p.id)) {
      const c = f.children.find((x) => x.personId === p.id)!;
      const kids: Node[] = [];
      if (c.pedi) kids.push(...nodesFrom([c.pedi], c.dialect, p.id));
      else if (c.link !== 'not-stated') kids.push(pediNode(c.link, version));
      kids.push(...nodesFrom(c.onPerson, c.dialect, p.id));
      emit({ tag: 'FAMC', ref: f.id, children: kids }, 1, version, out);
    }
    for (const f of famsOf(p.id)) {
      const l = f.partners.find((x) => x.personId === p.id)!;
      emit({ tag: 'FAMS', ref: f.id, children: nodesFrom(l.onPerson, l.dialect, p.id) }, 1, version, out);
    }
  }
  for (const f of s.families) {
    out.push(`0 @${f.id}@ FAM`);
    for (const l of f.partners) emit({ tag: l.tag, ref: l.personId, children: nodesFrom(l.onFamily, l.dialect, f.id) }, 1, version, out);
    for (const n of nodesOf(f.units, f.id)) emit(n, 1, version, out);
    for (const c of f.children) emit({ tag: 'CHIL', ref: c.personId, children: nodesFrom(c.onFamily, c.dialect, f.id) }, 1, version, out);
  }
  for (const r of s.records) {
    const conv = convertRecordTag(r.tag, r.dialect, version, r.id);
    notes.push(...conv.notes);
    const head: Node = { tag: conv.tag, value: r.value, children: nodesOf(r.units, r.id) };
    emit(head, 0, version, out, r.id);
  }
  if (generated) out.push(`0 @${generated}@ SUBM`, '1 NAME');
  out.push('0 TRLR');
  return { text: out.join('\n') + '\n', notes };
}

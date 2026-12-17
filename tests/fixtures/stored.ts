import { readFileSync } from 'node:fs';
import { parseGedcom } from '@/gedcom/parse';
import { toStored } from '@/gedcom/store';
import type { Node, StoredTree, Unit } from '@/gedcom/node';

/** Nodes from GEDCOM-style lines such as '2 DATE 1961'. The first line's level is the base. A pointer value becomes a ref. */
export function nodesFromLines(lines: string[]): Node[] {
  const out: Node[] = [];
  const stack: Node[] = [];
  const base = Number(lines[0].trim().split(/\s+/)[0]);
  for (const raw of lines) {
    const m = /^\s*(\d+)\s+(\S+)(?: (.*))?$/.exec(raw)!;
    const level = Number(m[1]) - base;
    const n: Node = { tag: m[2], children: [] };
    const v = m[3];
    if (v !== undefined) { if (/^@[^@\s]+@$/.test(v)) n.ref = v.replace(/@/g, ''); else n.value = v; }
    stack.length = level;
    stack[level] = n;
    if (level === 0) out.push(n); else stack[level - 1].children.push(n);
  }
  return out;
}
const units = (ns: Node[]): Unit[] => ns.map((node) => ({ node, dialect: '7.0' as const }));
const person = (s: StoredTree, id: string) => s.people.find((p) => p.id === id)!;

/** Replaces the first unit with this tag by one with these child lines (or adds it). */
export function setUnit(s: StoredTree, id: string, tag: string, ...childLines: string[]): void {
  const p = person(s, id);
  const node: Node = { tag, children: childLines.length ? nodesFromLines(childLines) : [] };
  const i = p.units.findIndex((u) => u.node.tag === tag);
  if (i >= 0) p.units[i] = { node, dialect: p.units[i].dialect }; else p.units.push(...units([node]));
}
export function addUnit(s: StoredTree, id: string, ...lines: string[]): void { person(s, id).units.push(...units(nodesFromLines(lines))); }
export function addNameChild(s: StoredTree, id: string, line: string): void {
  person(s, id).units.find((u) => u.node.tag === 'NAME')!.node.children.push(...nodesFromLines([line]));
}
export function declareTag(s: StoredTree, tag: string): void { s.schema.push({ tag, uri: 'https://example.org/x' }); }
export function setChildLink(s: StoredTree, id: string, link: 'birth' | 'adopted' | 'foster' | 'not-stated'): void {
  for (const f of s.families) for (const c of f.children) if (c.personId === id) { c.link = link; c.pedi = undefined; }
}
export function addFamilyUnit(s: StoredTree, familyId: string, ...lines: string[]): void {
  s.families.find((f) => f.id === familyId)!.units.push(...units(nodesFromLines(lines)));
}
export function familyOf(s: StoredTree, personId: string): string {
  return s.families.find((f) => f.partners.some((p) => p.personId === personId))!.id;
}

const fromFile = (f: string) => toStored(parseGedcom(readFileSync(`tests/fixtures/${f}`, 'utf8'))).stored;
export const sample = fromFile('sample.ged');
export const second = fromFile('second.ged');

/** A tree holding one person with this name and sex (M, F). Their id is X1. */
export function onePerson(name: string, sex: 'M' | 'F', id = 'X1'): StoredTree {
  return { header: [], schema: [], families: [], records: [], people: [{ id, placeholder: false,
    units: units(nodesFromLines([`1 NAME ${name}`, `1 SEX ${sex}`])) }] };
}
export function withExtraPerson(t: StoredTree, p: { id: string; name: string; sex: 'M' | 'F' }): StoredTree {
  const c = structuredClone(t);
  c.people.push(...onePerson(p.name, p.sex, p.id).people);
  return c;
}

// Written independently of src/gedcom/write.ts and convert.ts: it compares what two GEDCOM texts say.
import { parseGedcom, type GedcomRecord } from '@/gedcom/parse';

const REGENERATED = new Set(['GEDC', 'CHAR', 'SOUR', 'DATE', 'FILE', 'DEST', 'SCHMA']);
const POINTER = /^@[^@\s]+@$/;

export interface Options { renamed?: Record<string, string> }

function canon(text: string) {
  const f = parseGedcom(text);
  const names = new Map<string, string>();
  const seen = new Map<string, number>();
  for (const r of f.records) {
    if (!r.xref || r.tag === 'HEAD' || r.tag === 'TRLR') continue;
    const n = (seen.get(r.tag) ?? 0) + 1;
    seen.set(r.tag, n);
    names.set(r.xref, `${r.tag}#${n}`);
  }
  return { f, names };
}

function flatten(r: GedcomRecord, names: Map<string, string>, opts: Options, path = '', skipRegenerated = false): string[] {
  const out: string[] = [];
  for (const c of r.children) {
    if (skipRegenerated && REGENERATED.has(c.tag)) continue;
    const tag = opts.renamed?.[c.tag] ?? c.tag;
    const v = c.value === undefined || c.value === '' ? '' : POINTER.test(c.value) ? (names.get(c.value) ?? c.value) : c.value;
    const here = `${path}${tag}`;
    out.push(`${here}=${v}`);
    out.push(...flatten(c, names, opts, `${here}>`));
  }
  return out;
}

function diffLines(label: string, a: string[], b: string[]): string[] {
  const count = (xs: string[]) => { const m = new Map<string, number>(); xs.forEach((x) => m.set(x, (m.get(x) ?? 0) + 1)); return m; };
  const ca = count(a), cb = count(b), out: string[] = [];
  for (const [k, n] of ca) if ((cb.get(k) ?? 0) < n) out.push(`${label}: missing "${k}"`);
  for (const [k, n] of cb) if ((ca.get(k) ?? 0) < n) out.push(`${label}: unexpected "${k}"`);
  return out;
}

/** Differences in meaning between two GEDCOM texts, in words. Empty when they say the same thing. */
export function sameMeaning(a: string, b: string, opts: Options = {}): string[] {
  const A = canon(a), B = canon(b);
  const out: string[] = [];
  const recs = (c: ReturnType<typeof canon>) => c.f.records.filter((r) => r.tag !== 'HEAD' && r.tag !== 'TRLR');
  const ra = recs(A);
  let rb = recs(B);
  const headA = A.f.records.find((r) => r.tag === 'HEAD'), headB = B.f.records.find((r) => r.tag === 'HEAD');
  const aHasSubmitter = ra.some((r) => r.tag === 'SUBM');

  // The one thing the writer may add: an empty submitter record, and the header pointer to it.
  if (!aHasSubmitter) {
    const extra = rb.filter((r) => r.tag === 'SUBM' && r.children.every((c) => c.tag === 'NAME' && !c.value));
    if (extra.length === 1) rb = rb.filter((r) => r !== extra[0]);
  }
  const head = (h: GedcomRecord | undefined, c: ReturnType<typeof canon>) => (h ? flatten(h, c.names, opts, '', true) : []);
  let hb = head(headB, B);
  if (!aHasSubmitter) hb = hb.filter((l) => !l.startsWith('SUBM='));
  out.push(...diffLines('HEAD', head(headA, A), hb));

  for (const tag of new Set([...ra, ...rb].map((r) => r.tag))) {
    const ga = ra.filter((r) => r.tag === tag), gb = rb.filter((r) => r.tag === tag);
    if (ga.length !== gb.length) out.push(`${tag}: ${ga.length} records vs ${gb.length}`);
    for (let i = 0; i < Math.min(ga.length, gb.length); i++) {
      const label = `${tag} ${i + 1}`;
      if ((ga[i].value ?? '') !== (gb[i].value ?? '')) out.push(`${label}: value "${ga[i].value ?? ''}" vs "${gb[i].value ?? ''}"`);
      out.push(...diffLines(label, flatten(ga[i], A.names, opts), flatten(gb[i], B.names, opts)));
    }
  }
  return out;
}

/** Every pointer value in the text that has no record to point to. */
export function danglingPointers(text: string): string[] {
  const f = parseGedcom(text);
  const have = new Set(f.records.map((r) => r.xref).filter(Boolean));
  const bad: string[] = [];
  const walk = (r: GedcomRecord) => {
    if (r.value && POINTER.test(r.value) && r.value !== '@VOID@' && !have.has(r.value)) bad.push(r.value);
    r.children.forEach(walk);
  };
  f.records.forEach(walk);
  return bad;
}

export interface GedcomRecord { tag: string; xref?: string; value?: string; children: GedcomRecord[]; line: number }
export interface GedcomFile { version: string; records: GedcomRecord[] }

export class GedcomError extends Error {
  line: number;
  constructor(line: number, message: string) {
    super(message);
    this.name = 'GedcomError';
    this.line = line;
  }
}

const LINE = /^\s*(\d+)\s+(?:(@[^@\s]+@)\s+)?([A-Za-z0-9_]+)(?: (.*))?$/;

export function parseGedcom(text: string): GedcomFile {
  // 5.5.1 writes every @ as @@; 7.0 only a leading one.
  const declared = /^\s*1\s+GEDC\b[\s\S]*?^\s*2\s+VERS\s+(\S+)/m.exec(text)?.[1] ?? '';
  const unescape = declared.startsWith('7') ? (v: string) => (v.startsWith('@@') ? v.slice(1) : v) : (v: string) => v.replace(/@@/g, '@');
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const records: GedcomRecord[] = [];
  const stack: GedcomRecord[] = []; // stack[level] is the latest record at that level
  let seen = false;

  lines.forEach((raw, i) => {
    const n = i + 1;
    if (raw.trim() === '') return;
    const m = LINE.exec(raw);
    if (!m) throw new GedcomError(n, `Line ${n} isn't in the form this kind of file uses.`);
    const level = Number(m[1]);
    const tag = m[3].toUpperCase();
    const value = m[4] === undefined ? undefined : unescape(m[4]);
    if (!seen && level !== 0) throw new GedcomError(n, `Line ${n} doesn't follow on from the line before it.`);
    if (level > stack.length) throw new GedcomError(n, `Line ${n} doesn't follow on from the line before it.`);
    seen = true;

    if ((tag === 'CONC' || tag === 'CONT') && level > 0) {
      const parent = stack[level - 1];
      parent.value = (parent.value ?? '') + (tag === 'CONT' ? '\n' : '') + (value ?? '');
      stack.length = level; // a continuation line has no children of its own
      return;
    }
    const rec: GedcomRecord = { tag, children: [], line: n };
    if (m[2]) rec.xref = m[2];
    if (value !== undefined) rec.value = value;
    stack.length = level;
    stack[level] = rec;
    if (level === 0) records.push(rec);
    else stack[level - 1].children.push(rec);
  });

  if (records.length === 0) throw new GedcomError(1, "This file is empty, so there is no family tree in it.");
  const vers = records
    .find((r) => r.tag === 'HEAD')
    ?.children.find((c) => c.tag === 'GEDC')
    ?.children.find((c) => c.tag === 'VERS')?.value;
  return { version: vers ?? '', records };
}

import type { Dialect, Node, Unit } from './node';

/** Something that was represented differently in the other version, in plain English. */
export interface ConversionNote { recordId: string; what: string }
export interface Converted { nodes: Node[]; notes: ConversionNote[] }

/**
 * Structures one version has and the other doesn't. They are kept as custom fields ("_" plus the tag),
 * with everything under them. Checked against the tag lists in the GEDCOM 5.5.1 and 7.0 specifications.
 */
export const ONLY_551 = ['AFN', 'RFN', 'RIN', 'ROMN', 'FONE', 'BLOB', 'SUBN', 'ANCI', 'DESI'];
export const ONLY_70 = ['EXID', 'SDATE', 'TRAN', 'CROP', 'MIME', 'CREA', 'INIL'];

const NAME_TYPES = ['aka', 'birth', 'immigrant', 'maiden', 'married', 'professional', 'other'];
const MEDIA = ['audio', 'book', 'card', 'electronic', 'fiche', 'film', 'magazine', 'manuscript', 'map', 'newspaper', 'photo', 'tombstone', 'video', 'other'];
const FORMS: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff',
  pdf: 'application/pdf', wav: 'audio/vnd.wave', mp3: 'audio/mpeg', mp4: 'video/mp4', txt: 'text/plain', htm: 'text/html', html: 'text/html',
};
const BACK: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/tiff': 'tif', 'application/pdf': 'pdf',
  'audio/vnd.wave': 'wav', 'audio/mpeg': 'mp3', 'video/mp4': 'mp4', 'text/plain': 'txt', 'text/html': 'htm',
};
const AGES: Record<string, [string, string]> = { CHILD: ['< 8y', 'Child'], INFANT: ['< 1y', 'Infant'], STILLBORN: ['0y', 'Stillborn'] };
const phrase = (text: string): Node => ({ tag: 'PHRASE', value: text, children: [] });
const kidsWithout = (n: Node, ...tags: string[]) => n.children.filter((c) => !tags.includes(c.tag));

type Note = (what: string) => void;

// ---- 5.5.1 to 7.0
function dateTo70(v: string): { value: string; phrase?: string; note?: string } {
  const int = /^INT\s+(.*?)\s*\((.*)\)\s*$/.exec(v);
  if (int) return { value: tidy70(int[1]), phrase: int[2] };
  const only = /^\((.*)\)\s*$/.exec(v);
  if (only) return { value: '', phrase: only[1] };
  const dual = /\b(\d{3,4})\/(\d{2})\b/.exec(v);
  if (dual) {
    const y1 = Number(dual[1]);
    let y2 = Math.floor(y1 / 100) * 100 + Number(dual[2]);
    if (y2 < y1) y2 += 100;
    return { value: tidy70(v.replace(dual[0], String(y2))), phrase: v, note: `The date "${v}" has two years. GEDCOM 7.0 can't say that, so the later year was used and the original date kept as a note.` };
  }
  return { value: tidy70(v) };
}
const tidy70 = (v: string) => v
  .replace(/@#DGREGORIAN@\s*/g, '').replace(/@#DJULIAN@\s*/g, 'JULIAN ').replace(/@#DHEBREW@\s*/g, 'HEBREW ')
  .replace(/@#DFRENCH R@\s*/g, 'FRENCH_R ').replace(/\bB\.C\./g, 'BCE').trim();

function to70(n: Node, path: string[], note: Note): Node[] {
  const parent = path[path.length - 1];
  const kids = (skip: string[] = []) => kidsWithout(n, ...skip).flatMap((c) => to70(c, [...path, n.tag], note));
  switch (n.tag) {
    case 'NOTE': return n.ref !== undefined ? [{ ...n, tag: 'SNOTE', children: kids() }] : [{ ...n, children: kids() }];
    case 'DATE': {
      if (n.value === undefined) return [{ ...n, children: kids() }];
      const d = dateTo70(n.value);
      if (d.note) note(d.note);
      return [{ tag: 'DATE', value: d.value || undefined, children: [...kids(), ...(d.phrase !== undefined ? [phrase(d.phrase)] : [])] }];
    }
    case 'AGE': {
      const a = AGES[(n.value ?? '').trim().toUpperCase()];
      return a ? [{ tag: 'AGE', value: a[0], children: [...kids(), phrase(a[1])] }] : [{ ...n, children: kids() }];
    }
    case 'PEDI': {
      const v = (n.value ?? '').trim().toLowerCase();
      return ['birth', 'adopted', 'foster'].includes(v)
        ? [{ tag: 'PEDI', value: v.toUpperCase(), children: kids() }]
        : [{ tag: 'PEDI', value: 'OTHER', children: [...kids(), ...(n.value ? [phrase(n.value)] : [])] }];
    }
    case 'RESN': return [{ ...n, value: (n.value ?? '').toUpperCase(), children: kids() }];
    case 'STAT': return parent === 'FAMC' ? [{ ...n, value: (n.value ?? '').toUpperCase(), children: kids() }] : [{ ...n, children: kids() }];
    case 'TYPE': {
      if (parent === 'NAME') {
        const v = (n.value ?? '').trim();
        return NAME_TYPES.includes(v.toLowerCase())
          ? [{ ...n, value: v.toUpperCase(), children: kids() }]
          : [{ tag: 'TYPE', value: 'OTHER', children: [...kids(), phrase(v)] }];
      }
      if (parent === 'FORM') {
        const v = (n.value ?? '').trim().toLowerCase();
        return MEDIA.includes(v) ? [{ tag: 'MEDI', value: v.toUpperCase(), children: kids() }] : [{ tag: 'MEDI', value: 'OTHER', children: [...kids(), phrase(n.value ?? '')] }];
      }
      return [{ ...n, children: kids() }];
    }
    case 'ASSO': {
      const rela = n.children.find((c) => c.tag === 'RELA');
      return [{ ...n, children: [...(rela ? [{ tag: 'ROLE', value: 'OTHER', children: [phrase(rela.value ?? '')] }] : []), ...kids(['RELA'])] }];
    }
    case 'FORM': {
      if (parent !== 'FILE') return [{ ...n, children: kids() }];
      const mime = FORMS[(n.value ?? '').trim().toLowerCase()];
      if (mime) return [{ ...n, value: mime, children: kids() }];
      note(`The file type "${n.value ?? ''}" has no standard equivalent in GEDCOM 7.0, so it was kept as _FORM.`);
      return [{ ...n, tag: '_FORM', children: kids() }];
    }
    case '_UID': return [{ ...n, tag: 'UID', children: kids() }];
    default:
      if (ONLY_551.includes(n.tag)) {
        note(`${n.tag} isn't part of GEDCOM 7.0, so it was written as _${n.tag}.`);
        return [{ ...n, tag: `_${n.tag}`, children: kids() }];
      }
      return [{ ...n, children: kids() }];
  }
}

// ---- 7.0 to 5.5.1
function dateTo551(n: Node, phraseText: string | undefined): string | undefined {
  const base = (n.value ?? '')
    .replace(/\bJULIAN\b/g, '@#DJULIAN@').replace(/\bHEBREW\b/g, '@#DHEBREW@').replace(/\bFRENCH_R\b/g, '@#DFRENCH R@').replace(/\bBCE\b/g, 'B.C.');
  const spaced = base.replace(/(@#D[^@]*@)(?=\S)/g, '$1 ');
  if (phraseText === undefined) return n.value === undefined ? undefined : spaced;
  return spaced ? `INT ${spaced} (${phraseText})` : `(${phraseText})`;
}

function to551(n: Node, path: string[], note: Note): Node[] {
  const parent = path[path.length - 1];
  const kids = (skip: string[] = []) => kidsWithout(n, ...skip).flatMap((c) => to551(c, [...path, n.tag], note));
  switch (n.tag) {
    case 'SNOTE': return [{ ...n, tag: 'NOTE', children: kids() }];
    case 'DATE': {
      const p = n.children.find((c) => c.tag === 'PHRASE');
      return [{ tag: 'DATE', value: dateTo551(n, p?.value), children: kids(['PHRASE']) }];
    }
    case 'AGE': {
      const p = n.children.find((c) => c.tag === 'PHRASE')?.value;
      const hit = Object.entries(AGES).find(([, [v, w]]) => v === (n.value ?? '').trim() && w === p);
      return hit ? [{ tag: 'AGE', value: hit[0], children: kids(['PHRASE']) }] : [{ ...n, children: kids() }];
    }
    case 'NO': {
      note(n.value === 'DEAT'
        ? 'This file says there was no death (the person is living). GEDCOM 5.5.1 can\'t say that, so it was kept as a custom field and reads back as "not sure".'
        : `This file says "${n.value ?? ''}" never happened. GEDCOM 5.5.1 can't say that, so it was kept as a custom field.`);
      return [{ ...n, tag: '_NO', children: kids() }];
    }
    case 'SEX':
      if ((n.value ?? '').trim().toUpperCase() === 'X') {
        note('Sex "other" can\'t be written in GEDCOM 5.5.1. It was written as unknown, with the original in _SEX.');
        return [{ ...n, value: 'U', children: kids() }, { tag: '_SEX', value: 'X', children: [] }];
      }
      return [{ ...n, children: kids() }];
    case 'ASSO': {
      const role = n.children.find((c) => c.tag === 'ROLE');
      const p = role?.children.find((c) => c.tag === 'PHRASE')?.value;
      const rela = role ? [{ tag: 'RELA', value: role.value === 'OTHER' && p ? p : (role.value ?? '').toLowerCase(), children: [] }] : [];
      return [{ ...n, children: [...rela, ...kids(['ROLE'])] }];
    }
    case 'PEDI': {
      const p = n.children.find((c) => c.tag === 'PHRASE')?.value;
      const v = (n.value ?? '').toUpperCase();
      return [{ ...n, value: v === 'OTHER' ? (p ?? 'other') : v.toLowerCase(), children: kids(['PHRASE']) }];
    }
    case 'RESN': return [{ ...n, value: (n.value ?? '').toLowerCase(), children: kids() }];
    case 'STAT': return parent === 'FAMC' ? [{ ...n, value: (n.value ?? '').toLowerCase(), children: kids() }] : [{ ...n, children: kids() }];
    case 'TYPE': {
      if (parent === 'NAME') {
        const p = n.children.find((c) => c.tag === 'PHRASE')?.value;
        return [{ ...n, value: n.value === 'OTHER' && p ? p : (n.value ?? '').toLowerCase(), children: kids(['PHRASE']) }];
      }
      return [{ ...n, children: kids() }];
    }
    case 'MEDI': {
      const p = n.children.find((c) => c.tag === 'PHRASE')?.value;
      return [{ tag: 'TYPE', value: n.value === 'OTHER' && p ? p : (n.value ?? '').toLowerCase(), children: kids(['PHRASE']) }];
    }
    case 'FORM': {
      if (parent !== 'FILE') return [{ ...n, children: kids() }];
      const v = BACK[(n.value ?? '').trim().toLowerCase()];
      if (v) return [{ ...n, value: v, children: kids() }];
      note(`The file type "${n.value ?? ''}" has no standard equivalent in GEDCOM 5.5.1, so it was kept as _FORM.`);
      return [{ ...n, tag: '_FORM', children: kids() }];
    }
    case 'PHRASE': return [{ ...n, tag: '_PHRASE', children: kids() }];
    case 'UID': return [{ ...n, tag: '_UID', children: kids() }];
    default:
      if (ONLY_70.includes(n.tag)) {
        note(`${n.tag} isn't part of GEDCOM 5.5.1, so it was written as _${n.tag}.`);
        return [{ ...n, tag: `_${n.tag}`, children: kids() }];
      }
      return [{ ...n, children: kids() }];
  }
}

/** One level-1 structure, written in the target version. Parts already in that version are untouched. */
export function convertUnit(u: Unit, to: Dialect, recordId: string): Converted {
  if (u.dialect === to) return { nodes: [u.node], notes: [] };
  const notes: ConversionNote[] = [];
  const note: Note = (what) => notes.push({ recordId, what });
  const nodes = to === '7.0' ? to70(u.node, [], note) : to551(u.node, [], note);
  return { nodes, notes };
}

/** The tag of a level-0 record in the target version. */
export function convertRecordTag(tag: string, from: Dialect, to: Dialect, recordId: string): { tag: string; notes: ConversionNote[] } {
  if (from === to) return { tag, notes: [] };
  if (to === '7.0') {
    if (tag === 'NOTE') return { tag: 'SNOTE', notes: [] };
    if (ONLY_551.includes(tag)) return { tag: `_${tag}`, notes: [{ recordId, what: `${tag} isn't part of GEDCOM 7.0, so it was written as _${tag}.` }] };
  } else {
    if (tag === 'SNOTE') return { tag: 'NOTE', notes: [] };
    if (ONLY_70.includes(tag)) return { tag: `_${tag}`, notes: [{ recordId, what: `${tag} isn't part of GEDCOM 5.5.1, so it was written as _${tag}.` }] };
  }
  return { tag, notes: [] };
}

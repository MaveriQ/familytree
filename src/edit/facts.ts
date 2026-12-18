import { FACT_LABELS } from '@/gedcom/labels';

const familyOnly = new Set(['ANUL', 'DIV', 'DIVF', 'ENGA', 'MARB', 'MARC', 'MARL', 'MARR', 'MARS']);
const familyShared = new Set(['CENS', 'EVEN', 'NCHI', 'RESI', 'FACT']);
const numberTags = new Set(['NCHI', 'NMR']);
const requiredText = new Set(['EVEN', 'FACT', 'CAST', 'DSCR', 'EDUC', 'IDNO', 'NATI', 'OCCU', 'PROP', 'RELI', 'RESI', 'SSN', 'TITL']);

export function allowedFact(tag: string, family: boolean) {
  return Object.hasOwn(FACT_LABELS, tag) &&
    (family ? familyOnly.has(tag) || familyShared.has(tag) : !familyOnly.has(tag));
}

export function factPayload(tag: string): 'number' | 'text' | 'event' {
  if (numberTags.has(tag)) return 'number';
  return requiredText.has(tag) ? 'text' : 'event';
}

export function availableFacts(family: boolean) {
  return Object.entries(FACT_LABELS)
    .filter(([tag]) => allowedFact(tag, family))
    .sort(([, a], [, b]) => a.localeCompare(b));
}

export const SEX_LABELS = { U: 'Not known', F: 'Female', M: 'Male', X: 'Other' } as const;
export type SexCode = keyof typeof SEX_LABELS;

export function isSexCode(value: unknown): value is SexCode {
  return typeof value === 'string' && Object.hasOwn(SEX_LABELS, value);
}

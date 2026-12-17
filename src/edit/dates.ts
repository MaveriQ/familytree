import type { Dialect, Node } from '@/gedcom/node';

const datePart = '(?:(?:[1-9]|[12][0-9]|3[01]) )?(?:(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC) )?[0-9]{1,4}';
const datePattern = new RegExp('^(?:(?:ABT|CAL|EST|BEF|AFT|FROM|TO) ' + datePart +
  '|BET ' + datePart + ' AND ' + datePart + '|FROM ' + datePart + ' TO ' + datePart + '|' + datePart + ')$');

/** Interpret common Gregorian dates and keep other input as a GEDCOM date phrase. */
export function dateInput(text: string, dialect: Dialect): Pick<Node, 'value' | 'children'> {
  const words = text.trim().replace(/\s+/g, ' ').toUpperCase()
    .replace(/^ABOUT /, 'ABT ').replace(/^BEFORE /, 'BEF ').replace(/^AFTER /, 'AFT ')
    .replace(/^BETWEEN /, 'BET ');
  if (datePattern.test(words) && !/(?:^|\s)\d{1,2} \d{1,4}(?:\s|$)/.test(words)) return { value: words, children: [] };
  return dialect === '7.0'
    ? { children: [{ tag: 'PHRASE', value: text, children: [] }] }
    : { value: '(' + text + ')', children: [] };
}

export function displayDate(node: Node | undefined) {
  return node?.children.find((child) => child.tag === 'PHRASE')?.value ?? node?.value ?? '';
}

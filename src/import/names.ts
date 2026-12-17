/** Lower case, slashes and spaces collapsed. Punctuation is kept, so "Bano" and "(Bano)" differ. */
export function nameKey(name: string): string {
  return name.replace(/\//g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

const JOINERS = new Set(['ud', 'ul', 'al', 'el', 'bin', 'bint', 'binte', 'ibn']);
const TITLES = new Set(['apa', 'mian', 'haji', 'hajji', 'syed', 'sayyid', 'sheikh', 'chaudhry', 'begum', 'bibi', 'mr', 'mrs', 'ms', 'dr']);

function fold(word: string): string {
  return word
    .replace(/ee|ea|ie|ei|ai|ay/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/aa/g, 'a')
    .replace(/q/g, 'k')
    .replace(/(.)\1+/g, '$1');
}
/** The words of a name that count when comparing spellings. */
export function nameWords(name: string): string[] {
  return name.toLowerCase().replace(/[.'"]/g, '').replace(/[()/,-]/g, ' ').split(/\s+/).filter(Boolean)
    .map(fold).filter((w) => !JOINERS.has(w) && !TITLES.has(w) && w.length > 0);
}

/** Spelled differently but probably the same name: equal word lists, or one is the start of the other. */
export function similarNames(a: string, b: string): boolean {
  const x = nameWords(a), y = nameWords(b);
  if (x.length === 0 || y.length === 0) return false;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.every((w, i) => long[i] === w);
}

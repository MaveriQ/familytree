import { findKinship, ORDINALS, type Kinship } from './kinship';
import { familiesAsPartner, partnersOf } from './tree';
import type { Sex, Tree } from './types';

const g = (sex: Sex | undefined, male: string, female: string, neutral: string) =>
  sex === 'male' ? male : sex === 'female' ? female : neutral;

function ancestorWord(tree: Tree, path: string[], n: number): string {
  const sex = (i: number) => tree.people.get(path[i])?.sex;
  if (n === 1) return g(sex(1), 'father', 'mother', 'parent');
  if (n === 2) {
    return sex(2) === 'male' || sex(2) === 'female'
      ? `${g(sex(1), 'father', 'mother', 'parent')}'s ${g(sex(2), 'father', 'mother', 'parent')}`
      : 'grandparent';
  }
  return 'great-'.repeat(n - 2) + g(sex(n), 'grandfather', 'grandmother', 'grandparent');
}

function descendantWord(sex: Sex | undefined, n: number): string {
  if (n === 1) return g(sex, 'son', 'daughter', 'child');
  return 'great-'.repeat(n - 2) + g(sex, 'grandson', 'granddaughter', 'grandchild');
}

function sameLevelWord(k: number, sex: Sex | undefined, half: boolean): string {
  if (k === 1) return (half ? 'half-' : '') + g(sex, 'brother', 'sister', 'sibling');
  return `${half ? 'half ' : ''}${ORDINALS[k - 2] ?? `${k - 1}th`} cousin`;
}

/** The blood relationship, in words, without the "your" at the front or any note about other ways. */
function bloodPhrase(tree: Tree, k: Kinship, other: string): string {
  const sexOf = (id: string) => tree.people.get(id)?.sex;
  const { up: u, down: d } = k;
  if (d === 0) return ancestorWord(tree, k.pathA, u);
  if (u === 0) return descendantWord(sexOf(other), d);
  if (u === d) return sameLevelWord(u, sexOf(other), k.half);
  if (u > d) return `${ancestorWord(tree, k.pathA, u - d)}'s ${sameLevelWord(d, sexOf(other), k.half)}`;
  const relative = k.pathB[d - u];
  return `${sameLevelWord(u, sexOf(relative), k.half)}'s ${descendantWord(sexOf(other), d - u)}`;
}

function blood(tree: Tree, me: string, other: string): { text: string; kinship: Kinship } | null {
  const k = findKinship(tree, me, other);
  if (!k) return null;
  return { text: `your ${bloodPhrase(tree, k, other)}`, kinship: k };
}

function partnerWord(tree: Tree, a: string, b: string): string {
  const married = familiesAsPartner(tree, a).some((f) => f.partners.includes(b) && f.coupleStatus === 'married');
  if (!married) return 'partner';
  return g(tree.people.get(b)?.sex, 'husband', 'wife', 'spouse');
}

export function relationToMe(tree: Tree, me: string, other: string): string | null {
  if (me === other) return 'you';
  const own = blood(tree, me, other);
  const suffix = (k: Kinship) => (k.ways > 1 ? ', and in other ways' : '');

  const myPartners = partnersOf(tree, me);
  if (myPartners.includes(other)) {
    const spouse = `your ${partnerWord(tree, me, other)}`;
    return own ? `${spouse}, and ${own.text}${suffix(own.kinship)}` : spouse;
  }
  if (own) return own.text + suffix(own.kinship);

  let best: { text: string; size: number } | null = null;
  for (const p of partnersOf(tree, other)) {
    const rel = blood(tree, me, p);
    if (!rel) continue;
    const size = rel.kinship.up + rel.kinship.down;
    if (!best || size < best.size) best = { text: `${rel.text}'s ${partnerWord(tree, p, other)}`, size };
  }
  if (best) return best.text;

  // A partner can also be the first link, as with a spouse's parents or siblings.
  for (const partner of myPartners) {
    const kinship = findKinship(tree, partner, other);
    if (!kinship) continue;
    const size = kinship.up + kinship.down;
    if (!best || size < best.size) {
      const relative = bloodPhrase(tree, kinship, other);
      best = { text: `your ${partnerWord(tree, me, partner)}'s ${relative}`, size };
    }
  }
  return best?.text ?? null;
}

import { describe, expect, test } from 'vitest';
import { birthFamily, bloodParents, childrenOf, fromData, markCouplesMarried, partnersOf, siblingsOf, toData } from '@/domain/tree';
import { adopted, cousins, halfSiblings, makeTree, noParents, threeSpouses } from '../fixtures/families';

describe('family lookups', () => {
  test('lookups', () => {
    expect(bloodParents(cousins, 'Adam')).toEqual(['Tariq', 'Rana']);
    expect(partnersOf(threeSpouses, 'Sami')).toEqual(['Aida', 'Bea', 'Cara']);
    expect(childrenOf(threeSpouses, 'Sami')).toEqual(['Zed', 'Yan', 'Xena', 'Will']);
    expect(siblingsOf(halfSiblings, 'Zed')).toEqual(['Yan']);
    expect(siblingsOf(noParents, 'Gina')).toEqual(['Hal']);
    expect(fromData(toData(cousins))).toEqual(cousins);
    const unstated = makeTree({ a: { partners: ['P', 'Q'], married: false }, b: { partners: ['R'] } });
    expect(markCouplesMarried(unstated).families.get('a')!.coupleStatus).toBe('married');
    expect(unstated.families.get('a')!.coupleStatus).toBe('not-stated');
  });
  test('birthFamily: one birth family beats others', () => {
    expect(birthFamily(adopted, 'Dan')?.id).toBe('f1');
    const t = makeTree({ a: { partners: ['P'], children: ['K'] }, b: { partners: ['Q'], children: ['K:not-stated'] } });
    expect(birthFamily(t, 'K')?.id).toBe('a');
  });
  test('birthFamily: a single not-stated family counts as birth', () => {
    const t = makeTree({ a: { partners: ['P'], children: ['K:not-stated'] } });
    expect(birthFamily(t, 'K')?.id).toBe('a');
  });
  test.each(['birth', 'not-stated'])('birthFamily: several %s families count as none', (link) => {
    const t = makeTree({ a: { partners: ['P'], children: [`K:${link}`] }, b: { partners: ['Q'], children: [`K:${link}`] } });
    expect(birthFamily(t, 'K')).toBeNull();
  });
  test('birthFamily: adopted only counts as none', () => {
    const t = makeTree({ a: { partners: ['P'], children: ['K:adopted'] } });
    expect(birthFamily(t, 'K')).toBeNull();
  });
});

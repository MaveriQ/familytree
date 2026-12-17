import type { CoupleStatus, Family, ParentLink, Person, Sex, Tree } from '@/domain/types';

type FamilySpec = { partners?: string[]; children?: string[]; married?: boolean };

const FEMALE = new Set(['Huda', 'Rana', 'Salma', 'Noor', 'Lina', 'Aida', 'Bea', 'Cara', 'Xena', 'Amy', 'Eve', 'Fay',
  'Gina', 'Jana', 'Nina', 'Olga', 'Pia', 'Rosa', 'Nur']);

export function defaultSex(id: string): Sex {
  if (/^[STU]\d$/.test(id)) return 'unknown';
  return FEMALE.has(id) ? 'female' : 'male';
}

export function makeTree(families: Record<string, FamilySpec>, sex: Record<string, Sex> = {}): Tree {
  const people = new Map<string, Person>();
  const add = (id: string) => {
    if (!people.has(id)) {
      people.set(id, { id, name: id, otherNames: [], sex: sex[id] ?? defaultSex(id), living: 'not-sure', placeholder: false });
    }
  };
  const out = new Map<string, Family>();
  for (const [fid, spec] of Object.entries(families)) {
    const partners = spec.partners ?? [];
    partners.forEach(add);
    const children = (spec.children ?? []).map((c) => {
      const [personId, link] = c.split(':');
      add(personId);
      return { personId, link: (link ?? 'birth') as ParentLink };
    });
    const married = spec.married ?? true;
    const coupleStatus: CoupleStatus = partners.length === 2 && married ? 'married' : 'not-stated';
    out.set(fid, { id: fid, partners, children, coupleStatus });
  }
  return { people, families: out };
}

export const cousins = makeTree({
  f1: { partners: ['Omar', 'Huda'], children: ['Rana', 'Salma'] },
  f2: { partners: ['Tariq', 'Rana'], children: ['Adam', 'Bilal'] },
  f3: { partners: ['Yusuf', 'Salma'], children: ['Noor', 'Lina'] },
  f4: { partners: ['Adam', 'Noor'], children: ['Kareem'] },
});
export const threeSpouses = makeTree({
  f1: { partners: ['Sami', 'Aida'], children: ['Zed'] },
  f2: { partners: ['Sami', 'Bea'], children: ['Yan', 'Xena'] },
  f3: { partners: ['Sami', 'Cara'], children: ['Will'] },
});
export const halfSiblings = makeTree({
  f1: { partners: ['Sami', 'Aida'], children: ['Zed'] },
  f2: { partners: ['Aida'], children: ['Yan'] },
});
export const adopted = makeTree({
  f1: { partners: ['Ben', 'Amy'], children: ['Dan'] },
  f2: { partners: ['Carl', 'Eve'], children: ['Dan:adopted', 'Fay'] },
});
export const noParents = makeTree({ f1: { children: ['Gina', 'Hal'] } });
export const doubleCousins = makeTree({
  f1: { partners: ['Ivan', 'Jana'], children: ['Karl', 'Leo'] },
  f2: { partners: ['Mark', 'Nina'], children: ['Olga', 'Pia'] },
  f3: { partners: ['Karl', 'Olga'], children: ['Quin'] },
  f4: { partners: ['Leo', 'Pia'], children: ['Rosa'] },
  f5: { partners: ['Quin', 'Rosa'], children: ['Seth'] },
});
export const bigFamily = makeTree({
  f1: { partners: ['Omar', 'Huda'], children: ['Rana', 'Salma'] },
  f2: { partners: ['Tariq', 'Rana'], children: ['Adam', 'Bilal', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6'] },
  f3: { partners: ['Yusuf', 'Salma'], children: ['Noor', 'Lina'] },
  f4: { partners: ['Adam', 'Noor'], children: ['Kareem'] },
  f5: { partners: ['Bilal', 'Lina'] },
});
export const mixedSiblings = makeTree({
  f1: { partners: ['Sami', 'Aida'], children: ['Zed', 'T1', 'T2', 'T3', 'T4'] },
  f2: { partners: ['Sami', 'Bea'], children: ['U1', 'U2', 'U3', 'U4'] },
});
export const uncleNiece = makeTree({
  f1: { partners: ['Omar', 'Huda'], children: ['Tariq', 'Musa'] },
  f2: { partners: ['Tariq', 'Rana'], children: ['Salma'] },
  f3: { partners: ['Musa', 'Salma'], children: ['Nur'] },
});

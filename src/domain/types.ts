export type Sex = 'male' | 'female' | 'other' | 'unknown';
export type ParentLink = 'birth' | 'adopted' | 'foster' | 'not-stated';
export type CoupleStatus = 'married' | 'not-married' | 'not-stated';
export interface Person {
  id: string; name: string; otherNames: string[]; sex: Sex;
  living: 'living' | 'deceased' | 'not-sure'; placeholder: boolean;
}
export interface Family {
  id: string; partners: string[]; // 0, 1 or 2 person ids
  children: { personId: string; link: ParentLink }[]; coupleStatus: CoupleStatus;
}
export interface Tree { people: Map<string, Person>; families: Map<string, Family> }
export interface TreeData { people: Person[]; families: Family[] }

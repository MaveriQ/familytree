import { nameKey, similarNames } from '@/import/names';

const normalize = (value: string) => nameKey(value.normalize('NFKC'));

export function rankName(name: string, query: string): number {
  const text = normalize(name);
  const key = normalize(query);
  if (!key) return 0;
  if (text === key) return 4;
  if (text.startsWith(key)) return 3;
  if (text.split(' ').some((word) => word.startsWith(key))) return 2;
  return similarNames(text, key) ? 1 : 0;
}

export interface SearchResult {
  id: string;
  name: string;
  parents: string[];
  partners: string[];
}

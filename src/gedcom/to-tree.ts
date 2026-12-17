import { treeChecks } from '@/domain/checks';
import type { Tree } from '@/domain/types';
import { storedToTree } from './derive';
import type { Problem } from './node';
import type { GedcomFile } from './parse';
import { toStored } from './store';

export type { Problem } from './node';

export function toTree(file: GedcomFile): { tree: Tree; problems: Problem[] } {
  const { stored, problems, lines } = toStored(file);
  const tree = storedToTree(stored);
  for (const c of treeChecks(tree)) {
    const line = (c.personId ? lines.people.get(c.personId) : c.familyId ? lines.families.get(c.familyId) : 0) ?? 0;
    problems.push({ line, personId: c.personId, message: c.message });
  }
  problems.sort((a, b) => a.line - b.line);
  return { tree, problems };
}

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { toData } from '@/domain/tree';
import type { TreeData } from '@/domain/types';
import { GedcomError, parseGedcom } from '@/gedcom/parse';
import { toTree, type Problem } from '@/gedcom/to-tree';

/** Something wrong with the file, in words the person starting the app can act on. */
export class LoadError extends Error {}

export interface Loaded { data: TreeData; start: string; problems: Problem[]; fileKey: string }

/** Reads the file named by FAMILY_FILE. Called on each request, so a finished build can open any file. */
export async function loadTree(): Promise<Loaded> {
  const given = process.env.FAMILY_FILE;
  if (!given) throw new LoadError('No family file was chosen. Start the app with FAMILY_FILE set to the path of your file.');
  const full = path.resolve(given);
  const name = path.basename(full);
  let text: string;
  try {
    text = await readFile(full, 'utf8');
  } catch {
    throw new LoadError(`The file "${name}" couldn't be opened. Check that it is there and that the path is right.`);
  }
  let parsed;
  try {
    parsed = parseGedcom(text);
  } catch (e) {
    if (e instanceof GedcomError) throw new LoadError(`The file "${name}" couldn't be read. ${e.message}`);
    throw e;
  }
  const { tree, problems } = toTree(parsed);
  if (tree.people.size === 0) throw new LoadError(`The file "${name}" has no people in it.`);
  const first = tree.people.keys().next().value as string;
  const wanted = process.env.FAMILY_START;
  const start = wanted && tree.people.has(wanted) ? wanted : first;
  const fileKey = createHash('sha256').update(full).digest('hex').slice(0, 10);
  return { data: toData(tree), start, problems, fileKey };
}

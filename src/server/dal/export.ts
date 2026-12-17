import type { Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import { storedToTree } from '@/gedcom/derive';
import type { Dialect } from '@/gedcom/node';
import { writeGedcom } from '@/gedcom/write';
import type { ConversionNote } from '@/gedcom/convert';
import { accessFor, type Member } from '../access';
import { storedFor } from '../redact';
import { readSnapshot } from './action';
import { Forbidden, loadStored } from './tree';

export async function exportFor(d: Kysely<Database>, member: Member, version: Dialect, living: 'include' | 'leave-out'):
  Promise<{ fileName: string; text: string; notes: ConversionNote[] }> {
  const stored = await readSnapshot(d, (tx) => loadStored(tx));
  const a = accessFor(member, storedToTree(stored));
  if (!a.can(living === 'include' ? 'export-everything' : 'export-without-living')) throw new Forbidden();
  const { text, notes } = writeGedcom(storedFor(a, stored, living), version);
  const day = new Date().toISOString().slice(0, 10);
  return { fileName: `family-tree-${day}-${version}${living === 'leave-out' ? '-without-living' : ''}.ged`, text, notes };
}

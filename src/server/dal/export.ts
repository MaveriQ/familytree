import type { Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import { storedToTree } from '@/gedcom/derive';
import type { Dialect } from '@/gedcom/node';
import { writeGedcom } from '@/gedcom/write';
import type { ConversionNote } from '@/gedcom/convert';
import { accessFor, type Member } from '../access';
import { storedFor } from '../redact';
import { recordAction, withMemberLock } from './action';
import { assertCan, loadStored } from './tree';

export async function exportFor(d: Kysely<Database>, member: Member, version: Dialect, living: 'include' | 'leave-out', reportOnly = false):
  Promise<{ fileName: string; text: string; notes: ConversionNote[] }> {
  assertCan(member, living === 'include' ? 'export-everything' : 'export-without-living');
  return withMemberLock(d, member, async (tx) => {
    const stored = await loadStored(tx);
    const access = accessFor(member, storedToTree(stored));
    const { text, notes } = writeGedcom(storedFor(access, stored, living), version);
    const day = new Date().toISOString().slice(0, 10);
    const fileName = `family-tree-${day}-${version}${living === 'leave-out' ? '-without-living' : ''}.ged`;
    if (!reportOnly) await recordAction(tx, member.id, {
      kind: 'export', summary: `Exported ${fileName}`, keepEmpty: true,
    }, async () => {});
    return { fileName, text, notes };
  });
}

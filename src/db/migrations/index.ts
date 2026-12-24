import type { Kysely } from 'kysely';
import { Migrator, type Migration } from 'kysely/migration';
import type { Database } from '../schema';
import { migration0001 } from './0001_tree';
import { migration0002 } from './0002_access';

import { migration0003 } from './0003_undo';
import { migration0004 } from './0004_editor_requests';
import { migration0005 } from './0005_information_source';
import { migration0006 } from './0006_home_person';
import { migration0007 } from './0007_approvals';
import { migration0008 } from './0008_tour';

export const migrations: Record<string, Migration> = { '0001_tree': migration0001, '0002_access': migration0002, '0003_undo': migration0003, '0004_editor_requests': migration0004, '0005_information_source': migration0005, '0006_home_person': migration0006, '0007_approvals': migration0007, '0008_tour': migration0008 };

export async function migrate(d: Kysely<Database>): Promise<void> {
  const migrator = new Migrator({ db: d, provider: { getMigrations: async () => migrations } });
  const { error, results } = await migrator.migrateToLatest();
  const failed = results?.find((r) => r.status === 'Error');
  if (error || failed) throw error instanceof Error ? error : new Error(`Migration ${failed?.migrationName} failed`);
}

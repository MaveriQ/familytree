import type { Kysely } from 'kysely';
import { Migrator, type Migration } from 'kysely/migration';
import type { Database } from '../schema';
import { migration0001 } from './0001_tree';

export const migrations: Record<string, Migration> = { '0001_tree': migration0001 };

export async function migrate(d: Kysely<Database>): Promise<void> {
  const migrator = new Migrator({ db: d, provider: { getMigrations: async () => migrations } });
  const { error, results } = await migrator.migrateToLatest();
  const failed = results?.find((r) => r.status === 'Error');
  if (error || failed) throw error instanceof Error ? error : new Error(`Migration ${failed?.migrationName} failed`);
}

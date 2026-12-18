import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const migration0003: Migration = {
  async up(db) {
    await sql`alter table actions add column undo_of bigint unique references actions(id)`.execute(db);
  },
};

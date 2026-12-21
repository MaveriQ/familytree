import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const migration0005: Migration = {
  async up(db) {
    await sql`alter table actions add column information_source varchar(400)`.execute(db);
  },
};

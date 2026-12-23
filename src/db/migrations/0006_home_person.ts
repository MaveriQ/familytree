import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const migration0006: Migration = {
  async up(db) {
    await sql`alter table members add column home_person text`.execute(db);
  },
};

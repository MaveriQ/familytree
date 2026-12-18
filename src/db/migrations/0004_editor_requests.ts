import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const migration0004: Migration = {
  async up(db) {
    await sql`create table editor_requests (
      member_id text not null references members(id),
      request_id uuid not null,
      revision integer not null,
      input_hash text not null,
      person_id text not null,
      action_id bigint references actions(id) on delete set null,
      primary key (member_id, request_id)
    )`.execute(db);
  },
};

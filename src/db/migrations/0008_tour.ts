import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const migration0008: Migration = {
  async up(db) {
    await sql`alter table members add column tour_seen_at timestamptz`.execute(db);
    // Like home_person: having seen the tour is not history.
    await sql`drop trigger members_history_update on members`.execute(db);
    await sql`create trigger members_history_update after update on members for each row
      when ((to_jsonb(old) - 'home_person' - 'tour_seen_at') is distinct from (to_jsonb(new) - 'home_person' - 'tour_seen_at'))
      execute function record_change()`.execute(db);
  },
};

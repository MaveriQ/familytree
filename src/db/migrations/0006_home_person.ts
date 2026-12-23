import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const migration0006: Migration = {
  async up(db) {
    await sql`alter table members add column home_person text`.execute(db);
    // A Home Person is a preference, not history: changing only that column records nothing and needs no action.
    await sql`drop trigger members_history on members`.execute(db);
    await sql`create trigger members_history after insert or delete on members for each row execute function record_change()`.execute(db);
    await sql`create trigger members_history_update after update on members for each row
      when ((to_jsonb(old) - 'home_person') is distinct from (to_jsonb(new) - 'home_person')) execute function record_change()`.execute(db);
  },
};

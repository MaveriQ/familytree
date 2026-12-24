import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const migration0007: Migration = {
  async up(db) {
    await sql`create table change_proposals (
      id bigint generated always as identity primary key,
      member_id text not null references members(id),
      revision integer not null,
      submitted_at timestamptz not null default now(),
      kind text not null,
      summary text not null,
      source text,
      note text,
      undo_of bigint,
      baseline bigint not null,
      patch jsonb not null,
      fingerprint text not null,
      status text not null default 'pending'
        check (status in ('pending','approved','declined','stale')),
      reviewer text references members(id),
      reason text,
      decided_at timestamptz,
      action_id bigint unique references actions(id) on delete set null
    )`.execute(db);
    await sql`create index proposals_status on change_proposals(status, id)`.execute(db);
    await sql`create table contribution_origins (
      path text primary key,
      creator text references members(id),
      changed_at bigint not null
    )`.execute(db);
  },
};

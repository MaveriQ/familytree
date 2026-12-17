import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

export const migration0002: Migration = {
  async up(d: Kysely<unknown>) {
    await sql`alter table members
      add column email text,
      add column status text not null default 'active' check (status in ('invited','active','removed','cancelled')),
      add column clerk_user_id text,
      add column clerk_invitation_id text,
      add column invited_by text references members(id),
      add column invited_at timestamptz,
      add column expires_at timestamptz,
      add column joined_at timestamptz,
      add column removed_at timestamptz,
      add column revision integer not null default 0,
      add column previous_clerk_user_id text`.execute(d);
    // One account is one active member; one address is one open invitation or membership.
    await sql`create unique index members_one_account on members (clerk_user_id) where status = 'active'`.execute(d);
    await sql`create unique index members_one_open_email on members (lower(email)) where status in ('invited','active')`.execute(d);
    // Failed attempts to cancel an invitation at the sign-in provider, kept so they can be tried again. Not family data.
    await sql`create table pending_revocations (clerk_invitation_id text primary key, failed_at timestamptz not null default now())`.execute(d);
    // The two stand-ins from Plan 2 are retired. This runs before the history trigger exists, so it is not an action.
    await sql`update members set status = 'removed', removed_at = now() where id in ('local-editor', 'local-viewer')`.execute(d);
    await sql`create trigger members_history after insert or update or delete on members for each row execute function record_change()`.execute(d);
  },
};

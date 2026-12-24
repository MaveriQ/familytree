import type { ColumnType, Generated } from 'kysely';

/** A column the database fills in when it is left out on insert. */
type Opt<T> = ColumnType<T, T | undefined, T>;
export type MemberStatus = 'invited' | 'active' | 'removed' | 'cancelled';

/** jsonb: read back as parsed JSON, written as a JSON string. */
type Json<T = unknown> = ColumnType<T, string, string>;

export interface Database {
  members: {
    id: string; name: string; role: 'owner' | 'editor' | 'viewer';
    email: Opt<string | null>; status: Opt<MemberStatus>; clerk_user_id: Opt<string | null>; clerk_invitation_id: Opt<string | null>;
    invited_by: Opt<string | null>; invited_at: Opt<Date | null>; expires_at: Opt<Date | null>; joined_at: Opt<Date | null>;
    removed_at: Opt<Date | null>; revision: Opt<number>; previous_clerk_user_id: Opt<string | null>;
    home_person: Opt<string | null>;
    tour_seen_at: Opt<Date | null>;
  };
  pending_revocations: { clerk_invitation_id: string; failed_at: Generated<Date> };
  tree_info: {
    id: number; store_key: string; start_person: string | null;
    header: Json; schema: Json;
  };
  people: { id: string; seq: Generated<number>; placeholder: boolean; units: Json; deleted_at: Date | null };
  families: { id: string; seq: Generated<number>; units: Json; deleted_at: Date | null };
  family_partners: {
    family_id: string; person_id: string; position: number; tag: string;
    on_family: Json; on_person: Json; dialect: string;
  };
  family_children: {
    family_id: string; person_id: string; position: number; link: string; pedi: Json | null;
    on_family: Json; on_person: Json; dialect: string;
  };
  records: { id: string; seq: Generated<number>; tag: string; value: string | null; units: Json; dialect: string; deleted_at: Date | null };
  actions: { id: Generated<number>; member_id: string; at: Generated<Date>; kind: string; summary: string; information_source: Opt<string | null>; import_id: number | null; undo_of: Opt<number | null> };
  changes: {
    id: Generated<number>; action_id: number; table_name: string;
    row_key: ColumnType<Record<string, unknown>, string, string>; before: ColumnType<Record<string, unknown> | null, string | null, string | null>; after: ColumnType<Record<string, unknown> | null, string | null, string | null>;
  };
  change_proposals: {
    id: Generated<number>; member_id: string; revision: number; submitted_at: Generated<Date>;
    kind: string; summary: string; source: string | null; note: string | null; undo_of: number | null; baseline: number;
    patch: Json; fingerprint: string; status: Opt<'pending' | 'approved' | 'declined' | 'stale'>;
    reviewer: Opt<string | null>; reason: Opt<string | null>; decided_at: Opt<Date | null>;
    action_id: Opt<number | null>;
  };
  contribution_origins: { path: string; creator: string | null; changed_at: number };
  editor_requests: {
    member_id: string; request_id: string; revision: number; input_hash: string; person_id: string; action_id: number | null;
  };
  imports: {
    id: Generated<number>; member_id: string; uploaded_at: Generated<Date>; file_name: string;
    bytes: Buffer; sha256: string; version: string; status: 'pending' | 'applied';
    based_on: number; action_id: number | null;
  };
}

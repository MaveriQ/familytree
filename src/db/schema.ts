import type { ColumnType, Generated } from 'kysely';

/** jsonb: read back as parsed JSON, written as a JSON string. */
type Json<T = unknown> = ColumnType<T, string, string>;

export interface Database {
  members: { id: string; name: string; role: 'owner' | 'editor' | 'viewer' };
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
  actions: { id: Generated<number>; member_id: string; at: Generated<Date>; kind: string; summary: string; import_id: number | null };
  changes: {
    id: Generated<number>; action_id: number; table_name: string;
    row_key: ColumnType<Record<string, unknown>, string, string>; before: ColumnType<Record<string, unknown> | null, string | null, string | null>; after: ColumnType<Record<string, unknown> | null, string | null, string | null>;
  };
  imports: {
    id: Generated<number>; member_id: string; uploaded_at: Generated<Date>; file_name: string;
    bytes: Buffer; sha256: string; version: string; status: 'pending' | 'applied';
    based_on: number; action_id: number | null;
  };
}

\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SELECT format(
  'SELECT %L, count(*), encode(sha256(convert_to(coalesce(string_agg(row_hash, '''' ORDER BY row_hash COLLATE "C"), ''''), ''UTF8'')), ''hex'') FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text, ''UTF8'')), ''hex'') AS row_hash FROM public.%I t) hashed',
  table_name, table_name
)
FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name NOT IN ('imports', 'kysely_migration_lock')
ORDER BY table_name COLLATE "C"
\gexec
SELECT 'imports', count(*),
       encode(sha256(convert_to(coalesce(string_agg(
         encode(sha256(convert_to(((to_jsonb(t) - 'bytes') || jsonb_build_object('actual_sha256', encode(sha256(bytes), 'hex')))::text, 'UTF8')), 'hex'),
         '' ORDER BY id), ''), 'UTF8')), 'hex'),
       count(*) FILTER (WHERE sha256 <> encode(sha256(bytes), 'hex')) AS invalid_uploads
FROM imports t;
SELECT CASE WHEN EXISTS (SELECT FROM imports WHERE sha256 <> encode(sha256(bytes), 'hex'))
  THEN 'true' ELSE 'false' END AS invalid
\gset
\if :invalid
  \echo Original GEDCOM checksum mismatch
  SELECT 1 / 0;
\endif
ROLLBACK;

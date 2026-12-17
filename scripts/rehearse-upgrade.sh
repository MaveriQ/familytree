#!/usr/bin/env bash
# Rehearses the Plan 3 upgrade on a COPY of a database, then compares the copy with the original.
# The original is only ever read (pg_dump and read-only snapshots). The copy is dropped at the end, but only if this script created it.
#   SOURCE_DB          database to copy (default: familytree)
#   REHEARSAL_DB_NAME  name for the copy (default: a unique rehearsal_<time>_<number>); an existing database of that name stops the script
#   REHEARSAL_BASE_URL where the database listens (default: postgres://familytree:familytree@127.0.0.1:5433)
set -euo pipefail
cd "$(dirname "$0")/.."

SOURCE_DB="${SOURCE_DB:-familytree}"
TARGET_DB="${REHEARSAL_DB_NAME:-rehearsal_$(date +%s)_$RANDOM}"
BASE_URL="${REHEARSAL_BASE_URL:-postgres://familytree:familytree@127.0.0.1:5433}"
for n in "$SOURCE_DB" "$TARGET_DB"; do
  [[ "$n" =~ ^[a-z0-9_]+$ ]] || { echo "Refusing the database name \"$n\": use lower-case letters, digits and underscores." >&2; exit 1; }
done
[ "$SOURCE_DB" != "$TARGET_DB" ] || { echo "The copy must not be the original." >&2; exit 1; }

psql_in() { docker compose exec -T db psql -U familytree -v ON_ERROR_STOP=1 -tA "$@"; }
exists() { [ "$(psql_in -d postgres -c "select 1 from pg_database where datname = '$1'")" = "1" ]; }

# Nothing is created, changed or dropped until both of these pass.
if exists "$TARGET_DB"; then echo "A database named \"$TARGET_DB\" already exists. Nothing was changed." >&2; exit 1; fi
if ! exists "$SOURCE_DB"; then echo "There is no database named \"$SOURCE_DB\" to copy. Nothing was changed." >&2; exit 1; fi

WORK="$(mktemp -d)"
CREATED=0
cleanup() {
  if [ "$CREATED" = 1 ]; then psql_in -d postgres -c "drop database if exists \"$TARGET_DB\" with (force)" >/dev/null || true; fi
  rm -rf "$WORK"
}
trap cleanup EXIT

psql_in -d postgres -c "create database \"$TARGET_DB\"" >/dev/null
CREATED=1   # from here on, and only from here, this script may drop the copy

TARGET_URL="$BASE_URL/$TARGET_DB"
SOURCE_URL="$BASE_URL/$SOURCE_DB"
snapshot() { npx tsx scripts/rehearsal-snapshot.ts snapshot "$1" > "$2"; }
compare() { npx tsx scripts/rehearsal-snapshot.ts "$1" "$2" "$3"; }

# Copy the original into the copy (the original is only read).
docker compose exec -T db pg_dump -U familytree --no-owner "$SOURCE_DB" | psql_in -q -d "$TARGET_DB" >/dev/null
[ "$(psql_in -d "$TARGET_DB" -c 'select current_database()')" = "$TARGET_DB" ] || { echo "The copy is not where it should be." >&2; exit 1; }

snapshot "$SOURCE_URL" "$WORK/source-before.json"
snapshot "$TARGET_URL" "$WORK/base.json"

# Every command below is given the copy's address explicitly, so none can fall back to .env.local.
DATABASE_URL="$TARGET_URL" npm run --silent db:migrate
snapshot "$TARGET_URL" "$WORK/migrated.json"
compare compare-upgrade "$WORK/base.json" "$WORK/migrated.json"

DATABASE_URL="$TARGET_URL" npm run --silent owner:claim -- --email owner@example.com --name "Test Owner" --confirm >/dev/null
snapshot "$TARGET_URL" "$WORK/claimed.json"
compare compare-claim "$WORK/migrated.json" "$WORK/claimed.json"

snapshot "$SOURCE_URL" "$WORK/source-after.json"
compare compare-source "$WORK/source-before.json" "$WORK/source-after.json"

node -e '
  const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).counts;
  console.log("Rehearsal passed. Counts in the original: " + Object.entries(s).map(([k, v]) => k + " " + v).join(", ") + ".");
' "$WORK/source-before.json"

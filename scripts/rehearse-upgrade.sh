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

# One connection configuration for every step: the same BASE_URL creates, restores, checks, migrates and drops.
ADMIN_URL="$BASE_URL/postgres"
TARGET_URL="$BASE_URL/$TARGET_DB"
SOURCE_URL="$BASE_URL/$SOURCE_DB"
psql_in() { psql -v ON_ERROR_STOP=1 -tA "$@"; }
exists() { [ "$(psql_in "$ADMIN_URL" -c "select 1 from pg_database where datname = '$1'")" = "1" ]; }

# Nothing is created, changed or dropped until both of these pass.
if exists "$TARGET_DB"; then echo "A database named \"$TARGET_DB\" already exists. Nothing was changed." >&2; exit 1; fi
if ! exists "$SOURCE_DB"; then echo "There is no database named \"$SOURCE_DB\" to copy. Nothing was changed." >&2; exit 1; fi

WORK="$(mktemp -d)"
CREATED=0
cleanup() {
  local status=$?
  trap - EXIT
  if [ "$CREATED" = 1 ]; then
    # Never report success if the copy of the family data is still there.
    if ! psql_in "$ADMIN_URL" -c "drop database if exists \"$TARGET_DB\" with (force)" >/dev/null \
       || [ "$(psql_in "$ADMIN_URL" -c "select 1 from pg_database where datname = '$TARGET_DB'")" = "1" ]; then
      echo "The rehearsal could not delete the copy \"$TARGET_DB\". Delete it yourself: drop database \"$TARGET_DB\";" >&2
      status=1
    fi
  fi
  rm -rf "$WORK"
  exit "$status"
}
trap cleanup EXIT

psql_in "$ADMIN_URL" -c "create database \"$TARGET_DB\"" >/dev/null
CREATED=1   # from here on, and only from here, this script may drop the copy

# Prove that the address every later step uses leads to the database just created: a marker made for this run only.
RUN="run-$$-$RANDOM-$(date +%s)"
psql_in "$TARGET_URL" -c "create table rehearsal_marker (run text not null); insert into rehearsal_marker values ('$RUN')" >/dev/null
npx tsx scripts/rehearsal-snapshot.ts marker "$TARGET_URL" "$RUN"
if npx tsx scripts/rehearsal-snapshot.ts marker "$SOURCE_URL" "$RUN" 2>/dev/null; then echo "The original and the copy are the same database. Stopping." >&2; exit 1; fi

snapshot() { npx tsx scripts/rehearsal-snapshot.ts snapshot "$1" > "$2"; }
compare() { npx tsx scripts/rehearsal-snapshot.ts "$1" "$2" "$3"; }

# Copy the original into the copy (the original is only read), and check the copy matches before anything is migrated.
pg_dump --no-owner "$SOURCE_URL" | psql_in -q "$TARGET_URL" >/dev/null
snapshot "$SOURCE_URL" "$WORK/source-before.json"
snapshot "$TARGET_URL" "$WORK/base.json"
compare compare-source "$WORK/source-before.json" "$WORK/base.json"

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

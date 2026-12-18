#!/usr/bin/env bash
# After a restore: give every schema the app uses (public, stripe, ...) and everything in it to
# the app's database user, so nothing is left owned by postgres. Items Postgres won't move
# (e.g. ones an extension owns) are skipped and counted.
set -uo pipefail
cd "$(dirname "$0")"; source ./server.conf
for DB in "$DB_PROD" "$DB_PREVIEW"; do
  sudo -u postgres psql -q -d "$DB" >/tmp/ownerfix.log 2>&1 <<SQL
DO \$\$
DECLARE s text; r record; n int := 0; bad int := 0;
BEGIN
  FOR s IN SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg\_%' AND nspname <> 'information_schema' LOOP
    BEGIN EXECUTE format('ALTER SCHEMA %I OWNER TO $DB_USER', s); EXCEPTION WHEN others THEN bad := bad + 1; END;
    FOR r IN SELECT c.relname, c.relkind FROM pg_class c WHERE c.relnamespace = s::regnamespace AND c.relkind IN ('r','p','v','m','S','f') LOOP
      BEGIN
        EXECUTE format('ALTER %s %I.%I OWNER TO $DB_USER',
          CASE r.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' WHEN 'S' THEN 'SEQUENCE' WHEN 'f' THEN 'FOREIGN TABLE' ELSE 'TABLE' END, s, r.relname);
        n := n + 1;
      EXCEPTION WHEN others THEN bad := bad + 1; END;
    END LOOP;
    FOR r IN SELECT p.oid::regprocedure AS f FROM pg_proc p WHERE p.pronamespace = s::regnamespace LOOP
      BEGIN EXECUTE format('ALTER ROUTINE %s OWNER TO $DB_USER', r.f); EXCEPTION WHEN others THEN bad := bad + 1; END;
    END LOOP;
    FOR r IN SELECT t.typname FROM pg_type t WHERE t.typnamespace = s::regnamespace AND t.typtype IN ('e','d','c') AND NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.reltype = t.oid) LOOP
      BEGIN EXECUTE format('ALTER TYPE %I.%I OWNER TO $DB_USER', s, r.typname); EXCEPTION WHEN others THEN bad := bad + 1; END;
    END LOOP;
  END LOOP;
  RAISE NOTICE 'moved: %, skipped: %', n, bad;
END \$\$;
SQL
  echo "$DB: $(grep -oE 'moved: [0-9]+, skipped: [0-9]+|ERROR.*' /tmp/ownerfix.log | head -1 | cut -c1-150)"
done

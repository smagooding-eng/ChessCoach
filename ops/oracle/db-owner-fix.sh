#!/usr/bin/env bash
# After a restore: give every schema the app uses (public, stripe, ...) and everything in it to
# the app's database user, so nothing is left owned by postgres.
set -euo pipefail
cd "$(dirname "$0")"; source ./server.conf
for DB in "$DB_PROD" "$DB_PREVIEW"; do
  sudo -u postgres psql -v ON_ERROR_STOP=1 -q -d "$DB" <<SQL 2>/dev/null || { echo "$DB: skipped"; continue; }
DO \$\$
DECLARE s text; r record;
BEGIN
  FOR s IN SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg\_%' AND nspname <> 'information_schema' LOOP
    EXECUTE format('ALTER SCHEMA %I OWNER TO $DB_USER', s);
    FOR r IN SELECT c.relname, c.relkind FROM pg_class c WHERE c.relnamespace = s::regnamespace AND c.relkind IN ('r','p','v','m','S','f') LOOP
      EXECUTE format('ALTER %s %I.%I OWNER TO $DB_USER',
        CASE r.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' WHEN 'S' THEN 'SEQUENCE' WHEN 'f' THEN 'FOREIGN TABLE' ELSE 'TABLE' END, s, r.relname);
    END LOOP;
    FOR r IN SELECT p.oid::regprocedure AS f FROM pg_proc p WHERE p.pronamespace = s::regnamespace LOOP
      EXECUTE format('ALTER ROUTINE %s OWNER TO $DB_USER', r.f);
    END LOOP;
    FOR r IN SELECT t.typname FROM pg_type t WHERE t.typnamespace = s::regnamespace AND t.typtype IN ('e','d','c') AND NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.reltype = t.oid) LOOP
      EXECUTE format('ALTER TYPE %I.%I OWNER TO $DB_USER', s, r.typname);
    END LOOP;
  END LOOP;
END \$\$;
SQL
  echo "$DB: owner fixed"
done

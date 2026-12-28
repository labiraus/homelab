-- PostgreSQL 16, psql -X -qAt. Run separately as app, worldbuilder_external
-- and pomerium. Compare private outputs at the same recovery point.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL timezone = 'UTC';
SET LOCAL datestyle = 'ISO, YMD';
SET LOCAL extra_float_digits = 3;
SET LOCAL bytea_output = 'hex';
SET LOCAL row_security = off;
SET LOCAL lock_timeout = '5s';

-- Enumerate every non-system relation, even those owned by another role.
-- Hash definitions and ACLs server-side. Do not export rows or credentials.
WITH inventory AS (
    SELECT c.oid, n.nspname, c.relname, c.relkind, c.relowner::regrole::text AS owner,
           c.relacl, c.relrowsecurity, c.relforcerowsecurity, c.relreplident
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
), objects(kind, item) AS (
    SELECT 'database', to_jsonb(d) FROM (
        SELECT datname, datdba::regrole::text, datacl, datcollate, datctype, datallowconn
        FROM pg_database WHERE datname = current_database()
    ) d
    UNION ALL
    SELECT 'role', to_jsonb(r) FROM (
        SELECT rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin,
               rolreplication, rolconnlimit, rolvaliduntil, rolbypassrls, rolconfig
        FROM pg_roles WHERE rolname !~ '^pg_'
    ) r
    UNION ALL
    SELECT 'membership', to_jsonb(m) - 'oid' FROM pg_auth_members m
    UNION ALL
    SELECT 'default_acl', to_jsonb(d) - 'oid' FROM pg_default_acl d
    UNION ALL
    SELECT 'schema', to_jsonb(n) - 'oid' FROM pg_namespace n
    WHERE nspname !~ '^pg_' AND nspname <> 'information_schema'
    UNION ALL
    SELECT 'relation', to_jsonb(i) - 'oid' FROM inventory i
    UNION ALL
    SELECT 'column', jsonb_build_array(i.nspname, i.relname, a.attnum, a.attname,
           a.atttypid, a.atttypmod, a.attnotnull, a.attidentity, a.attgenerated,
           a.attacl, pg_get_expr(d.adbin, d.adrelid))
    FROM inventory i JOIN pg_attribute a ON a.attrelid = i.oid
    LEFT JOIN pg_attrdef d ON d.adrelid = i.oid AND d.adnum = a.attnum
    WHERE a.attnum > 0 AND NOT a.attisdropped
    UNION ALL
    SELECT 'function', jsonb_build_array(n.nspname, p.proowner, p.proacl, pg_get_functiondef(p.oid))
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND p.prokind IN ('f','p','w')
    UNION ALL
    SELECT 'trigger', jsonb_build_array(t.tgenabled, pg_get_triggerdef(t.oid))
    FROM pg_trigger t JOIN inventory i ON i.oid = t.tgrelid WHERE NOT t.tgisinternal
    UNION ALL
    SELECT 'policy', to_jsonb(p) FROM pg_policies p
    UNION ALL
    SELECT 'constraint', jsonb_build_array(i.nspname, i.relname, c.conname, pg_get_constraintdef(c.oid))
    FROM pg_constraint c JOIN inventory i ON i.oid = c.conrelid
    UNION ALL
    SELECT 'index', to_jsonb(i) FROM pg_indexes i
    WHERE schemaname !~ '^pg_' AND schemaname <> 'information_schema'
    UNION ALL
    SELECT 'sequence', to_jsonb(s)
    FROM pg_sequences s WHERE schemaname !~ '^pg_' AND schemaname <> 'information_schema'
      AND (schemaname = 'worldbuilder') = (current_user = 'worldbuilder_external')
)
SELECT kind, count(*), encode(sha256(convert_to(
    jsonb_agg(item ORDER BY item::text COLLATE "C")::text, 'UTF8')), 'hex')
FROM objects GROUP BY kind ORDER BY kind COLLATE "C";

-- Restrict table scans to the connecting role's scope. Missing SELECT fails.
-- Keep duplicate rows in the ordered digest, including for tables without keys.
SELECT format(
    $query$SELECT %L, count(*), encode(sha256(convert_to(
        coalesce(string_agg(h, '' ORDER BY h COLLATE "C"), ''), 'UTF8')), 'hex')
    FROM (SELECT encode(sha256(convert_to(row_to_json(t)::text, 'UTF8')), 'hex') AS h
          FROM ONLY %I.%I AS t) rows$query$,
    format('table %I.%I', n.nspname, c.relname), n.nspname, c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind IN ('r','m') AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
  AND (n.nspname = 'worldbuilder') = (current_user = 'worldbuilder_external')
ORDER BY n.nspname COLLATE "C", c.relname COLLATE "C"
\gexec
COMMIT;

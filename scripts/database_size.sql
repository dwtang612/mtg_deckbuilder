-- What is using the space in the database? Read-only: it changes nothing.
--   scripts/supabase_psql.sh < scripts/database_size.sql
-- dead_rows are leftovers of updates and refreshes; Postgres reuses their space after a
-- vacuum but keeps the file its size. Row counts are Postgres's own estimates.
BEGIN READ ONLY;

\echo Whole database
SELECT pg_size_pretty(pg_database_size(current_database())) AS total;

\echo By schema (public is ours; the rest is Supabase and Postgres)
SELECT n.nspname AS schema, pg_size_pretty(sum(pg_total_relation_size(c.oid))) AS total
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind IN ('r', 'm') AND n.nspname NOT LIKE 'pg_toast%'
GROUP BY n.nspname ORDER BY sum(pg_total_relation_size(c.oid)) DESC LIMIT 8;

\echo Our tables and views
SELECT c.relname AS name,
       pg_size_pretty(pg_total_relation_size(c.oid)) AS total,
       pg_size_pretty(pg_table_size(c.oid)) AS data,
       pg_size_pretty(pg_indexes_size(c.oid)) AS indexes,
       s.n_live_tup AS live_rows, s.n_dead_tup AS dead_rows,
       greatest(s.last_vacuum, s.last_autovacuum)::timestamp(0) AS last_vacuum
FROM pg_class c LEFT JOIN pg_stat_all_tables s ON s.relid = c.oid
WHERE c.relkind IN ('r', 'm') AND c.relnamespace = 'public'::regnamespace
ORDER BY pg_total_relation_size(c.oid) DESC;

\echo Largest indexes
SELECT i.indexrelid::regclass AS index, i.indrelid::regclass AS on_table,
       pg_size_pretty(pg_relation_size(i.indexrelid)) AS size
FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
WHERE c.relnamespace = 'public'::regnamespace
ORDER BY pg_relation_size(i.indexrelid) DESC LIMIT 15;

COMMIT;

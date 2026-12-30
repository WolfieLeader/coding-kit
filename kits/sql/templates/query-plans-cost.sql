-- The query-cost test: each query the application runs on a large table reads
-- few rows and pages for its largest tenant, with row-level security in the
-- plan, also when the planner's statistics are wrong.
--
-- query-plans.sql asks which index can serve a query, on an empty database.
-- This one runs the query on many small tenants and a large one, where a plan
-- that is good for the average tenant is slow for one, and measures it.
--
-- Copy it into the project's database tests, add the rows and the queries at
-- the end, and run it after the migrations on a test database, as an
-- administrator, naming the application's role:
--
--   PGOPTIONS='-c kit.runtime_role=app' psql -v ON_ERROR_STOP=1 -f query-plans-cost.sql
--
-- It first makes tables like that and queries over each limit, in a block that
-- rolls back, and fails unless the check catches them. A failure raises
-- SQLSTATE KIT01 with the plan; a check that missed what it must catch raises
-- KIT02. PostgreSQL 18 and 19.

-- kit_check_cost runs a query and raises KIT01 when it reads more than max_rows
-- rows, those it throws away and each loop included, or more than max_pages
-- pages of 8 kB, or when a step returns more than max_underestimate times the
-- rows the planner expected, so that the plan around it is a guess. NULL is no
-- limit. It raises KIT01 too when PostgreSQL compiled the query with JIT, which
-- 18 has on by default and 19 off: that can take longer than a short query runs.
-- allow_jit => true passes one that reads a lot, such as a report. The query has
-- values and no $1. It runs as the application's role alone: an administrator's
-- plan has no policy in it.
--
-- EXPLAIN shows no plan of a query inside a PL/pgSQL function, nor its JIT, so
-- give this function the query itself, and set jit = off on a function that runs
-- often: ALTER FUNCTION latest_orders(bigint) SET jit = off.
CREATE FUNCTION pg_temp.kit_check_cost(query text, max_rows bigint DEFAULT 5000, max_pages bigint DEFAULT 10000,
                                       max_underestimate numeric DEFAULT 50, allow_jit boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    plan jsonb;
    rows_read numeric;
    pages bigint;
    underestimate numeric;
    problems text[] := '{}';
BEGIN
    IF current_user <> current_setting('kit.runtime_role') THEN
        RAISE EXCEPTION USING ERRCODE = 'KIT01',
            MESSAGE = format('the query runs as %s, want %s, whose policies are in the plan', current_user, current_setting('kit.runtime_role')),
            HINT = 'SET LOCAL ROLE <role> before the check';
    END IF;

    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) ' || query INTO plan;

    SELECT coalesce(sum((actual + removed) * loops) FILTER (WHERE kind LIKE '%Scan' AND kind NOT IN ('Bitmap Index Scan', 'Subquery Scan', 'CTE Scan')), 0),
           max(actual / greatest(expected, 1))
    INTO rows_read, underestimate
    FROM (
        SELECT node ->> 'Node Type' AS kind, (node -> 'Plan Rows')::numeric AS expected,
               (node -> 'Actual Rows')::numeric AS actual, (node -> 'Actual Loops')::numeric AS loops,
               coalesce((node -> 'Rows Removed by Filter')::numeric, 0)
                   + coalesce((node -> 'Rows Removed by Index Recheck')::numeric, 0) AS removed
        FROM jsonb_path_query(plan, 'strict $.** ? (exists (@."Node Type"))') AS node
    ) AS nodes;
    -- A node counts the pages of the nodes under it.
    pages := coalesce((plan #>> '{0,Plan,Shared Hit Blocks}')::bigint, 0)
           + coalesce((plan #>> '{0,Plan,Shared Read Blocks}')::bigint, 0)
           + coalesce((plan #>> '{0,Plan,Local Hit Blocks}')::bigint, 0)
           + coalesce((plan #>> '{0,Plan,Local Read Blocks}')::bigint, 0)
           + coalesce((plan #>> '{0,Plan,Temp Read Blocks}')::bigint, 0)
           + coalesce((plan #>> '{0,Plan,Temp Written Blocks}')::bigint, 0);

    IF rows_read > max_rows THEN problems := array_append(problems, format('reads %s rows, want at most %s', round(rows_read), max_rows)); END IF;
    IF pages > max_pages THEN problems := array_append(problems, format('reads %s pages, want at most %s', pages, max_pages)); END IF;
    IF underestimate > max_underestimate THEN
        problems := array_append(problems, format('returns %s times the rows the planner expected, want at most %s', round(underestimate), max_underestimate));
    END IF;
    IF NOT allow_jit AND plan #> '{0,JIT}' IS NOT NULL THEN
        problems := array_append(problems, format('compiles %s functions with JIT, want none, or allow_jit => true', plan #>> '{0,JIT,Functions}'));
    END IF;

    IF cardinality(problems) > 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'KIT01',
            MESSAGE = format('%s: %s', query, array_to_string(problems, '; ')), DETAIL = jsonb_pretty(plan);
    END IF;
END
$$;

-- kit_stale_statistics makes the planner believe that each value of a column is
-- on one row, with no list of common values: what it knows of a table that was
-- analyzed while it was small, or of a tenant that grew since. A test that runs
-- right after ANALYZE never sees that. ANALYZE brings the statistics back, and
-- so does a rollback.
CREATE FUNCTION pg_temp.kit_stale_statistics(schema_name text, table_name text, column_name text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    target oid := format('%I.%I', schema_name, table_name)::regclass;
    kind "char";
    part record;
BEGIN
    SELECT relkind INTO kind FROM pg_class WHERE oid = target;
    IF kind = 'p' THEN
        FOR part IN
            WITH RECURSIVE tree AS (
                SELECT c.oid, c.relkind, n.nspname, c.relname
                FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
                WHERE c.oid = target
                UNION ALL
                SELECT c.oid, c.relkind, n.nspname, c.relname
                FROM pg_inherits AS inh
                JOIN tree ON tree.oid = inh.inhparent
                JOIN pg_class AS c ON c.oid = inh.inhrelid
                JOIN pg_namespace AS n ON n.oid = c.relnamespace
            )
            SELECT nspname::text AS nspname, relname::text AS relname, relkind FROM tree
        LOOP
            IF part.relkind = 'p' THEN
                PERFORM pg_clear_attribute_stats(part.nspname, part.relname, column_name, true);
                PERFORM pg_restore_attribute_stats('schemaname', part.nspname, 'relname', part.relname, 'attname', column_name,
                    'inherited', true, 'null_frac', 0::real, 'avg_width', 8, 'n_distinct', -1::real);
            ELSE
                PERFORM pg_clear_attribute_stats(part.nspname, part.relname, column_name, false);
                PERFORM pg_restore_attribute_stats('schemaname', part.nspname, 'relname', part.relname, 'attname', column_name,
                    'inherited', false, 'null_frac', 0::real, 'avg_width', 8, 'n_distinct', -1::real);
            END IF;
        END LOOP;
    ELSE
        PERFORM pg_clear_attribute_stats(schema_name, table_name, column_name, false);
        PERFORM pg_restore_attribute_stats('schemaname', schema_name, 'relname', table_name, 'attname', column_name,
            'inherited', false, 'null_frac', 0::real, 'avg_width', 8, 'n_distinct', -1::real);
    END IF;
END
$$;

-- A table of 2,000 small accounts and one of 50,000 rows, with a policy and an
-- index that serves it: the check passes the query that uses the index, also in
-- stale statistics, and must catch each of the others. The block rolls back. A
-- server built without JIT can't plant a query that uses it, and says so.
DO $$
DECLARE
    runtime_role text := current_setting('kit.runtime_role');
    newest text := 'SELECT id, note FROM kit_planted_cost.orders ORDER BY id DESC LIMIT 20';
    plant text;
    want text;
    has_jit boolean;
BEGIN
    BEGIN
        -- pg_jit_available() is false while jit is off. The other queries run without it.
        SET LOCAL jit = on;
        has_jit := pg_jit_available();
        SET LOCAL jit = off;

        CREATE SCHEMA kit_planted_cost;
        CREATE TABLE kit_planted_cost.orders (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            account_id bigint NOT NULL,
            note text NOT NULL
        );
        CREATE INDEX orders_account_idx ON kit_planted_cost.orders (account_id, id);
        INSERT INTO kit_planted_cost.orders (account_id, note) SELECT 1 + n / 10, 'note ' || n FROM generate_series(0, 19999) AS n;
        INSERT INTO kit_planted_cost.orders (account_id, note) SELECT 1000000, 'note ' || n FROM generate_series(1, 50000) AS n;
        ALTER TABLE kit_planted_cost.orders ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
        CREATE POLICY own_account ON kit_planted_cost.orders
            USING (account_id = (SELECT current_setting('app.kit_planted_account')::bigint));
        EXECUTE format('GRANT USAGE ON SCHEMA kit_planted_cost TO %I', runtime_role);
        EXECUTE format('GRANT SELECT ON kit_planted_cost.orders TO %I', runtime_role);
        ANALYZE kit_planted_cost.orders;
        SET LOCAL app.kit_planted_account = 1000000;

        EXECUTE format('SET LOCAL ROLE %I', runtime_role);
        PERFORM pg_temp.kit_check_cost(newest, 100, 100);
        RESET ROLE;
        PERFORM pg_temp.kit_stale_statistics('kit_planted_cost', 'orders', 'account_id');
        EXECUTE format('SET LOCAL ROLE %I', runtime_role);
        PERFORM pg_temp.kit_check_cost(newest, 100, 100);

        IF has_jit THEN
            SET LOCAL jit = on;
            SET LOCAL jit_above_cost = 0;
            PERFORM pg_temp.kit_check_cost(newest, 100, 100, allow_jit => true);
            SET LOCAL jit = off;
        ELSE
            RAISE WARNING 'this server has no JIT, so no query that uses it was planted';
        END IF;

        FOR plant, want IN VALUES
            -- No index has the note, so it reads every row of the account to throw all but one away.
            (format('SELECT pg_temp.kit_check_cost(%L, 5000, NULL, NULL)', 'SELECT id FROM kit_planted_cost.orders WHERE note = ''note 7'''), 'reads 50000 rows'),
            (format('SELECT pg_temp.kit_check_cost(%L, NULL, 1, NULL)', newest), 'pages, want at most 1'),
            -- In stale statistics the planner expects one row of the 50,000.
            ('SELECT pg_temp.kit_check_cost(''SELECT id FROM kit_planted_cost.orders'', NULL, NULL, 10000)', 'returns 50000 times the rows'),
            (format('RESET ROLE; SELECT pg_temp.kit_check_cost(%L)', newest), 'whose policies are in the plan')
            UNION ALL SELECT format('SET LOCAL jit = on; SET LOCAL jit_above_cost = 0; SELECT pg_temp.kit_check_cost(%L, 100, 100)', newest), 'functions with JIT'
            WHERE has_jit
        LOOP
            BEGIN
                EXECUTE plant;
                RAISE EXCEPTION USING ERRCODE = 'KIT02', MESSAGE = format('kit_check_cost passed: %s', plant);
            EXCEPTION WHEN SQLSTATE 'KIT01' THEN
                IF strpos(SQLERRM, want) = 0 THEN
                    RAISE EXCEPTION USING ERRCODE = 'KIT02', MESSAGE = format('kit_check_cost said "%s", want "%s"', SQLERRM, want);
                END IF;
            END;
        END LOOP;

        RAISE EXCEPTION USING ERRCODE = 'KIT03', MESSAGE = 'roll the planted table back';
    EXCEPTION WHEN SQLSTATE 'KIT03' THEN
        NULL;
    END;
END
$$;

-- The project's rows and queries. Give the large tenant 50,000 rows, set what
-- the policies read, and check each query in fresh statistics and in stale
-- ones:
--
--   BEGIN;
--   INSERT INTO orders (account_id) SELECT 1 + n / 10 FROM generate_series(0, 19999) AS n;
--   INSERT INTO orders (account_id) SELECT 1000000 FROM generate_series(1, 50000);
--   ANALYZE orders;
--   SET LOCAL app.account_id = 1000000;
--   SET LOCAL ROLE app;
--   SELECT pg_temp.kit_check_cost('SELECT id FROM orders ORDER BY id DESC LIMIT 20', max_rows => 100, max_pages => 100);
--   RESET ROLE;
--   SELECT pg_temp.kit_stale_statistics('public', 'orders', 'account_id');
--   SET LOCAL ROLE app;
--   SELECT pg_temp.kit_check_cost('SELECT id FROM orders ORDER BY id DESC LIMIT 20', max_rows => 100, max_pages => 100);
--   ROLLBACK;

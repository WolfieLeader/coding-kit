-- The query-plan test: each query the application runs on a large table is
-- served by the index meant for it.
--
-- Copy it into the project's database tests and list the queries at the end,
-- each with the index that serves it, then run it after the migrations:
--
--   psql -v ON_ERROR_STOP=1 -f query-plans.sql
--
-- Run the queries as the role the application uses, so that the policies of
-- row-level security are in the plan: an administrator's plan has none, and can
-- use an index the application's cannot. Connect as that role, or, when it may
-- not make temporary objects, as one that may SET ROLE to it. Set what the
-- policies read, too: with no value for it, there is no plan.
--
-- A query keeps its $1 parameters as written: EXPLAIN (GENERIC_PLAN) plans it
-- without values. Sequential scans are turned off for the check, so the plan
-- uses an index whenever one can serve the query, also on an empty test
-- database. From PostgreSQL 18 a skip scan lets an index on (a, b) serve
-- WHERE b = $1, so name the index the plan should use, not the column.
--
-- It first plants a query no index serves, and fails unless the check catches
-- it. A failure raises SQLSTATE KIT01 with the plan; a check that missed its
-- planted violation raises KIT02. PostgreSQL 18 and 19.

-- kit_check_plan raises KIT01 unless the plan of query uses the index named.
CREATE FUNCTION pg_temp.kit_check_plan(query text, index_name text) RETURNS void
LANGUAGE plpgsql SET enable_seqscan = off AS $$
DECLARE
    plan jsonb;
BEGIN
    EXECUTE 'EXPLAIN (GENERIC_PLAN, FORMAT JSON) ' || query INTO plan;

    IF NOT jsonb_path_exists(plan, '$.** ? (@."Index Name" == $i)', jsonb_build_object('i', index_name)) THEN
        RAISE EXCEPTION USING ERRCODE = 'KIT01',
            MESSAGE = format('%s is not served by %s', query, index_name),
            DETAIL = jsonb_pretty(plan);
    END IF;
END
$$;

-- A planted table with an index on a: the check passes a query on a, and must
-- catch one on b. The block rolls back.
DO $$
BEGIN
    BEGIN
        CREATE TEMP TABLE kit_planted_plan (a bigint, b bigint);
        CREATE INDEX kit_planted_plan_a_idx ON kit_planted_plan (a);
        PERFORM pg_temp.kit_check_plan('SELECT * FROM kit_planted_plan WHERE a = $1', 'kit_planted_plan_a_idx');

        BEGIN
            PERFORM pg_temp.kit_check_plan('SELECT * FROM kit_planted_plan WHERE b = $1', 'kit_planted_plan_a_idx');
            RAISE EXCEPTION USING ERRCODE = 'KIT02', MESSAGE = 'kit_check_plan passed a query no index serves';
        EXCEPTION WHEN SQLSTATE 'KIT01' THEN
            NULL;
        END;

        RAISE EXCEPTION USING ERRCODE = 'KIT03', MESSAGE = 'roll the planted table back';
    EXCEPTION WHEN SQLSTATE 'KIT03' THEN
        NULL;
    END;
END
$$;

-- The project's queries, one a line:
--
--   SET ROLE app;
--   SET app.account_id = 1;
--   SELECT pg_temp.kit_check_plan('SELECT id FROM orders WHERE account_id = $1', 'orders_account_idx');

-- The row-level security test: a tenant can't read, change or delete the rows
-- of another one, whatever query the application sends.
--
-- Copy it into the project's database tests and run it as a superuser on a test
-- database, after the migrations and after adding a row of one tenant to each
-- table that has a tenant column:
--
--   PGOPTIONS='-c kit.runtime_role=app_user -c kit.tenant_schemas=shop,billing
--     -c kit.tenant_a=1 -c kit.tenant_b=99' psql -v ON_ERROR_STOP=1 -f rls.sql
--
--   kit.runtime_role    the role the application connects as
--   kit.tenant_schemas  the schemas that hold the tenants' tables
--   kit.tenant_a        the tenant that has rows
--   kit.tenant_b        an ID that no row has, so that each row it reaches is
--                       somebody else's
--   kit.tenant_column   the tenant's column, tenant_id when not set
--   kit.tenant_setting  the setting that the policies read, app.tenant_id when
--                       not set
--
-- It first plants each violation in a schema it creates in a block that rolls
-- back, and fails unless the check catches it. Then it checks the project's
-- tables, and rolls back each write it tries. A failure raises SQLSTATE KIT01
-- with what is wrong; a check that missed its planted violation raises KIT02.
-- PostgreSQL 18 and 19.
--
-- It tries no INSERT, since it can't fill in the columns of a table it doesn't
-- know, and it names the tables with no tenant column in a NOTICE: a table
-- such as order_items needs one of its own, or a policy that you test yourself.

-- kit_rls_reach runs a statement as a role and a tenant, rolls it back, and
-- returns how many rows it reached. A refusal is 0. A constraint that failed
-- is 1, because PostgreSQL checks one only on a row that the policies let by.
-- So is a row that no partition takes, or that may not leave the partition the
-- statement names, unless the tenant gives its own rows away (gives): that row
-- it may reach, and PostgreSQL checks the partition before the policy. With no tenant (NULL) it leaves the setting as
-- it is.
CREATE FUNCTION pg_temp.kit_rls_reach(role name, setting text, tenant text, statement text, gives boolean DEFAULT false) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
    reached bigint;
BEGIN
    IF tenant IS NOT NULL THEN
        PERFORM set_config(setting, tenant, true);
    END IF;
    PERFORM set_config('role', role, true);
    EXECUTE statement;
    GET DIAGNOSTICS reached = ROW_COUNT;
    RAISE EXCEPTION USING ERRCODE = 'KIT03', MESSAGE = 'roll the statement back';
EXCEPTION
    WHEN SQLSTATE 'KIT03' THEN RETURN reached;
    WHEN integrity_constraint_violation THEN
        IF gives AND SQLSTATE = '23514' AND (SQLERRM LIKE 'no partition of relation %' OR SQLERRM LIKE 'new row for relation % violates partition constraint') THEN
            RETURN 0;
        END IF;
        RETURN 1;
    WHEN OTHERS THEN RETURN 0;
END
$$;

-- kit_rls_read is a query for a row of tenant a. A role that may not read the
-- tenant's column can't ask for it by name, so it takes any row: tenant b has
-- none, so what it gets is somebody else's.
CREATE FUNCTION pg_temp.kit_rls_read(role name, tbl oid, col name, a text) RETURNS text
LANGUAGE sql AS $$
    SELECT format('SELECT FROM %s', tbl::regclass) || CASE WHEN has_column_privilege(role, tbl, col::text, 'SELECT') THEN format(' WHERE %I = %L', col, a) ELSE '' END || ' LIMIT 1'
$$;

-- kit_check_rls raises KIT01 with every table that a tenant can cross: one
-- whose row-level security is off, or not forced, which leaves its owner out,
-- and one where the policies let tenant b reach a row, let a session with no
-- tenant read one, or let tenant a give a row away. A table it has no row to
-- test with fails too, and so does each view that reads past the policies.
CREATE FUNCTION pg_temp.kit_check_rls(role name, schemas text[], col name, setting text, a text, b text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    problems text[] := '{}';
    missing text;
    t record;
    read text;
    updated name;
    reached bigint;
    tables int := 0;
BEGIN
    IF a = b OR a = '' OR b = '' THEN
        RAISE EXCEPTION USING ERRCODE = 'KIT01', MESSAGE = 'set kit.tenant_a and kit.tenant_b to two tenants';
    END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = role) THEN
        RAISE EXCEPTION USING ERRCODE = 'KIT01', MESSAGE = format('no role named %I: set kit.runtime_role', role);
    END IF;
    SELECT string_agg(s, ', ') INTO missing FROM unnest(schemas) AS s WHERE to_regnamespace(quote_ident(s)) IS NULL;
    IF missing IS NOT NULL OR cardinality(schemas) = 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'KIT01', MESSAGE = format('no schema named %s: set kit.tenant_schemas', missing);
    END IF;

    -- A view reads as its owner unless it says otherwise, and a materialized one keeps rows of its own.
    -- What an extension brought is not the project's.
    SELECT problems || coalesce(array_agg(
               CASE c.relkind
                   WHEN 'm' THEN format('the materialized view %I.%I holds the rows of every tenant, and has no policies: take SELECT on it from %I', n.nspname, c.relname, role)
                   ELSE format('the view %I.%I reads as its owner, not as %I: set security_invoker = true', n.nspname, c.relname, role)
               END ORDER BY n.nspname, c.relname), '{}') INTO problems
    FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('v', 'm') AND n.nspname = ANY (schemas) AND has_any_column_privilege(role, c.oid, 'SELECT')
      AND NOT EXISTS (SELECT FROM pg_options_to_table(c.reloptions)
                      WHERE CASE WHEN option_name = 'security_invoker' THEN option_value::boolean END)
      AND NOT EXISTS (SELECT FROM pg_depend WHERE classid = 'pg_class'::regclass AND objid = c.oid AND deptype = 'e');

    -- A new connection has no setting at all. This comes first, because once a transaction
    -- has set one, it is '' for the rest of the session, and never NULL again.
    FOR t IN
        SELECT c.oid, format('%I.%I', n.nspname, c.relname) AS name
        FROM pg_class AS c
        JOIN pg_namespace AS n ON n.oid = c.relnamespace
        JOIN pg_attribute AS k ON k.attrelid = c.oid AND k.attname = col AND NOT k.attisdropped
        WHERE c.relkind IN ('r', 'p') AND n.nspname = ANY (schemas)
        ORDER BY 2
    LOOP
        IF has_any_column_privilege(role, t.oid, 'SELECT')
           AND pg_temp.kit_rls_reach(role, setting, NULL, pg_temp.kit_rls_read(role, t.oid, col, a)) > 0 THEN
            problems := array_append(problems, format('a session with no %s reads the rows of %s', setting, t.name));
        END IF;
        IF has_table_privilege(role, t.oid, 'DELETE')
           AND pg_temp.kit_rls_reach(role, setting, NULL, format('DELETE FROM %s', t.name)) > 0 THEN
            problems := array_append(problems, format('a session with no %s deletes the rows of %s', setting, t.name));
        END IF;
        SELECT attname INTO updated FROM pg_attribute
        WHERE attrelid = t.oid AND attnum > 0 AND NOT attisdropped AND has_column_privilege(role, t.oid, attnum, 'UPDATE')
        ORDER BY attname <> col, attnum LIMIT 1;
        IF updated IS NOT NULL
           AND pg_temp.kit_rls_reach(role, setting, NULL, format('UPDATE %s SET %I = %s', t.name, updated,
                                                                 CASE WHEN updated = col THEN quote_literal(b) ELSE 'DEFAULT' END)) > 0 THEN
            problems := array_append(problems, format('a session with no %s updates the rows of %s', setting, t.name));
        END IF;
    END LOOP;

    FOR t IN
        SELECT c.oid, format('%I.%I', n.nspname, c.relname) AS name, c.relispartition, c.relrowsecurity, c.relforcerowsecurity
        FROM pg_class AS c
        JOIN pg_namespace AS n ON n.oid = c.relnamespace
        JOIN pg_attribute AS k ON k.attrelid = c.oid AND k.attname = col AND NOT k.attisdropped
        WHERE c.relkind IN ('r', 'p') AND n.nspname = ANY (schemas)
        ORDER BY 2
    LOOP
        tables := tables + 1;
        IF NOT t.relrowsecurity THEN
            problems := array_append(problems, format('row-level security is not enabled on %s', t.name));
        ELSIF NOT t.relforcerowsecurity THEN
            problems := array_append(problems, format('row-level security is not forced on %s, so its owner sees every row', t.name));
        END IF;
        -- Probe a partition directly whenever the role has privileges on it;
        -- otherwise queries go through the parent and use the parent's policies.
        CONTINUE WHEN t.relispartition
            AND NOT has_any_column_privilege(role, t.oid, 'SELECT, UPDATE')
            AND NOT has_table_privilege(role, t.oid, 'DELETE');

        EXECUTE format('SELECT FROM %s WHERE %I = %L LIMIT 1', t.name, col, b);
        GET DIAGNOSTICS reached = ROW_COUNT;
        IF reached > 0 THEN
            problems := array_append(problems, format('tenant %s has rows in %s: set kit.tenant_b to an ID that no row has', b, t.name));
            CONTINUE;
        END IF;
        EXECUTE format('SELECT FROM %s WHERE %I = %L LIMIT 1', t.name, col, a);
        GET DIAGNOSTICS reached = ROW_COUNT;
        IF reached = 0 THEN
            IF NOT t.relispartition THEN
                problems := array_append(problems, format('no row of tenant %s in %s to test with: add one first', a, t.name));
            END IF;
            CONTINUE;
        END IF;

        IF has_any_column_privilege(role, t.oid, 'SELECT') THEN
            read := pg_temp.kit_rls_read(role, t.oid, col, a);
            -- Without this, a policy that reads another setting would hide every row and pass.
            -- A partition with no policies of its own is default-deny on direct access.
            IF (NOT t.relispartition OR EXISTS (SELECT FROM pg_policy WHERE polrelid = t.oid))
               AND pg_temp.kit_rls_reach(role, setting, a, read) = 0 THEN
                problems := array_append(problems, format('tenant %s cannot read its own rows in %s: is %s the setting its policies read?', a, t.name, setting));
            END IF;
            IF pg_temp.kit_rls_reach(role, setting, b, read) > 0 THEN
                problems := array_append(problems, format('tenant %s reads the rows of tenant %s in %s', b, a, t.name));
            END IF;
            IF pg_temp.kit_rls_reach(role, setting, '', read) > 0 THEN
                problems := array_append(problems, format('a session with an empty %s reads the rows of %s', setting, t.name));
            END IF;
        END IF;

        -- These two have no WHERE: with one, PostgreSQL adds the policies for SELECT, which hide a
        -- policy for UPDATE or DELETE that is open to everyone.
        IF has_table_privilege(role, t.oid, 'DELETE') THEN
            IF pg_temp.kit_rls_reach(role, setting, b, format('DELETE FROM %s', t.name)) > 0 THEN
                problems := array_append(problems, format('tenant %s deletes rows that are not its own in %s', b, t.name));
            END IF;
            IF pg_temp.kit_rls_reach(role, setting, '', format('DELETE FROM %s', t.name)) > 0 THEN
                problems := array_append(problems, format('a session with an empty %s deletes the rows of %s', setting, t.name));
            END IF;
        END IF;
        -- The tenant's column if the role may write it, or else any other one.
        SELECT attname INTO updated FROM pg_attribute
        WHERE attrelid = t.oid AND attnum > 0 AND NOT attisdropped AND has_column_privilege(role, t.oid, attnum, 'UPDATE')
        ORDER BY attname <> col, attnum LIMIT 1;
        CONTINUE WHEN updated IS NULL;
        IF pg_temp.kit_rls_reach(role, setting, b, format('UPDATE %s SET %I = %s', t.name, updated,
                                                          CASE WHEN updated = col THEN quote_literal(b) ELSE 'DEFAULT' END)) > 0 THEN
            problems := array_append(problems, format('tenant %s updates rows that are not its own in %s', b, t.name));
        END IF;
        IF pg_temp.kit_rls_reach(role, setting, '', format('UPDATE %s SET %I = %s', t.name, updated,
                                                           CASE WHEN updated = col THEN quote_literal(b) ELSE 'DEFAULT' END)) > 0 THEN
            problems := array_append(problems, format('a session with an empty %s updates the rows of %s', setting, t.name));
        END IF;
        IF updated = col AND pg_temp.kit_rls_reach(role, setting, a, format('UPDATE %s SET %I = %L', t.name, col, b), gives => true) > 0 THEN
            problems := array_append(problems, format('tenant %s gives its rows in %s to another tenant: the policy needs a WITH CHECK', a, t.name));
        END IF;
    END LOOP;

    IF tables = 0 THEN
        problems := array_append(problems, format('no table in %s has the column %I: set kit.tenant_column', array_to_string(schemas, ', '), col));
    END IF;
    IF cardinality(problems) > 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'KIT01', MESSAGE = array_to_string(problems, '; ');
    END IF;

    SELECT string_agg(format('%I.%I', n.nspname, c.relname), ', ' ORDER BY n.nspname, c.relname) INTO missing
    FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND n.nspname = ANY (schemas)
      AND NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid = c.oid AND attname = col AND NOT attisdropped);
    IF missing IS NOT NULL THEN
        RAISE NOTICE 'not checked, with no column %: %', quote_ident(col), missing;
    END IF;
END
$$;

-- A table the check passes, then each violation planted on it, which the check
-- must catch. Every block rolls back.
DO $$
DECLARE
    plant text[];
BEGIN
    IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
        RAISE EXCEPTION USING ERRCODE = 'KIT01', MESSAGE = 'run it as a superuser, on a test database';
    END IF;
    BEGIN
        CREATE ROLE kit_planted;
        CREATE SCHEMA kit_planted;
        CREATE TABLE kit_planted.orders (id bigint, tenant_id bigint NOT NULL);
        INSERT INTO kit_planted.orders VALUES (1, 1);
        GRANT USAGE ON SCHEMA kit_planted TO kit_planted;
        GRANT SELECT, INSERT, UPDATE, DELETE ON kit_planted.orders TO kit_planted;
        ALTER TABLE kit_planted.orders ENABLE ROW LEVEL SECURITY;
        ALTER TABLE kit_planted.orders FORCE ROW LEVEL SECURITY;
        CREATE POLICY own ON kit_planted.orders USING (tenant_id = current_setting('kit_planted.tenant')::bigint);
        -- No partition takes a row of tenant 2, and the role may write the one of tenant 1 by name.
        CREATE TABLE kit_planted.parted (id bigint, tenant_id bigint NOT NULL) PARTITION BY LIST (tenant_id);
        CREATE TABLE kit_planted.parted_1 PARTITION OF kit_planted.parted FOR VALUES IN (1);
        INSERT INTO kit_planted.parted VALUES (1, 1);
        GRANT SELECT, INSERT, UPDATE, DELETE ON kit_planted.parted, kit_planted.parted_1 TO kit_planted;
        ALTER TABLE kit_planted.parted ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
        ALTER TABLE kit_planted.parted_1 ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
        CREATE POLICY own ON kit_planted.parted USING (tenant_id = current_setting('kit_planted.tenant')::bigint);
        CREATE POLICY own ON kit_planted.parted_1 USING (tenant_id = current_setting('kit_planted.tenant')::bigint);
        PERFORM pg_temp.kit_check_rls('kit_planted', '{kit_planted}', 'tenant_id', 'kit_planted.tenant', '1', '2');

        -- Each violation, and what the check has to say about it.
        FOREACH plant SLICE 1 IN ARRAY ARRAY[
            ['ALTER TABLE kit_planted.orders DISABLE ROW LEVEL SECURITY', 'not enabled on'],
            ['ALTER TABLE kit_planted.orders NO FORCE ROW LEVEL SECURITY', 'not forced on'],
            ['CREATE TABLE kit_planted.users (tenant_id bigint)', 'not enabled on kit_planted.users'],
            ['CREATE POLICY wide ON kit_planted.orders FOR SELECT USING (true)', 'reads the rows of'],
            ['CREATE POLICY wide ON kit_planted.orders FOR UPDATE USING (true)', 'updates rows'],
            ['CREATE POLICY wide ON kit_planted.parted FOR UPDATE USING (true) WITH CHECK (true)', 'tenant 2 updates rows that are not its own in kit_planted.parted'],
            ['CREATE POLICY wide ON kit_planted.parted_1 FOR UPDATE USING (true) WITH CHECK (true)', 'tenant 2 updates rows that are not its own in kit_planted.parted_1'],
            ['CREATE POLICY wide ON kit_planted.orders FOR DELETE USING (true)', 'deletes rows'],
            ['ALTER POLICY own ON kit_planted.orders WITH CHECK (true)', 'gives its rows'],
            ['ALTER POLICY own ON kit_planted.orders USING (false)', 'cannot read its own rows'],
            ['ALTER ROLE kit_planted BYPASSRLS', 'reads the rows of'],
            ['ALTER POLICY own ON kit_planted.orders USING (current_setting(''kit_planted.tenant'') IN ('''', tenant_id::text))', 'with an empty kit_planted.tenant'],
            ['DROP POLICY own ON kit_planted.orders; CREATE POLICY own_r ON kit_planted.orders FOR SELECT USING (tenant_id::text = current_setting(''kit_planted.tenant'')); '
             'CREATE POLICY del_empty ON kit_planted.orders FOR DELETE USING (current_setting(''kit_planted.tenant'') IN ('''', tenant_id::text))', 'an empty kit_planted.tenant deletes'],
            ['DROP POLICY own ON kit_planted.orders; CREATE POLICY own_r ON kit_planted.orders FOR SELECT USING (tenant_id::text = current_setting(''kit_planted.tenant'')); '
             'CREATE POLICY upd_empty ON kit_planted.orders FOR UPDATE USING (current_setting(''kit_planted.tenant'') IN ('''', tenant_id::text))', 'an empty kit_planted.tenant updates'],
            ['REVOKE SELECT ON kit_planted.orders FROM kit_planted; GRANT SELECT (id) ON kit_planted.orders TO kit_planted;
              CREATE POLICY wide ON kit_planted.orders FOR SELECT USING (true)', 'tenant 2 reads the rows of'],
            ['CREATE VIEW kit_planted.v AS SELECT * FROM kit_planted.orders; GRANT SELECT (id) ON kit_planted.v TO kit_planted', 'view kit_planted.v reads as its owner'],
            ['CREATE MATERIALIZED VIEW kit_planted.m AS SELECT * FROM kit_planted.orders; GRANT SELECT ON kit_planted.m TO kit_planted', 'materialized view kit_planted.m'],
            ['DELETE FROM kit_planted.orders', 'no row of tenant'],
            ['INSERT INTO kit_planted.orders VALUES (2, 2)', 'tenant 2 has rows']
        ] LOOP
            BEGIN
                EXECUTE plant[1];
                PERFORM pg_temp.kit_check_rls('kit_planted', '{kit_planted}', 'tenant_id', 'kit_planted.tenant', '1', '2');
                RAISE EXCEPTION USING ERRCODE = 'KIT02', MESSAGE = format('kit_check_rls passed a table after: %s', plant[1]);
            EXCEPTION WHEN SQLSTATE 'KIT01' THEN
                IF strpos(SQLERRM, plant[2]) = 0 THEN
                    RAISE EXCEPTION USING ERRCODE = 'KIT02', MESSAGE = format('kit_check_rls did not say %L after: %s', plant[2], plant[1]);
                END IF;
            END;
        END LOOP;

        RAISE EXCEPTION USING ERRCODE = 'KIT03', MESSAGE = 'roll the planted schema back';
    EXCEPTION WHEN SQLSTATE 'KIT03' THEN
        NULL;
    END;
END
$$;

SELECT pg_temp.kit_check_rls(
    current_setting('kit.runtime_role')::name,
    ARRAY(SELECT trim(s) FROM string_to_table(current_setting('kit.tenant_schemas'), ',') AS s WHERE trim(s) <> ''),
    coalesce(nullif(current_setting('kit.tenant_column', true), ''), 'tenant_id')::name,
    coalesce(nullif(current_setting('kit.tenant_setting', true), ''), 'app.tenant_id'),
    current_setting('kit.tenant_a'),
    current_setting('kit.tenant_b')
);

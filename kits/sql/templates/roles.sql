-- The role posture test: the role the application connects as can read and
-- write its rows, and nothing more, and no function, view or constraint in the
-- database gives it, or anyone, a way around that.
--
-- Copy it into the project's database tests and run it after the migrations,
-- naming the application's role:
--
--   PGOPTIONS='-c kit.runtime_role=app' psql -v ON_ERROR_STOP=1 -f roles.sql
--
-- To also hold that every table of a schema has row-level security enabled and
-- forced, and that no policy lets the role change every row, name the schemas.
-- Keep the migrations' own table in another one:
--
--   PGOPTIONS='-c kit.runtime_role=app -c kit.rls_schemas=shop,billing' psql ...
--
-- In CI run it as a superuser. It first plants each violation in a block that
-- rolls back, and fails unless the check catches it. Then it checks the role
-- and the database. On a live database any role that may make temporary objects
-- runs it, such as the one the migrations use: a WARNING names the violations
-- that role may not plant, and a NOTICE says when it may not read passwords.
--
-- A failure raises SQLSTATE KIT01 with what is wrong; a check that missed its
-- planted violation raises KIT02. PostgreSQL 18 and 19.

-- kit_role_problems names every way a role can do more than read and write
-- rows: an attribute that bypasses privileges or row security, its own or of a
-- role it can SET ROLE to, a predefined role that reads or writes every table
-- or the server's files, an object it owns or could take over, a privilege on a
-- table beyond its rows, CREATE on a schema or the database, an MD5 password,
-- which PostgreSQL 18 deprecates, or no TimeZone, statement_timeout or
-- idle_in_transaction_session_timeout of its own. The SET clauses put back what
-- it changes to read those three.
CREATE FUNCTION pg_temp.kit_role_problems(name text) RETURNS text[] LANGUAGE plpgsql
    SET TimeZone FROM CURRENT SET statement_timeout FROM CURRENT SET idle_in_transaction_session_timeout FROM CURRENT
AS $$
DECLARE
    r pg_roles;
    problems text[] := '{}';
    hits text;
    item text;
    value text;
BEGIN
    SELECT * INTO r FROM pg_roles WHERE rolname = name;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'KIT01', MESSAGE = format('no role named %L: set kit.runtime_role', name);
    END IF;

    -- A superuser may do all of the rest.
    IF r.rolsuper THEN RETURN ARRAY['SUPERUSER']; END IF;
    IF r.rolbypassrls THEN problems := array_append(problems, 'BYPASSRLS'); END IF;
    IF r.rolcreaterole THEN problems := array_append(problems, 'CREATEROLE'); END IF;
    IF r.rolcreatedb THEN problems := array_append(problems, 'CREATEDB'); END IF;
    IF r.rolreplication THEN problems := array_append(problems, 'REPLICATION'); END IF;
    -- A role inherits no attribute, but SET ROLE takes them all.
    SELECT string_agg(quote_ident(m.rolname), ', ' ORDER BY m.rolname) INTO hits
    FROM pg_roles AS m
    WHERE (m.rolsuper OR m.rolbypassrls OR m.rolcreaterole OR m.rolcreatedb OR m.rolreplication)
      AND m.oid <> r.oid AND pg_has_role(r.oid, m.oid, 'MEMBER');
    IF hits IS NOT NULL THEN problems := array_append(problems, ('member of a privileged role: ' || hits)); END IF;

    -- pg_roles shows no password, and few roles but a superuser may read pg_authid.
    IF has_table_privilege('pg_catalog.pg_authid', 'SELECT') THEN
        IF (SELECT a.rolpassword LIKE 'md5%' FROM pg_authid AS a WHERE a.oid = r.oid) THEN
            problems := array_append(problems, 'an MD5 password: set one with SCRAM');
        END IF;
    END IF;

    SELECT string_agg(p, ', ' ORDER BY p) INTO hits
    FROM unnest(ARRAY['pg_read_all_data', 'pg_write_all_data', 'pg_read_server_files',
                      'pg_write_server_files', 'pg_execute_server_program', 'pg_maintain',
                      'pg_read_all_stats', 'pg_monitor', 'pg_create_subscription',
                      'pg_signal_backend', 'pg_checkpoint']) AS p
    WHERE pg_has_role(r.oid, p::regrole, 'MEMBER');
    IF hits IS NOT NULL THEN problems := array_append(problems, ('member of ' || hits)); END IF;

    -- Every kind of object, here and shared, but a large object, which is data, and a session's temporary ones.
    SELECT string_agg(o.type || ' ' || o.identity, ', ' ORDER BY o.type, o.identity) INTO hits
    FROM pg_shdepend AS d, pg_identify_object(d.classid, d.objid, d.objsubid) AS o
    WHERE d.refclassid = 'pg_authid'::regclass AND d.deptype = 'o'
      AND d.dbid IN (0, (SELECT oid FROM pg_database WHERE datname = current_database()))
      AND d.classid <> 'pg_largeobject'::regclass
      AND (o.schema IS NULL OR (o.schema <> 'pg_temp' AND o.schema NOT LIKE 'pg\_temp\_%'))
      AND pg_has_role(r.oid, d.refobjid, 'MEMBER');
    IF hits IS NOT NULL THEN problems := array_append(problems, ('owns, or is a member of the owner of, ' || hits)); END IF;

    -- What GRANT ALL gives beyond the rows, directly or through any role it can SET ROLE to,
    -- at once or after it grants itself that, which ADMIN OPTION allows.
    FOREACH item IN ARRAY ARRAY['TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'] LOOP
        SELECT string_agg(format('%I.%I', n.nspname, c.relname), ', ' ORDER BY 1) INTO hits
        FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
        WHERE c.relkind IN ('r', 'p')
          AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg\_%'
          AND EXISTS (SELECT FROM pg_roles AS m WHERE pg_has_role(r.oid, m.oid, 'SET, SET WITH ADMIN OPTION') AND has_table_privilege(m.oid, c.oid, item));
        IF hits IS NOT NULL THEN problems := array_append(problems, format('%s on %s', item, hits)); END IF;
    END LOOP;

    SELECT string_agg(quote_ident(n.nspname), ', ' ORDER BY 1) INTO hits
    FROM pg_namespace AS n
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg\_%'
      AND EXISTS (SELECT FROM pg_roles AS m WHERE pg_has_role(r.oid, m.oid, 'SET, SET WITH ADMIN OPTION') AND has_schema_privilege(m.oid, n.oid, 'CREATE'));
    IF hits IS NOT NULL THEN problems := array_append(problems, ('CREATE on schema ' || hits)); END IF;

    IF EXISTS (SELECT FROM pg_roles AS m WHERE pg_has_role(r.oid, m.oid, 'SET, SET WITH ADMIN OPTION') AND has_database_privilege(m.oid, current_database(), 'CREATE')) THEN
        problems := array_append(problems, 'CREATE on the database');
    END IF;

    FOREACH item IN ARRAY ARRAY['TimeZone', 'statement_timeout', 'idle_in_transaction_session_timeout'] LOOP
        -- What the role gets here: its setting for this database wins over its setting for all of them.
        SELECT substr(c, strpos(c, '=') + 1) INTO value
        FROM pg_db_role_setting AS s, unnest(s.setconfig) AS c
        WHERE s.setrole = r.oid AND s.setdatabase IN (0, (SELECT oid FROM pg_database WHERE datname = current_database()))
          AND lower(split_part(c, '=', 1)) = lower(item)
        ORDER BY s.setdatabase = 0
        LIMIT 1;
        -- PostgreSQL reads the value, so that every way to write no timeout counts: 0.0s, 0x0, or 400us, which it rounds.
        IF value IS NULL OR set_config(item, value, true) = '0' THEN
            problems := array_append(problems, format('no %s of its own: ALTER ROLE %I IN DATABASE %I SET %s = ...',
                                                      item, name, current_database(), item));
        END IF;
    END LOOP;

    RETURN problems;
END
$$;

-- kit_database_problems names what gives any role a way around privileges or
-- row security, outside the system schemas and the objects of extensions: a
-- SECURITY DEFINER function that finds its names through the caller's
-- search_path, or that PUBLIC may call, as it may each new one until a REVOKE;
-- a view that reads as its owner, a materialized view, which has no row
-- security, and a rule, which changes what a statement does; a constraint that
-- old rows may break; and, in the schemas named, a table without row security
-- that binds its owner too, or a policy that opens every row, for more than
-- reading, to PUBLIC, to the runtime role or to a role it is a member of.
CREATE FUNCTION pg_temp.kit_database_problems(runtime_role text, rls_schemas text[]) RETURNS text[] LANGUAGE plpgsql AS $$
DECLARE
    problems text[] := '{}';
    problem text;
    schema_name text;
BEGIN
    FOR problem IN
        WITH ours AS (
            SELECT oid, nspname FROM pg_namespace
            WHERE nspname NOT IN ('pg_catalog', 'information_schema') AND nspname NOT LIKE 'pg\_%'
        ),
        extension_objects AS (
            SELECT classid, objid FROM pg_depend WHERE deptype = 'e'
        ),
        definers AS (
            SELECT p.oid, p.proconfig, (pg_identify_object('pg_proc'::regclass, p.oid, 0)).identity AS name
            FROM pg_proc AS p JOIN ours ON ours.oid = p.pronamespace
            WHERE p.prosecdef AND ('pg_proc'::regclass, p.oid) NOT IN (SELECT classid, objid FROM extension_objects)
        ),
        relations AS (
            SELECT c.oid, c.relkind, c.reloptions, format('%I.%I', ours.nspname, c.relname) AS name
            FROM pg_class AS c JOIN ours ON ours.oid = c.relnamespace
            WHERE ('pg_class'::regclass, c.oid) NOT IN (SELECT classid, objid FROM extension_objects)
        ),
        hits (kind, name) AS (
            SELECT 'SECURITY DEFINER with no fixed search_path', name FROM definers
            WHERE NOT EXISTS (
                SELECT FROM unnest(proconfig) AS setting
                WHERE setting IN ('search_path=', 'search_path=""')
                   OR (setting ~ '^search_path=.+,\s*pg_temp$' AND setting !~ '^search_path=(.*,)?\s*pg_temp\s*,')
            )
            UNION ALL
            SELECT 'SECURITY DEFINER that PUBLIC may call', name FROM definers
            WHERE has_function_privilege('public', oid, 'EXECUTE')
            UNION ALL
            SELECT 'views without security_invoker', name FROM relations
            WHERE relkind = 'v' AND NOT EXISTS (
                SELECT FROM pg_options_to_table(reloptions) WHERE option_name = 'security_invoker' AND option_value::boolean)
            UNION ALL
            SELECT 'materialized views', name FROM relations WHERE relkind = 'm'
            UNION ALL
            SELECT 'rules', format('%I on %s', w.rulename, relations.name)
            FROM pg_rewrite AS w JOIN relations ON relations.oid = w.ev_class
            WHERE w.rulename <> '_RETURN'
            UNION ALL
            -- PostgreSQL never validates a constraint that is NOT ENFORCED.
            SELECT 'constraints left NOT VALID', format('%I on %s', k.conname, relations.name)
            FROM pg_constraint AS k JOIN relations ON relations.oid = k.conrelid
            WHERE NOT k.convalidated AND k.conenforced
            UNION ALL
            SELECT 'constraints left NOT VALID', format('%I on %s', k.conname, (pg_identify_object('pg_type'::regclass, t.oid, 0)).identity)
            FROM pg_constraint AS k
            JOIN pg_type AS t ON t.oid = k.contypid
            JOIN ours ON ours.oid = t.typnamespace
            WHERE NOT k.convalidated AND k.conenforced
              AND ('pg_type'::regclass, t.oid) NOT IN (SELECT classid, objid FROM extension_objects)
        )
        SELECT format('%s: %s', kind, string_agg(name, ', ' ORDER BY name)) FROM hits GROUP BY kind ORDER BY kind
    LOOP
        problems := array_append(problems, problem);
    END LOOP;

    FOREACH schema_name IN ARRAY rls_schemas LOOP
        IF to_regnamespace(quote_ident(schema_name)) IS NULL THEN
            problems := array_append(problems, format('no schema named %I: set kit.rls_schemas', schema_name));
        END IF;
    END LOOP;

    SELECT string_agg(format('%I.%I', n.nspname, c.relname), ', ' ORDER BY 1) INTO problem
    FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = ANY (rls_schemas) AND c.relkind IN ('r', 'p') AND NOT (c.relrowsecurity AND c.relforcerowsecurity)
      AND NOT EXISTS (SELECT FROM pg_depend AS d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e');
    IF problem IS NOT NULL THEN
        problems := array_append(problems, ('tables without ENABLE and FORCE ROW LEVEL SECURITY: ' || problem));
    END IF;

    -- PostgreSQL joins permissive policies with OR, so one that is true undoes the others. In polroles, 0 is PUBLIC.
    SELECT string_agg(format('%I on %I.%I', p.polname, n.nspname, c.relname), ', ' ORDER BY 1) INTO problem
    FROM pg_policy AS p JOIN pg_class AS c ON c.oid = p.polrelid JOIN pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = ANY (rls_schemas) AND p.polpermissive AND p.polcmd <> 'r'
      AND 'true' IN (pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid))
      AND EXISTS (SELECT FROM unnest(p.polroles) AS r WHERE r = 0 OR pg_has_role(to_regrole(quote_ident(runtime_role)), r, 'MEMBER'));
    IF problem IS NOT NULL THEN
        problems := array_append(problems, ('policies that open every row for more than reading: ' || problem));
    END IF;

    RETURN problems;
END
$$;

-- Each violation, planted on a new role that the check passes or in a schema of
-- its own, with what the check must say of it. Every block rolls back.
DO $$
DECLARE
    plant text;
    want text;
    possible boolean;
    found text;
    skipped text[] := '{}';
    -- No plant may be left out for a superuser, who may run them all.
    may_skip boolean := NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user);
BEGIN
    BEGIN
        BEGIN
            CREATE ROLE kit_planted_readers;
            CREATE ROLE kit_planted LOGIN IN ROLE kit_planted_readers;
            ALTER ROLE kit_planted SET TimeZone = 'UTC';
            ALTER ROLE kit_planted SET statement_timeout = '5s';
            ALTER ROLE kit_planted SET idle_in_transaction_session_timeout = '10s';
        EXCEPTION WHEN insufficient_privilege THEN
            IF NOT may_skip THEN RAISE; END IF;
        END;

        IF to_regrole('kit_planted') IS NOT NULL THEN
            found := array_to_string(pg_temp.kit_role_problems('kit_planted'), '; ');
            IF found <> '' THEN
                RAISE EXCEPTION USING ERRCODE = 'KIT01', MESSAGE = 'every new role has: ' || found;
            END IF;
        END IF;

        FOR plant, want, possible IN VALUES
            ('ALTER ROLE kit_planted SUPERUSER', 'SUPERUSER', true),
            ('ALTER ROLE kit_planted BYPASSRLS', 'BYPASSRLS', true),
            ('ALTER ROLE kit_planted CREATEROLE', 'CREATEROLE', true),
            ('ALTER ROLE kit_planted CREATEDB', 'CREATEDB', true),
            ('ALTER ROLE kit_planted REPLICATION', 'REPLICATION', true),
            ('ALTER ROLE kit_planted PASSWORD ''md5' || md5('secret' || 'kit_planted') || '''', 'an MD5 password',
             has_table_privilege('pg_catalog.pg_authid', 'SELECT')),
            ('GRANT pg_write_all_data TO kit_planted', 'member of pg_write_all_data', true),
            ('GRANT pg_read_server_files TO kit_planted', 'member of pg_read_server_files', true),
            ('GRANT pg_monitor TO kit_planted', 'member of pg_monitor', true),
            ('CREATE ROLE kit_planted_group SUPERUSER; GRANT kit_planted_group TO kit_planted', 'privileged role: kit_planted_group', true),
            ('CREATE ROLE kit_planted_group BYPASSRLS; GRANT kit_planted_group TO kit_planted', 'privileged role: kit_planted_group', true),
            ('CREATE ROLE kit_planted_group CREATEROLE; GRANT kit_planted_group TO kit_planted', 'privileged role: kit_planted_group', true),
            ('CREATE SCHEMA kit_planted_in CREATE TABLE owned (id bigint); ALTER TABLE kit_planted_in.owned OWNER TO kit_planted',
             'the owner of, table kit_planted_in.owned', true),
            ('CREATE SCHEMA kit_planted_in; CREATE TYPE kit_planted_in.owned AS ENUM (); ALTER TYPE kit_planted_in.owned OWNER TO kit_planted_readers',
             'the owner of, type kit_planted_in.owned', true),
            ('CREATE SCHEMA kit_planted_in CREATE TABLE rows (id bigint) GRANT TRUNCATE ON rows TO kit_planted',
             'TRUNCATE on kit_planted_in.rows', true),
            ('CREATE SCHEMA kit_planted_in CREATE TABLE rows (id bigint); CREATE ROLE kit_planted_sneaky; '
             'GRANT TRUNCATE ON kit_planted_in.rows TO kit_planted_sneaky; GRANT kit_planted_sneaky TO kit_planted WITH INHERIT FALSE, SET TRUE',
             'TRUNCATE on kit_planted_in.rows', true),
            ('CREATE SCHEMA kit_planted_in CREATE TABLE rows (id bigint) GRANT REFERENCES ON rows TO kit_planted',
             'REFERENCES on kit_planted_in.rows', true),
            ('CREATE SCHEMA kit_planted_in CREATE TABLE rows (id bigint) GRANT TRIGGER ON rows TO kit_planted_readers',
             'TRIGGER on kit_planted_in.rows', true),
            ('CREATE SCHEMA kit_planted_in CREATE TABLE rows (id bigint) GRANT MAINTAIN ON rows TO PUBLIC',
             'MAINTAIN on kit_planted_in.rows', true),
            ('CREATE SCHEMA kit_planted_in; GRANT CREATE ON SCHEMA kit_planted_in TO kit_planted', 'CREATE on schema kit_planted_in', true),
            -- With no right to grant it, GRANT warns and passes.
            (format('GRANT CREATE ON DATABASE %I TO kit_planted', current_database()), 'CREATE on the database',
             has_database_privilege(current_database(), 'CREATE WITH GRANT OPTION')),
            ('ALTER ROLE kit_planted RESET statement_timeout', 'no statement_timeout', true),
            ('ALTER ROLE kit_planted SET idle_in_transaction_session_timeout = 0', 'no idle_in_transaction_session_timeout', true),
            ('ALTER ROLE kit_planted SET statement_timeout = ''0ms''', 'no statement_timeout', true),
            ('ALTER ROLE kit_planted SET statement_timeout = ''0.0s''', 'no statement_timeout', true),
            ('ALTER ROLE kit_planted SET statement_timeout = ''400us''', 'no statement_timeout', true),
            (format('ALTER ROLE kit_planted IN DATABASE %I SET statement_timeout = 0', current_database()), 'no statement_timeout', true),
            ('CREATE SCHEMA kit_planted_in; CREATE FUNCTION kit_planted_in.pathless() RETURNS int LANGUAGE sql SECURITY DEFINER AS ''SELECT 1''; '
             'REVOKE ALL ON FUNCTION kit_planted_in.pathless() FROM PUBLIC', 'no fixed search_path: kit_planted_in.pathless()', true),
            ('CREATE SCHEMA kit_planted_in; CREATE FUNCTION kit_planted_in.tempfirst() RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = pg_temp, kit_planted_in AS ''SELECT 1''; '
             'REVOKE ALL ON FUNCTION kit_planted_in.tempfirst() FROM PUBLIC', 'no fixed search_path: kit_planted_in.tempfirst()', true),
            ('CREATE SCHEMA kit_planted_in; CREATE FUNCTION kit_planted_in.open() RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = '''' AS ''SELECT 1''',
             'PUBLIC may call: kit_planted_in.open()', true),
            ('CREATE SCHEMA kit_planted_in CREATE VIEW plain AS SELECT 1 AS n', 'views without security_invoker: kit_planted_in.plain', true),
            ('CREATE SCHEMA kit_planted_in; CREATE MATERIALIZED VIEW kit_planted_in.copy AS SELECT 1 AS n', 'materialized views: kit_planted_in.copy', true),
            ('CREATE SCHEMA kit_planted_in CREATE TABLE rows (id bigint); CREATE RULE keep AS ON DELETE TO kit_planted_in.rows DO INSTEAD NOTHING',
             'rules: keep on kit_planted_in.rows', true),
            ('CREATE SCHEMA kit_planted_in CREATE TABLE rows (id bigint); ALTER TABLE kit_planted_in.rows ADD CONSTRAINT later CHECK (id > 0) NOT VALID',
             'constraints left NOT VALID: later on kit_planted_in.rows', true),
            ('CREATE SCHEMA kit_planted_in; CREATE DOMAIN kit_planted_in.pos AS int; ALTER DOMAIN kit_planted_in.pos ADD CONSTRAINT later CHECK (VALUE > 0) NOT VALID',
             'constraints left NOT VALID: later on kit_planted_in.pos', true),
            ('CREATE SCHEMA kit_planted_in CREATE TABLE rows (id bigint); ALTER TABLE kit_planted_in.rows ENABLE ROW LEVEL SECURITY',
             'ROW LEVEL SECURITY: kit_planted_in.rows', true),
            ('CREATE SCHEMA kit_planted_in CREATE TABLE rows (id bigint); ALTER TABLE kit_planted_in.rows FORCE ROW LEVEL SECURITY',
             'ROW LEVEL SECURITY: kit_planted_in.rows', true),
            ('CREATE SCHEMA kit_planted_in CREATE TABLE rows (id bigint); CREATE POLICY every_row ON kit_planted_in.rows USING (true)',
             'policies that open every row for more than reading: every_row on kit_planted_in.rows', true),
            ('CREATE SCHEMA kit_planted_in CREATE TABLE rows (id bigint); CREATE POLICY any_row ON kit_planted_in.rows FOR INSERT TO kit_planted WITH CHECK (true)',
             'policies that open every row for more than reading: any_row on kit_planted_in.rows', true),
            ('CREATE SCHEMA kit_planted_in CREATE TABLE rows (id bigint); '
             'CREATE POLICY any_change ON kit_planted_in.rows FOR UPDATE TO kit_planted_readers USING (id = 1) WITH CHECK (true)',
             'policies that open every row for more than reading: any_change on kit_planted_in.rows', true),
            ('SELECT 1', 'no schema named kit_planted_in', true)
        LOOP
            IF NOT possible THEN
                skipped := array_append(skipped, plant);
                CONTINUE;
            END IF;

            BEGIN
                BEGIN
                    EXECUTE plant;
                -- Without the role it could not make, a plant finds no object to change.
                EXCEPTION WHEN insufficient_privilege OR undefined_object THEN
                    IF NOT may_skip THEN RAISE; END IF;
                    skipped := array_append(skipped, plant);
                    CONTINUE;
                END;

                found := array_to_string(pg_temp.kit_database_problems('kit_planted', ARRAY['kit_planted_in'])
                    || CASE WHEN to_regrole('kit_planted') IS NULL THEN '{}' ELSE pg_temp.kit_role_problems('kit_planted') END, '; ');
                -- The database may hold problems of its own, listed by name beside the planted one.
                IF NOT EXISTS (
                    SELECT FROM regexp_split_to_table(found, '; ') AS problem
                    WHERE strpos(problem, split_part(want, ': ', 1)) > 0 AND strpos(problem, split_part(want, ': ', 2)) > 0
                ) THEN
                    RAISE EXCEPTION USING ERRCODE = 'KIT02', MESSAGE = format('no check said "%s" after: %s', want, plant), DETAIL = found;
                END IF;
                RAISE EXCEPTION USING ERRCODE = 'KIT03', MESSAGE = 'roll the plant back';
            EXCEPTION WHEN SQLSTATE 'KIT03' THEN
                NULL;
            END;
        END LOOP;

        RAISE EXCEPTION USING ERRCODE = 'KIT03', MESSAGE = 'roll the planted role back';
    EXCEPTION WHEN SQLSTATE 'KIT03' THEN
        NULL;
    END;

    IF cardinality(skipped) > 0 THEN
        RAISE WARNING USING MESSAGE = format('%s of the violations were not planted, which %I may not do; run this as a superuser in CI',
                                             cardinality(skipped), current_user),
            DETAIL = array_to_string(skipped, E'\n');
    END IF;
END
$$;

DO $$
DECLARE
    name text := current_setting('kit.runtime_role');
    role_problems text[] := pg_temp.kit_role_problems(name);
    problems text[] := pg_temp.kit_database_problems(
        name, ARRAY(SELECT trim(s) FROM string_to_table(current_setting('kit.rls_schemas', true), ',') AS s WHERE trim(s) <> ''));
BEGIN
    IF NOT has_table_privilege('pg_catalog.pg_authid', 'SELECT') THEN
        RAISE NOTICE 'the password of % was not checked for MD5: % may not read pg_authid', name, current_user;
    END IF;

    IF cardinality(role_problems) > 0 THEN
        problems := array_prepend(format('role %I: %s', name, array_to_string(role_problems, '; ')), problems);
    END IF;
    IF cardinality(problems) > 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'KIT01', MESSAGE = array_to_string(problems, '; ');
    END IF;
END
$$;

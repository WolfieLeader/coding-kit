-- The role posture test: the role the application connects as can read and
-- write its rows, and nothing more.
--
-- Copy it into the project's database tests and run it after the migrations,
-- as an administrator (it reads pg_authid), naming the application's role:
--
--   PGOPTIONS='-c kit.runtime_role=app' psql -v ON_ERROR_STOP=1 -f roles.sql
--
-- It first plants each violation on a role it creates in a block that rolls
-- back, and fails unless the check catches it. Then it checks the role. A
-- failure raises SQLSTATE KIT01 with what is wrong; a check that missed its
-- planted violation raises KIT02. PostgreSQL 18 and 19.

-- kit_check_role raises KIT01 with every way a role can do more than read and
-- write rows: an attribute that bypasses privileges or row security, its own
-- or of a role it can SET ROLE to, a predefined role that reads or writes every
-- table or the server's files, a table it owns or could take over, TRUNCATE,
-- CREATE on a schema or the database, an MD5 password, which PostgreSQL 18
-- deprecates, or no TimeZone, statement_timeout or
-- idle_in_transaction_session_timeout of its own. The SET clauses put back what
-- it changes to read those three.
CREATE FUNCTION pg_temp.kit_check_role(name text) RETURNS void LANGUAGE plpgsql
    SET TimeZone FROM CURRENT SET statement_timeout FROM CURRENT SET idle_in_transaction_session_timeout FROM CURRENT
AS $$
DECLARE
    r pg_authid;
    problems text[] := '{}';
    hits text;
    setting text;
    value text;
BEGIN
    SELECT * INTO r FROM pg_authid WHERE rolname = name;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'KIT01', MESSAGE = format('no role named %L: set kit.runtime_role', name);
    END IF;

    IF r.rolsuper THEN problems := array_append(problems, 'SUPERUSER'); END IF;
    IF r.rolbypassrls THEN problems := array_append(problems, 'BYPASSRLS'); END IF;
    IF r.rolcreaterole THEN problems := array_append(problems, 'CREATEROLE'); END IF;
    IF r.rolcreatedb THEN problems := array_append(problems, 'CREATEDB'); END IF;
    IF r.rolreplication THEN problems := array_append(problems, 'REPLICATION'); END IF;
    -- A role inherits no attribute, but SET ROLE takes them all.
    SELECT string_agg(quote_ident(m.rolname), ', ' ORDER BY m.rolname) INTO hits
    FROM pg_roles AS m
    WHERE (m.rolsuper OR m.rolbypassrls OR m.rolcreaterole OR m.rolcreatedb OR m.rolreplication)
      AND m.oid <> r.oid AND NOT r.rolsuper AND pg_has_role(r.oid, m.oid, 'MEMBER');
    IF hits IS NOT NULL THEN problems := array_append(problems, ('member of a privileged role: ' || hits)); END IF;

    IF r.rolpassword LIKE 'md5%' THEN problems := array_append(problems, 'an MD5 password: set one with SCRAM'); END IF;

    SELECT string_agg(p, ', ' ORDER BY p) INTO hits
    FROM unnest(ARRAY['pg_read_all_data', 'pg_write_all_data', 'pg_read_server_files',
                      'pg_write_server_files', 'pg_execute_server_program', 'pg_maintain']) AS p
    WHERE pg_has_role(r.oid, p::regrole, 'MEMBER');
    IF hits IS NOT NULL THEN problems := array_append(problems, ('member of ' || hits)); END IF;

    SELECT string_agg(format('%I.%I', n.nspname, c.relname), ', ' ORDER BY 1) INTO hits
    FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
      AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg\_%'
      AND pg_has_role(r.oid, c.relowner, 'MEMBER');
    IF hits IS NOT NULL THEN problems := array_append(problems, ('owns, or is a member of the owner of, ' || hits)); END IF;

    SELECT string_agg(format('%I.%I', n.nspname, c.relname), ', ' ORDER BY 1) INTO hits
    FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p')
      AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg\_%'
      AND has_table_privilege(r.oid, c.oid, 'TRUNCATE');
    IF hits IS NOT NULL THEN problems := array_append(problems, ('TRUNCATE on ' || hits)); END IF;

    SELECT string_agg(quote_ident(n.nspname), ', ' ORDER BY 1) INTO hits
    FROM pg_namespace AS n
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg\_%'
      AND has_schema_privilege(r.oid, n.oid, 'CREATE');
    IF hits IS NOT NULL THEN problems := array_append(problems, ('CREATE on schema ' || hits)); END IF;

    IF has_database_privilege(r.oid, current_database(), 'CREATE') THEN
        problems := array_append(problems, 'CREATE on the database');
    END IF;

    FOREACH setting IN ARRAY ARRAY['TimeZone', 'statement_timeout', 'idle_in_transaction_session_timeout'] LOOP
        -- What the role gets here: its setting for this database wins over its setting for all of them.
        SELECT substr(c, strpos(c, '=') + 1) INTO value
        FROM pg_db_role_setting AS s, unnest(s.setconfig) AS c
        WHERE s.setrole = r.oid AND s.setdatabase IN (0, (SELECT oid FROM pg_database WHERE datname = current_database()))
          AND lower(split_part(c, '=', 1)) = lower(setting)
        ORDER BY s.setdatabase = 0
        LIMIT 1;
        -- PostgreSQL reads the value, so that every way to write no timeout counts: 0.0s, 0x0, or 400us, which it rounds.
        IF value IS NULL OR set_config(setting, value, true) = '0' THEN
            problems := array_append(problems, format('no %s of its own: ALTER ROLE %I IN DATABASE %I SET %s = ...',
                                                      setting, name, current_database(), setting));
        END IF;
    END LOOP;

    IF cardinality(problems) > 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'KIT01',
            MESSAGE = format('role %I: %s', name, array_to_string(problems, '; '));
    END IF;
END
$$;

-- A role the check passes, then each violation planted on it, which the check
-- must catch. Every block rolls back.
DO $$
DECLARE
    plant text;
BEGIN
    BEGIN
        CREATE ROLE kit_planted_readers;
        CREATE ROLE kit_planted LOGIN IN ROLE kit_planted_readers;
        ALTER ROLE kit_planted SET TimeZone = 'UTC';
        ALTER ROLE kit_planted SET statement_timeout = '5s';
        ALTER ROLE kit_planted SET idle_in_transaction_session_timeout = '10s';
        PERFORM pg_temp.kit_check_role('kit_planted');

        FOREACH plant IN ARRAY ARRAY[
            'ALTER ROLE kit_planted SUPERUSER',
            'ALTER ROLE kit_planted BYPASSRLS',
            'ALTER ROLE kit_planted CREATEROLE',
            'ALTER ROLE kit_planted CREATEDB',
            'ALTER ROLE kit_planted REPLICATION',
            'ALTER ROLE kit_planted PASSWORD ''md5' || md5('secret' || 'kit_planted') || '''',
            'GRANT pg_write_all_data TO kit_planted',
            'GRANT pg_read_server_files TO kit_planted',
            'CREATE ROLE kit_planted_group SUPERUSER; GRANT kit_planted_group TO kit_planted',
            'CREATE ROLE kit_planted_group BYPASSRLS; GRANT kit_planted_group TO kit_planted',
            'CREATE ROLE kit_planted_group CREATEROLE; GRANT kit_planted_group TO kit_planted',
            'CREATE TABLE kit_planted_owned (id bigint); ALTER TABLE kit_planted_owned OWNER TO kit_planted',
            'CREATE TABLE kit_planted_rows (id bigint); GRANT TRUNCATE ON kit_planted_rows TO kit_planted',
            'CREATE SCHEMA kit_planted_schema; GRANT CREATE ON SCHEMA kit_planted_schema TO kit_planted',
            format('GRANT CREATE ON DATABASE %I TO kit_planted', current_database()),
            'ALTER ROLE kit_planted RESET statement_timeout',
            'ALTER ROLE kit_planted SET idle_in_transaction_session_timeout = 0',
            'ALTER ROLE kit_planted SET statement_timeout = ''0ms''',
            'ALTER ROLE kit_planted SET statement_timeout = ''0.0s''',
            'ALTER ROLE kit_planted SET statement_timeout = ''400us''',
            format('ALTER ROLE kit_planted IN DATABASE %I SET statement_timeout = 0', current_database())
        ] LOOP
            BEGIN
                EXECUTE plant;
                PERFORM pg_temp.kit_check_role('kit_planted');
                RAISE EXCEPTION USING ERRCODE = 'KIT02', MESSAGE = format('kit_check_role passed a role after: %s', plant);
            EXCEPTION WHEN SQLSTATE 'KIT01' THEN
                NULL;
            END;
        END LOOP;

        RAISE EXCEPTION USING ERRCODE = 'KIT03', MESSAGE = 'roll the planted role back';
    EXCEPTION WHEN SQLSTATE 'KIT03' THEN
        NULL;
    END;
END
$$;

SELECT pg_temp.kit_check_role(current_setting('kit.runtime_role'));

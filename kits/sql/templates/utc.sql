-- The UTC test: the session runs in UTC, and no column stores a timestamp
-- without its time zone.
--
-- Copy it into the project's database tests and run it after the migrations,
-- connected as the role the application uses, with psql:
--
--   psql -v ON_ERROR_STOP=1 -f utc.sql
--
-- It first plants each violation in a block that rolls back, and fails unless
-- the check catches it. Then it checks the database. A failure raises SQLSTATE
-- KIT01 with what is wrong; a check that missed its planted violation raises
-- KIT02. PostgreSQL 18 and 19.

-- kit_check_utc raises KIT01 when the session's time zone is not UTC, or a
-- column outside the system schemas is timestamp without time zone, which
-- stores the wall-clock time of whatever zone the writer was in. It passes the
-- tstamp of goose's own table, whatever the table's name: goose creates it so.
CREATE FUNCTION pg_temp.kit_check_utc() RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    zone text := current_setting('TimeZone');
    naive text;
BEGIN
    IF lower(zone) NOT IN ('utc', 'etc/utc') THEN
        RAISE EXCEPTION USING ERRCODE = 'KIT01',
            MESSAGE = format('the session time zone is %s, want UTC', zone),
            HINT = 'ALTER ROLE <role> SET TimeZone = ''UTC'', or ALTER DATABASE';
    END IF;

    SELECT string_agg(format('%I.%I.%I', n.nspname, c.relname, a.attname), ', ' ORDER BY 1)
    INTO naive
    FROM pg_attribute AS a
    JOIN pg_class AS c ON c.oid = a.attrelid
    JOIN pg_namespace AS n ON n.oid = c.relnamespace
    WHERE a.atttypid IN ('timestamp'::regtype, 'timestamp[]'::regtype)
      AND a.attnum > 0 AND NOT a.attisdropped
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND (n.nspname NOT LIKE 'pg\_%' OR n.oid = pg_my_temp_schema())
      AND NOT (a.attname = 'tstamp' AND 2 = (
          SELECT count(*)
          FROM pg_attribute AS goose
          WHERE goose.attrelid = a.attrelid AND NOT goose.attisdropped
            AND (goose.attname = 'version_id' AND goose.atttypid = 'bigint'::regtype
              OR goose.attname = 'is_applied' AND goose.atttypid = 'boolean'::regtype)));

    IF naive IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'KIT01',
            MESSAGE = format('timestamp without time zone: %s', naive),
            HINT = 'use timestamptz; in Drizzle, timestamp({ withTimezone: true })';
    END IF;
END
$$;

-- Each planted violation, which the check must catch.
DO $$
BEGIN
    BEGIN
        SET LOCAL TimeZone = 'America/New_York';
        PERFORM pg_temp.kit_check_utc();
        RAISE EXCEPTION USING ERRCODE = 'KIT02', MESSAGE = 'kit_check_utc passed a session in America/New_York';
    EXCEPTION WHEN SQLSTATE 'KIT01' THEN
        NULL;
    END;

    BEGIN
        SET LOCAL TimeZone = 'UTC';
        CREATE TEMP TABLE kit_planted_utc (at timestamp);
        PERFORM pg_temp.kit_check_utc();
        RAISE EXCEPTION USING ERRCODE = 'KIT02', MESSAGE = 'kit_check_utc passed a timestamp without time zone column';
    EXCEPTION WHEN SQLSTATE 'KIT01' THEN
        NULL;
    END;
END
$$;

SELECT pg_temp.kit_check_utc();

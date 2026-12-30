-- The UTC test: the session runs in UTC, and no column stores a timestamp
-- without its time zone.
--
-- Copy it into the project's database tests and run it after the migrations,
-- connected as the role the application uses, with psql:
--
--   psql -v ON_ERROR_STOP=1 -f utc.sql
--
-- It makes no object, so a role with no TEMPORARY and no CREATE runs it too.
-- It first runs each check where it must fail: in another time zone, and
-- looking for timestamptz in a system view that has it. Then it checks the
-- database. A failure raises SQLSTATE KIT01 with what is wrong; a check that
-- missed what it must catch raises KIT02. PostgreSQL 18 and 19.
DO $$
DECLARE
    test text;
    zone text;
    kinds regtype[];
    naive text;
BEGIN
    FOREACH test IN ARRAY ARRAY['zone', 'column', 'database'] LOOP
        BEGIN
            IF test = 'zone' THEN SET LOCAL TimeZone = 'America/New_York'; END IF;
            IF test = 'column' THEN SET LOCAL TimeZone = 'UTC'; END IF;

            zone := current_setting('TimeZone');
            IF lower(zone) NOT IN ('utc', 'etc/utc') THEN
                RAISE EXCEPTION USING ERRCODE = 'KIT01',
                    MESSAGE = format('the session time zone is %s, want UTC', zone),
                    HINT = 'ALTER ROLE <role> SET TimeZone = ''UTC'', or ALTER DATABASE';
            END IF;

            kinds := CASE test WHEN 'column' THEN ARRAY['timestamptz'::regtype]
                               ELSE ARRAY['timestamp'::regtype, 'timestamp[]'::regtype,
                                          'tsrange'::regtype, 'tsrange[]'::regtype,
                                          'tsmultirange'::regtype, 'tsmultirange[]'::regtype] END;

            -- A column outside the system schemas and extensions that is timestamp without time zone
            -- (directly, as a range/multirange, in a composite type, or through a domain) stores the
            -- wall-clock time of whatever zone the writer was in. The tstamp of goose's own table
            -- passes, whatever the table's name: goose creates it so.
            WITH RECURSIVE naive_types (oid) AS (
                SELECT unnest(kinds)::oid
                UNION
                SELECT t.oid
                FROM pg_type AS t
                JOIN naive_types AS nt ON t.typbasetype = nt.oid OR t.typelem = nt.oid
                WHERE t.typtype = 'd' OR (t.typelem <> 0 AND t.typsubscript = 'array_subscript_handler'::regproc)
            )
            SELECT string_agg(format('%I.%I.%I', n.nspname, c.relname, a.attname), ', ' ORDER BY 1)
            INTO naive
            FROM pg_attribute AS a
            JOIN pg_class AS c ON c.oid = a.attrelid
            JOIN pg_namespace AS n ON n.oid = c.relnamespace
            WHERE a.atttypid IN (SELECT oid FROM naive_types)
              AND a.attnum > 0 AND NOT a.attisdropped
              AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'c')
              AND CASE test WHEN 'column' THEN c.oid = 'pg_catalog.pg_stat_activity'::regclass
                            ELSE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg\_%' END
              AND NOT EXISTS (
                  SELECT FROM pg_depend AS d
                  WHERE d.deptype = 'e'
                    AND ((d.classid = 'pg_class'::regclass AND d.objid = c.oid)
                      OR (d.classid = 'pg_type'::regclass AND d.objid = c.reltype))
              )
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

            IF test <> 'database' THEN
                RAISE EXCEPTION USING ERRCODE = 'KIT02', MESSAGE = format('the %s check passed what it must catch', test);
            END IF;
        EXCEPTION WHEN SQLSTATE 'KIT01' THEN
            IF test = 'database' THEN RAISE; END IF;
        END;
    END LOOP;
END
$$;

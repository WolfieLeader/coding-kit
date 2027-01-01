-- The index test: no table has the same index twice, no unique index holds the
-- whole primary key, where its uniqueness is redundant, and a foreign key with
-- ON DELETE CASCADE, SET NULL or SET DEFAULT has an index to find its rows. Each
-- index costs every write, and room in memory. Without that one, each delete of
-- a parent reads the whole table. ON UPDATE CASCADE does too when a parent gets
-- another key, and is not checked: few projects ever change one.
--
-- Copy it into the project's database tests and run it after the migrations, on
-- a test database, as a role that may create a schema and temporary objects:
--
--   psql -v ON_ERROR_STOP=1 -f indexes.sql
--
-- A finding is no order to drop the index. It may serve reads that no other
-- index serves, where a plain index does the same, or be the one an ON CONFLICT
-- names. A foreign key needs no index when its table stays small, or when nobody
-- deletes the parent. List those you keep by schema and name, and a foreign key
-- by schema, table and name, with a comma between them:
--
--   PGOPTIONS='-c kit.allowed_indexes=shop.orders_id_status_key,shop.orders.orders_plan_id_fkey' psql ...
--
-- A name in that list that excuses nothing fails, so the list never goes stale.
--
-- It first plants each in a block that rolls back, beside indexes that only look
-- alike, and fails unless the check tells them apart. A failure raises SQLSTATE
-- KIT01 with the indexes; a check that missed its planted violation, or
-- reported another index, raises KIT02. PostgreSQL 18 and 19.

-- kit_index_problems names each redundant index and each slow foreign key
-- outside the system schemas and the tables of extensions, and the names that a
-- list can excuse it by.
--
-- Two indexes are the same when they have one table, access method and
-- predicate, and the same columns and expressions in the same order, with the
-- same operator classes, collations, directions and INCLUDE. The options of
-- PostgreSQL's own access methods don't count: they change an index's size and
-- speed, and not the rows it finds. One of the two may be unique: it serves all
-- that the plain one does. Exclusion constraints, and
-- keys WITHOUT OVERLAPS, can differ in their operators, so no two are compared.
--
-- A unique index that a foreign key or the replica identity uses is needed as it
-- is: FOREIGN KEY (account_id, order_id) wants UNIQUE (account_id, id). A column
-- in INCLUDE is not part of what is unique, and one with another collation can be
-- stricter than the primary key: no two codes that differ by case alone.
--
-- Each partition has a copy of its table's indexes, so the table's alone count.
--
-- ON DELETE CASCADE, SET NULL and SET DEFAULT look for the rows of each parent
-- that goes, with the = of the foreign key. An index finds them when it is valid,
-- its operator classes have that =, and it starts with columns of the key, in any
-- order: with all of them, or with enough to tell one parent from another. With
-- orders (id) unique, (order_id) is enough for (account_id, order_id). A partial
-- index does when it leaves out only the rows where such a column is NULL. BRIN
-- and bloom read their whole index each time. Partitions do with an index each,
-- or with one that the table has for all. NO ACTION and RESTRICT look too, but
-- a project can drop their index on purpose, when it never deletes the parent.
--
-- jit is off because PostgreSQL 18 compiles this query for over a second, and
-- then runs it in milliseconds.
CREATE FUNCTION pg_temp.kit_index_problems() RETURNS TABLE (problem text, names text[])
LANGUAGE sql SET jit = off AS $$
    WITH RECURSIVE tables AS (
        SELECT t.oid, n.nspname, format('%I.%I', n.nspname, t.relname) AS name
        FROM pg_class AS t
        JOIN pg_namespace AS n ON n.oid = t.relnamespace
        WHERE n.nspname <> 'information_schema' AND n.nspname NOT LIKE 'pg\_%'
          AND NOT EXISTS (SELECT FROM pg_depend AS d WHERE d.classid = 'pg_class'::regclass AND d.objid = t.oid AND d.deptype = 'e')
    ), indexes AS (
        SELECT i.*, c.relam, c.relispartition AS is_copy, format('%I.%I', t.nspname, c.relname) AS name, t.name AS table_name,
               (i.indkey::int2[])[0:i.indnkeyatts - 1] AS keys,
               ROW(c.relam, i.indnkeyatts, i.indkey::text, i.indclass::text, i.indcollation::text, i.indoption::text,
                   pg_get_expr(i.indexprs, i.indrelid), pg_get_expr(i.indpred, i.indrelid),
                   (SELECT array_agg(opt ORDER BY opt) FROM unnest(c.reloptions) AS opt
                    WHERE split_part(opt, '=', 1) NOT IN ('fillfactor', 'deduplicate_items', 'buffering', 'fastupdate',
                                                       'gin_pending_list_limit', 'pages_per_range', 'autosummarize'))::text,
                   (SELECT jsonb_agg((SELECT array_agg(opt ORDER BY opt) FROM unnest(a.attoptions) AS opt) ORDER BY a.attnum)
                    FROM pg_attribute AS a
                    WHERE a.attrelid = i.indexrelid AND a.attnum > 0 AND NOT a.attisdropped)::text) AS definition
        FROM pg_index AS i
        JOIN pg_class AS c ON c.oid = i.indexrelid
        JOIN tables AS t ON t.oid = i.indrelid
    ), keys AS (
        -- Each such foreign key, and the copy of it that each partition has.
        SELECT f.oid, f.oid AS root, f.conrelid, f.confrelid, f.conkey, f.confkey, f.conpfeqop
        FROM pg_constraint AS f
        WHERE f.contype = 'f' AND f.confdeltype IN ('c', 'n', 'd') AND f.conenforced AND f.conparentid = 0
        UNION ALL
        SELECT f.oid, k.root, f.conrelid, f.confrelid, f.conkey, f.confkey, f.conpfeqop
        FROM keys AS k JOIN pg_constraint AS f ON f.conparentid = k.oid
    )
    SELECT format('%s and %s on %s are the same index', a.name, b.name, a.table_name), ARRAY[a.name, b.name]
    FROM indexes AS a JOIN indexes AS b ON a.indrelid = b.indrelid AND a.definition IS NOT DISTINCT FROM b.definition AND a.name < b.name
    WHERE NOT (a.indisexclusion AND b.indisexclusion) AND NOT (a.is_copy AND b.is_copy)
    UNION ALL
    SELECT format('%s on %s holds the whole primary key: its uniqueness is redundant with the primary key', u.name, u.table_name), ARRAY[u.name]
    FROM indexes AS u JOIN indexes AS p ON p.indrelid = u.indrelid AND p.indisprimary
    WHERE u.indisunique AND NOT u.indisexclusion AND NOT u.indisprimary AND NOT u.indisreplident AND NOT u.is_copy
      AND NOT EXISTS (SELECT FROM pg_constraint AS f WHERE f.contype = 'f' AND f.conindid = u.indexrelid)
      AND NOT EXISTS (
          -- indkey, indclass and indcollation count from 0, and the columns of INCLUDE come last.
          SELECT FROM generate_series(0, p.indnkeyatts - 1) AS k
          WHERE NOT EXISTS (
              SELECT FROM generate_series(0, u.indnkeyatts - 1) AS j
              WHERE u.indkey[j] = p.indkey[k] AND u.indclass[j] = p.indclass[k] AND u.indcollation[j] = p.indcollation[k]))
    UNION ALL
    SELECT format('%s has no index that finds rows by (%s), so a delete from %s can read all of it: %s ON DELETE %s', t.name,
                  (SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY k)
                   FROM unnest(f.conkey) WITH ORDINALITY AS c (attnum, k) JOIN pg_attribute AS a ON a.attrelid = f.conrelid AND a.attnum = c.attnum),
                  parent.name, key.name, CASE f.confdeltype WHEN 'c' THEN 'CASCADE' WHEN 'n' THEN 'SET NULL' ELSE 'SET DEFAULT' END), ARRAY[key.name]
    FROM pg_constraint AS f
    JOIN tables AS t ON t.oid = f.conrelid
    JOIN tables AS parent ON parent.oid = f.confrelid
    CROSS JOIN format('%s.%I', t.name, f.conname) AS key (name)
    WHERE f.oid IN (
        SELECT k.root FROM keys AS k
        JOIN pg_class AS c ON c.oid = k.conrelid AND (c.relkind <> 'p' OR NOT c.relhassubclass)
        WHERE NOT EXISTS (
            -- keys counts from 1, and indclass and indcollation from 0.
            SELECT FROM indexes AS i
            JOIN pg_am AS am ON am.oid = i.relam AND am.amname NOT IN ('brin', 'bloom')
            JOIN indexes AS u ON u.indrelid = k.confrelid AND u.indisunique AND u.indisvalid AND u.indpred IS NULL
            CROSS JOIN generate_series(1, i.indnkeyatts) AS last
            WHERE i.indrelid = k.conrelid AND i.indisvalid AND i.keys[1:last] <@ k.conkey
              AND u.keys <@ ARRAY(SELECT k.confkey[n] FROM generate_subscripts(k.conkey, 1) AS n WHERE k.conkey[n] = ANY (i.keys[1:last]))
              AND NOT EXISTS (
                  SELECT FROM generate_series(1, last) AS j
                  WHERE NOT EXISTS (
                      SELECT FROM pg_operator AS eq
                      JOIN pg_amop AS op ON op.amopopr = eq.oprcom
                      JOIN pg_opclass AS class ON class.opcfamily = op.amopfamily
                      JOIN pg_attribute AS a ON a.attrelid = k.conrelid AND a.attnum = i.keys[j] AND a.attcollation = i.indcollation[j - 1]
                      WHERE class.oid = i.indclass[j - 1] AND eq.oid = k.conpfeqop[array_position(k.conkey, i.keys[j])]))
              AND NOT EXISTS (
                  SELECT FROM regexp_split_to_table(translate(pg_get_expr(i.indpred, i.indrelid), '()', ''), ' AND ') AS part
                  WHERE part NOT IN (SELECT format('%I IS NOT NULL', attname) FROM pg_attribute WHERE attrelid = k.conrelid AND attnum = ANY (k.conkey)))))
    ORDER BY 1
$$;

-- Each planted, and what must pass: the check must name the first alone.
DO $$
DECLARE
    want text[] := ARRAY[
        'kit_planted_indexes.drafts has no index that finds rows by (note_id), so a delete from kit_planted_indexes.notes can read all of it: kit_planted_indexes.drafts.drafts_note_id_fkey ON DELETE CASCADE',
        'kit_planted_indexes.notes_at_idx and kit_planted_indexes.notes_at_idx2 on kit_planted_indexes.notes are the same index',
        'kit_planted_indexes.notes_id_kind_key on kit_planted_indexes.notes holds the whole primary key: its uniqueness is redundant with the primary key',
        'kit_planted_indexes.notes_packed_idx and kit_planted_indexes.notes_packed_idx2 on kit_planted_indexes.notes are the same index'
    ];
    got text[];
BEGIN
    BEGIN
        CREATE SCHEMA kit_planted_indexes;
        CREATE TABLE kit_planted_indexes.notes (id bigint PRIMARY KEY, account_id bigint NOT NULL, kind text NOT NULL, at timestamptz NOT NULL);
        CREATE INDEX notes_at_idx ON kit_planted_indexes.notes (at);
        CREATE INDEX notes_at_idx2 ON kit_planted_indexes.notes (at);
        CREATE INDEX notes_packed_idx ON kit_planted_indexes.notes (kind) WITH (fillfactor = 70);
        CREATE INDEX notes_packed_idx2 ON kit_planted_indexes.notes (kind) WITH (fillfactor = 90);
        CREATE UNIQUE INDEX notes_id_kind_key ON kit_planted_indexes.notes (kind, id);
        CREATE TABLE kit_planted_indexes.drafts (note_id bigint REFERENCES kit_planted_indexes.notes ON DELETE CASCADE, open boolean);
        CREATE INDEX drafts_note_idx ON kit_planted_indexes.drafts (note_id) WHERE open;

        CREATE INDEX notes_new_idx ON kit_planted_indexes.notes (at) WHERE kind = 'new';
        CREATE INDEX notes_old_idx ON kit_planted_indexes.notes (at) WHERE kind = 'old';
        CREATE INDEX notes_last_idx ON kit_planted_indexes.notes (at DESC NULLS LAST);
        CREATE UNIQUE INDEX notes_kind_key ON kit_planted_indexes.notes (account_id, kind) INCLUDE (id);
        ALTER TABLE kit_planted_indexes.notes ADD CONSTRAINT notes_account_key UNIQUE (account_id, id);
        CREATE TABLE kit_planted_indexes.replies (
            note_id bigint, account_id bigint, FOREIGN KEY (account_id, note_id) REFERENCES kit_planted_indexes.notes (account_id, id));
        CREATE TABLE kit_planted_indexes.stars (note_id bigint REFERENCES kit_planted_indexes.notes ON DELETE SET NULL);
        CREATE INDEX stars_note_idx ON kit_planted_indexes.stars (note_id) WHERE note_id IS NOT NULL;

        SELECT array_agg(problem ORDER BY problem) INTO got
        FROM pg_temp.kit_index_problems() WHERE names[1] LIKE 'kit\_planted\_indexes.%';
        IF got IS DISTINCT FROM want THEN
            RAISE EXCEPTION USING ERRCODE = 'KIT02', MESSAGE = format('kit_index_problems said %s, want %s', got, want);
        END IF;

        RAISE EXCEPTION USING ERRCODE = 'KIT03', MESSAGE = 'roll the planted tables back';
    EXCEPTION WHEN SQLSTATE 'KIT03' THEN
        NULL;
    END;
END
$$;

-- The project's own indexes.
DO $$
DECLARE
    allowed text[] := regexp_split_to_array(btrim(coalesce(current_setting('kit.allowed_indexes', true), '')), '\s*,\s*');
    hits text;
BEGIN
    SELECT string_agg(problem, '; ' ORDER BY problem) INTO hits FROM pg_temp.kit_index_problems() WHERE NOT names && allowed;
    IF hits IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'KIT01', MESSAGE = hits,
            HINT = 'see what reads the index, and what an ON CONFLICT names, before you drop one or make it a plain index. Give a foreign key its index, and build it CONCURRENTLY. List what you keep in kit.allowed_indexes';
    END IF;

    SELECT string_agg(name, ', ' ORDER BY name) INTO hits
    FROM unnest(allowed) AS name
    WHERE name <> '' AND NOT EXISTS (SELECT FROM pg_temp.kit_index_problems() WHERE name = ANY (names));
    IF hits IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'KIT01', MESSAGE = format('kit.allowed_indexes names what is no finding: %s', hits);
    END IF;
END
$$;

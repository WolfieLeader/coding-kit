-- want: definer-search-path
-- One function without a fixed search_path, between two that have one: each
-- is read alone. The SET inside the body is not the function's, and a setting
-- of an application that ends in the same word is another one.
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE FUNCTION shop.first_order() RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ SELECT 1 $$;
CREATE FUNCTION shop.last_order() RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SET search_path = ''; SELECT 1 $$;
CREATE FUNCTION shop.any_order() RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ SELECT 1 $$;
CREATE FUNCTION shop.next_order() RETURNS bigint LANGUAGE sql SECURITY DEFINER SET app.search_path = 'x' AS $$ SELECT 1 $$;

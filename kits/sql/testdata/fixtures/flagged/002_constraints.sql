-- want: adding-foreign-key-constraint, ban-alter-domain-with-add-constraint, ban-create-domain-with-constraint, ban-drop-constraint, constraint-missing-not-valid, disallowed-unique-constraint
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
ALTER TABLE orders ADD CONSTRAINT orders_account_fk FOREIGN KEY (account_id) REFERENCES accounts (id);
ALTER TABLE orders ADD CONSTRAINT orders_total_chk CHECK (total >= 0);
ALTER TABLE orders ADD CONSTRAINT orders_ref_key UNIQUE (ref);
ALTER TABLE orders DROP CONSTRAINT orders_old_chk;
ALTER TABLE orders DROP CONSTRAINT orders_user_id_fkey;
ALTER DOMAIN positive ADD CONSTRAINT positive_chk CHECK (VALUE > 0);
CREATE DOMAIN cents AS bigint CHECK (VALUE >= 0);

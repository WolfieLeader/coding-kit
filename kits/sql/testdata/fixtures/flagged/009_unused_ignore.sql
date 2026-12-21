-- want: squawk-ignore, unused-ignore
-- +goose Up
-- squawk-ignore no-such-rule
CREATE TABLE notes (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);

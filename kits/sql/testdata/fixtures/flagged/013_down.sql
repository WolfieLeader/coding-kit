-- want: ban-drop-table, no-down, require-lock-timeout, require-statement-timeout
-- +goose Up
CREATE TABLE notes (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);

-- +goose Down
DROP TABLE notes;

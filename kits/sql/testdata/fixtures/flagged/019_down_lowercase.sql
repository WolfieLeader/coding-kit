-- want: no-down
-- goose reads its annotations in any case.
-- +goose up
CREATE TABLE notes (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);
-- +goose down
SELECT 1;

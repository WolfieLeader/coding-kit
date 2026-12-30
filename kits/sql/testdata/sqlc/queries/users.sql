-- Flagged: an UPDATE or DELETE with no WHERE.

-- name: DeactivateAll :exec
UPDATE users SET active = false;

-- name: DeleteAll :exec
delete from users;

-- name: CommentedDelete :exec
-- Removes every user.
DELETE FROM users;

-- name: CommentWhere :exec
-- Clears the flag where it went stale.
UPDATE users SET active = false;

-- name: StringWhere :exec
UPDATE users SET name = 'where';

-- name: BlockCommentDelete :exec
/* every row */ DELETE FROM users;

-- name: InlineCommentWhere :exec
DELETE FROM users -- where id = $1, someday
;

-- name: CteDeleteAll :exec
WITH x AS (SELECT 1) DELETE FROM users;

-- name: CteUpdateAll :exec
WITH x AS (SELECT 1) UPDATE users SET active = false;

-- name: CteDataModifyingDelete :many
WITH gone AS (DELETE FROM users RETURNING id) SELECT id FROM gone;

-- name: DollarStringWhere :exec
UPDATE users SET name = $$where$$;

-- name: EscapeStringWhere :exec
UPDATE users SET name = E'don\'t know where';

-- name: NestedBlockCommentWhere :exec
DELETE FROM users /* /* */ where */;

-- name: DeepCommentWhere :exec
DELETE FROM users /* 1 /* 2 /* 3 */ 2 */ where */;

-- name: DollarTagWhere :exec
UPDATE users SET name = $tag$ where $tag$;

-- name: DollarTagHoldsDollarWhere :exec
UPDATE users SET name = $t$ $$ costs $5 where $$ $t$;

-- name: EscapeStringDoubledQuoteWhere :exec
UPDATE users SET name = E'a''b\' where ';

-- name: IdentifierDollarWhere :exec
UPDATE users SET a$where = 1;

-- name: OperatorCommentWhere :exec
UPDATE users SET count = count //* where */ 2;

-- name: CteDeleteAllAfterDollarTag :exec
WITH x AS (SELECT $t$a$t$::text) DELETE FROM users;

-- name: CteDeleteAllAfterExponent :exec
WITH x AS (SELECT 1e-3) DELETE FROM users;

-- name: CteDeleteAllAfterDeepComment :exec
WITH x AS (SELECT 1 /* 1 /* 2 /* 3 */ 2 */ 1 */) DELETE FROM users;

-- The rule reads eight levels of comments, and flags a WITH it cannot read.
-- name: CteCommentTooDeepDelete :exec
WITH x AS (SELECT 1 /*/*/*/*/*/*/*/*/* 9 */*/*/*/*/*/*/*/*/) DELETE FROM users;

-- Clean.

-- name: CommentedDeleteOne :exec
/* one row */ DELETE FROM users -- by id
WHERE id = $1;

-- name: Deactivate :exec
UPDATE users SET active = false WHERE id = $1;

-- name: DeleteOne :exec
DELETE FROM users WHERE id = $1;

-- name: DeleteEveryUserOnPurpose :exec
DELETE FROM users WHERE true;

-- name: Upsert :exec
INSERT INTO users (id, name) VALUES ($1, $2)
ON CONFLICT (id) DO UPDATE SET name = excluded.name;

-- name: LockOne :one
SELECT id FROM users LIMIT 1 FOR UPDATE;

-- name: CteLockOne :one
WITH x AS (SELECT 1) SELECT id FROM users LIMIT 1 FOR UPDATE;

-- name: CteUpsert :exec
WITH x AS (SELECT 1) INSERT INTO users (id, name) VALUES ($1, $2)
ON CONFLICT (id) DO UPDATE SET name = excluded.name;

-- name: CteDeleteOne :exec
WITH x AS (SELECT 1) DELETE FROM users WHERE id = $1;

-- name: CteDataModifyingDeleteOne :many
WITH gone AS (DELETE FROM users WHERE id = $1 RETURNING id) SELECT id FROM gone;

-- name: JsonbMinusKey :exec
UPDATE users SET meta = meta-'temp' WHERE id = $1;

-- name: DivideQuotedColumn :exec
UPDATE users SET count = count/"count" WHERE id = $1;

-- name: SubtractInterval :exec
UPDATE users SET created_at = now()-'1 day'::interval WHERE id = $1;

-- name: MultiplyByExponent :exec
UPDATE users SET rate = rate * 1e-3 WHERE id = $1;

-- name: ExponentForms :exec
UPDATE users SET rate = 1.5E+10 - .5e-3/2e6 WHERE id = $1;

-- name: SubtractAliasE :exec
UPDATE users SET count = count-e.bonus FROM events e WHERE e.id = users.id;

-- name: DivideByAliasE :exec
UPDATE users SET rate = rate/e.rate FROM events e WHERE e.id = users.id;

-- name: DollarTagOne :exec
UPDATE users SET name = $tag$x$tag$ WHERE id = $1;

-- name: DollarTagHoldsQuotesOne :exec
UPDATE users SET name = $tag$it's $1 /* " -- $$tag$ WHERE id = $1;

-- name: DeepCommentOne :exec
DELETE FROM users /* 1 /* 2 /* 3 **/ 2 // */ 1 */ WHERE id = $1;

-- name: EscapeStringOne :exec
UPDATE users SET name = E'don\'t', meta = meta-E'k' WHERE id = $1;

-- name: OperatorsOne :exec
UPDATE users SET count = -(-count)*-1/-2 WHERE id = $1;

-- name: CteReadOne :one
WITH x AS (SELECT $t$delete$t$::text AS a, 1e-3 AS b /* 1 /* 2 /* 3 */ */ */) SELECT a, b FROM x;

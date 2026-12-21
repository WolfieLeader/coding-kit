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

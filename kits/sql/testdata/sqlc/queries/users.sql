-- Flagged: an UPDATE or DELETE with no WHERE.

-- name: DeactivateAll :exec
UPDATE users SET active = false;

-- name: DeleteAll :exec
delete from users;

-- name: CommentedDelete :exec
-- Removes every user.
DELETE FROM users;

-- Clean.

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

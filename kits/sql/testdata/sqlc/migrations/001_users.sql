-- +goose Up
CREATE TABLE users (
  id bigint PRIMARY KEY,
  name text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  count bigint NOT NULL DEFAULT 1,
  rate double precision NOT NULL DEFAULT 1,
  a$where bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE events (
  id bigint PRIMARY KEY,
  bonus bigint NOT NULL,
  rate double precision NOT NULL
);

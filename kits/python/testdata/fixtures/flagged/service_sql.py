"""Text from the caller inside a query, in the ways that code pastes it."""

import psycopg
from sqlalchemy import text
from sqlalchemy.orm import Session


def remove(db: psycopg.Connection, name: str) -> None:
    db.execute(f"DELETE FROM users WHERE name = '{name}'")  # want python-sql-injection


def sorted_by(db: psycopg.Connection, order: str) -> None:
    query = "SELECT id FROM users"
    query += " ORDER BY " + order
    db.execute(query)  # want python-sql-injection


def named(session: Session, name: str) -> None:
    session.execute(text("SELECT id FROM users WHERE name = '%s'" % name))  # want python-sql-injection

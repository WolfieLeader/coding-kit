"""The cases of the Go kit's sensitive_test.go, which every kit must answer the same."""

import pytest

from coding_kit.names import (
    is_password,
    is_password_hash,
    is_personal,
    is_secret,
    words,
)


@pytest.mark.parametrize(
    ("name", "parts"),
    [
        ("user.email", ["user", "email"]),
        ("userEmail", ["user", "email"]),
        ("X-Api-Key", ["x", "api", "key"]),
        ("HTTPToken", ["http", "token"]),
        ("ACCESS_TOKEN", ["access", "token"]),
        ("userID", ["user", "id"]),
        ("_", ["_"]),
        ("", [""]),
    ],
)
def test_cuts_a_name_into_words(name: str, parts: list[str]) -> None:
    assert words(name) == parts


@pytest.mark.parametrize(
    ("name", "secret", "personal"),
    [
        ("authToken", True, True),
        ("x-api-key", True, True),
        ("token", True, True),
        ("tokenValue", True, True),
        ("user.email", False, True),
        ("phone_number", False, True),
        ("client.address", False, True),
        ("ip", False, True),
        ("token_count", False, False),
        ("next_page_token", False, False),
        ("last_password", True, True),
        ("server_email", False, True),
        ("time_to_first_token", False, False),
        ("hasPassword", False, False),
        ("hashed_email", False, False),
        ("email.verified", False, False),
        ("server.ip_address", False, False),
        ("zip", False, False),
        ("value", False, False),
        ("", False, False),
    ],
)
def test_knows_a_secret_and_personal_data(
    name: str, *, secret: bool, personal: bool
) -> None:
    assert (is_secret(name), is_personal(name)) == (secret, personal)


@pytest.mark.parametrize(
    ("name", "answer"),
    [
        ("password", True),
        ("newPassword", True),
        ("db.passwd", True),
        ("token", False),
        ("reset_password", False),
        ("password_hash", False),
        ("has_password", False),
        ("", False),
    ],
)
def test_knows_a_password(name: str, *, answer: bool) -> None:
    assert is_password(name) is answer


@pytest.mark.parametrize(
    ("name", "answer"),
    [
        ("password_hash", True),
        ("user.passwordHash", True),
        ("hashedPassword", True),
        ("passwordhash", True),
        ("hashPassword", True),
        ("commit_hash", False),
        ("hash", False),
        ("password", False),
        ("has_password_hash", False),
        ("password_hash_algorithm", False),
        ("", False),
    ],
)
def test_knows_the_hash_of_a_password(name: str, *, answer: bool) -> None:
    assert is_password_hash(name) is answer

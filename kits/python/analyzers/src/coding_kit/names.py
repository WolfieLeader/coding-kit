"""Says which names hold a secret or personal data.

A name is read as words, so authToken, auth_token and auth-token are one name. It holds the data when it
ends in a listed word: user.email does, and email.verified, a fact about it, does not. The lists are those
of the Go kit's sensitive.go, and invariants/words.test.ts keeps them the same.
"""

import re

# What a name ends in: one word, or two words written as one.
SECRETS = frozenset({
    "password", "passwd", "passphrase", "secret", "token", "accesstoken", "refreshtoken", "sessiontoken",
    "clientsecret", "apikey", "privatekey", "secretkey", "signingkey", "encryptionkey", "authorization", "bearer",
    "jwt", "cookie", "setcookie", "creditcard", "cardnumber", "cvv", "ssn",
})  # fmt: skip
PERSONAL = frozenset({
    "email", "phone", "iban", "dob", "birthdate", "ipaddress", "clientip", "remoteip", "userip", "clientaddress",
    # A URL's query can hold a secret.
    "urlfull", "urlquery", "httpurl", "fullurl", "rawurl",
})  # fmt: skip
PASSWORDS = frozenset({"password", "passwd", "passphrase"})
# Whoever has the hash of a password can test a list of guesses against it.
PASSWORD_HASHES = frozenset({
    "passwordhash", "passwdhash", "passphrasehash", "passhash", "pwdhash", "hashedpassword", "hashpassword",
})  # fmt: skip
# First words of a text about a password: reset_password is a link.
ACTS = frozenset({
    "change", "create", "forgot", "forgotten", "need", "needs", "require", "requires", "reset", "set", "show", "update",
})  # fmt: skip
# Last words that still mean the data itself: phone_number.
SAME_DATA = frozenset({"number", "address", "value", "raw"})
# First words that leave no secret in it: has_password says yes or no, and hashed_email is a hash.
HIDDEN = frozenset({"has", "is", "hashed", "masked", "redacted", "encrypted"})
# Words before "token" for a token of a page or of a language model: next_page_token, time_to_first_token.
OPENS_NOTHING = frozenset({
    "page", "next", "prev", "previous", "cursor", "continuation", "first", "last", "stop", "max", "per",
})  # fmt: skip
# They come before an address that is ours, and not a visitor's.
OWN_MACHINES = frozenset({"server", "host", "node", "pod"})
# Words in the name of a cookie that signs someone in.
SIGNS_IN = frozenset({"session", "sessionid", "sid", "auth", "jwt", "token", "sso", "remember", "login"})  # fmt: skip
SCRIPTS_READ = frozenset({"csrf", "xsrf", "csrftoken"})
# Last words of a name that says something about a sign-in, and opens nothing: last_login_method.
ABOUT = frozenset({"method", "hint", "provider", "type", "count", "at", "expires"})

_SEPARATOR = re.compile(r"[._\- ]+")


def words(name: str) -> list[str]:
    """Cuts a name into lower-case words: user.email, userEmail and user_email are all user, email.

    A name without a word, such as _, is its own, so there is always a first and a last.
    """
    found: list[str] = []
    for part in _SEPARATOR.split(name):
        start = 0
        for i in range(1, len(part)):
            # The P of userPhone, and the T of HTTPToken.
            if part[i].isupper() and (
                not part[i - 1].isupper() or part[i + 1 : i + 2].islower()
            ):
                found.append(part[start:i].lower())
                start = i
        if part:
            found.append(part[start:].lower())
    return found or [name]


def _find(parts: list[str], listed: frozenset[str]) -> int | None:
    """Gives where the listed name starts, or None when the words don't end in one."""
    if parts[0] in HIDDEN:
        return None
    for last in range(len(parts) - 1, -1, -1):
        if last > 0 and parts[last - 1] + parts[last] in listed:
            return last - 1
        if parts[last] in listed:
            return last
        if parts[last] not in SAME_DATA:
            return None
    return None


def ends_in(name: str, listed: frozenset[str]) -> bool:
    """Says whether a name ends in a listed one. A page's token is none."""
    parts = words(name)
    at = _find(parts, listed)
    return at is not None and not (
        parts[at] == "token" and at > 0 and parts[at - 1] in OPENS_NOTHING
    )


def is_secret(name: str) -> bool:
    """Says whether something with this name holds a secret: auth_token does, token_count doesn't."""
    return ends_in(name, SECRETS)


def is_password(name: str) -> bool:
    """Says whether something with this name holds a password: user_password does, reset_password doesn't."""
    parts = words(name)
    return _find(parts, PASSWORDS) is not None and parts[0] not in ACTS


def is_password_hash(name: str) -> bool:
    """Says whether something with this name holds the hash of a password, or makes one."""
    parts = words(name)
    return parts[0] not in {"has", "is"} and (
        parts[-1] in PASSWORD_HASHES or "".join(parts[-2:]) in PASSWORD_HASHES
    )


def is_personal(name: str) -> bool:
    """Says whether something with this name holds a secret or personal data."""
    parts = words(name)
    if is_secret(name) or parts == ["ip"]:
        return True
    at = _find(parts, PERSONAL)
    return at is not None and not (
        parts[at] == "ip" and at > 0 and parts[at - 1] in OWN_MACHINES
    )


def signs_in(name: str) -> bool:
    """Says whether a cookie with this name signs someone in: session_id does, theme and csrf_token don't."""
    parts = words(name)
    return (
        not SIGNS_IN.isdisjoint(parts)
        and SCRIPTS_READ.isdisjoint(parts)
        and parts[-1] not in ABOUT
    )

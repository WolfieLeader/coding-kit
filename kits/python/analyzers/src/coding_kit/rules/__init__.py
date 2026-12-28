"""Every rule. A new one goes into the list of its topic's file, and gets a page in docs."""

from coding_kit.rules import (
    guessable_token,
    invisible_characters,
    runtime,
    secrets,
    sql,
    web,
)
from coding_kit.source import Rule

RULES: tuple[Rule, ...] = (
    guessable_token.RULE,
    invisible_characters.RULE,
    *sql.RULES,
    *web.RULES,
    *secrets.RULES,
    *runtime.RULES,
)

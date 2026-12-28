"""Reports characters that nobody can see in a file.

They are Unicode's Default_Ignorable_Code_Point, what a program shows as nothing, without three kinds:
the direction controls, which Ruff's PLE2502 reports, Mongolian's own selectors, which its text needs, and
what an emoji or a script needs where it stands: a joiner, one variation selector, the flags of England,
Scotland and Wales, and a line break between two letters of a script that has no spaces.
"""

import re
from collections.abc import Iterator

from coding_kit.source import Report, Rule, Source

_NO_SPACES = r"[\u0E00-\u0EFF\u1000-\u109F\u1780-\u17FF\uA9E0-\uA9FF\uAA60-\uAA7F]"
_SELECTOR = r"[\uFE00-\uFE0F\U000E0100-\U000E01EF]"
_HIDDEN = re.compile(
    r"\U0001F3F4\U000E0067\U000E0062(?:\U000E0065\U000E006E\U000E0067|\U000E0073\U000E0063\U000E0074"
    r"|\U000E0077\U000E006C\U000E0073)\U000E007F"
    rf"|(?<={_NO_SPACES})\u200B(?={_NO_SPACES})"
    r"|(?P<joiners>[\u200C\u200D]{4,}|(?<=[A-Za-z0-9_])[\u200C\u200D]+(?=[A-Za-z0-9_]))"
    rf"|(?P<selectors>{_SELECTOR}(?:[\u200C\u200D]*{_SELECTOR})+)"
    r"|(?P<characters>[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B\u200E\u200F\u2060-\u2065\u206A-\u206F"
    r"\u3164\uFEFF\uFFA0\uFFF0-\uFFFB\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E00FF"
    r"\U000E01F0-\U000E0FFF]+)"
)


def _check(source: Source) -> Iterator[Report]:
    if source.text.isascii():
        return
    for number, line in enumerate(source.lines, 1):
        if line.isascii():
            continue
        for found in _HIDDEN.finditer(line):
            match found.lastgroup:
                case "joiners":
                    message = "joiners that join nothing can hide data: delete them, or write them as escapes"
                case "selectors":
                    message = "variation selectors in a row can hide data: leave one at most, or write them as escapes"
                case "characters":
                    code = ord(found[0][0])
                    escape = f"\\u{code:04x}" if code <= 0xFFFF else f"\\U{code:08x}"
                    message = f"nobody can see U+{code:04X} here: delete it, or write it as {escape}"
                case _:
                    continue
            yield Report(number, found.start() + 1, message)


RULE = Rule("invisible-characters", "a character that nobody can see", _check)

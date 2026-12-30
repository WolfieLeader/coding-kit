import pytest
from conftest import Run


def lines(run: Run, code: str, name: str = "main.py") -> list[int]:
    """The lines that get a report."""
    _, out, err = run({name: code})
    assert err == []
    return [int(line.split(":")[1]) for line in out]


@pytest.mark.parametrize(
    "code",
    [
        "token = random.random()",
        "token: str = hex(random.getrandbits(128))",
        "token = f'{random.randint(0, 9)}'",
        "token = t'{random.randint(0, 9)}'",
        "token = 't_%s' % random.random()",
        "token = 't_{}'.format(random.random())",
        "token = str(random.random())[2:]",
        "token = ''.join(random.choices(LETTERS, k=8))",
        "token = ''.join(random.sample(LETTERS, 8)).upper()",
        "token = ''.join([LETTERS[random.randint(0, 25)] for _ in range(8)])",
        "token = ''.join(map(str, random.sample(range(10), 6)))",
        "token = hashlib.sha256(str(random.random()).encode()).hexdigest()",
        "token = base64.b64encode(random.randbytes(16)).decode()",
        "token = uuid.UUID(int=random.getrandbits(128))",
        "token = uuid.UUID(int=random.getrandbits(128)).hex",
        "token = given or str(random.random())",
        "token = given if given else str(random.random())",
        "token = Random(4).random()",
        "token = c('ab') + c('ab')",
        "self.reset_token = random.random()",
        "session['csrf'] = random.random()",
        "User(password=random.randbytes(8))",
        "{'otp': random.randint(0, 9)}",
        "{**more, 'otp': random.randint(0, 9)}",
        "print(session_id := random.random())",
        "api_key = lambda: random.random()",
        "token = field(default_factory=lambda: random.random())",
        "token = [random.random()]",
        "token = other = random.random()",
    ],
)
def test_reports_a_guessable_token(run: Run, code: str) -> None:
    imported = (
        "import base64, hashlib, random, uuid\nfrom random import Random, choice as c\n"
    )
    assert lines(run, f"{imported}{code}\n") == [3]


@pytest.mark.parametrize(
    "code",
    [
        "wait = random.random()",
        "token = random.choice(tokens)",
        "token = random.choices(tokens, weights)[0]",
        "token = tokens[random.randint(0, 9)]",
        "next_token = random.random()",
        "token_count = random.randint(0, 9)",
        "is_token = random.random()",
        "token = random.random() < 0.5",
        "token = sign(user, wait=random.random())",
        "token = fetch(random.randint(0, 9))",
        "token = str(random.random()).startswith('0')",
        "token = random.SystemRandom().random()",
        "token = random.seed(4)",
        "token = secrets.token_urlsafe()",
        "token = mine.random()",
        "tokens[random.randint(0, 9)] = 'a'",
        "token: str",
        "{**random.random()}",
        "{1: random.random()}",
        "x = 1\nx += random.random()",
    ],
)
def test_passes_what_is_no_guessable_token(run: Run, code: str) -> None:
    assert lines(run, f"import random, secrets\n{code}\n") == []


@pytest.mark.parametrize(
    ("body", "reported"),
    [
        # Through variables.
        ("    text = str(random.random())\n    token = text", [3]),
        ("    text = str(random.random())\n    text = 'a'\n    token = text", []),
        ("    self.text = str(random.random())\n    token = self.text", []),
        ("    letters = random.choices('ab', k=8)\n    token = ''.join(letters)", [3]),
        (
            "    a = []\n    for _ in b:\n        a.append(random.choice('ab'))\n    token = ''.join(a)",
            [5],
        ),
        ("    a = []\n    a.append('a')\n    token = ''.join(a)", []),
        ("    token = ''\n    for _ in b:\n        token += random.choice('ab')", [5]),
        # Through a generator.
        ("    g = random.Random(4)\n    token = g.random()", [4]),
        ("    g = random.Random(4)\n    token = g.choice(tokens)", []),
        ("    token = shared.random()", [3]),
        # Through a function of the file.
        ("    token = text(8)", [3]),
        ("    token = from_shared()", [3]),
        ("    token = self.text(8)", [3]),
        ("    token = other.text(8)", []),
        ("    token = pick()", []),
    ],
)
def test_follows_a_number(run: Run, body: str, reported: list[int]) -> None:
    code = (
        f"import random\ndef f(self, b):\n{body}\nshared = random.Random(4)\n"
        "def text(n):\n    return ''.join(random.choice('ab') for _ in range(n))\n"
        "def from_shared():\n    return str(shared.randint(0, 9))\n"
        "def pick():\n    return random.choice('ab')\n"
    )
    assert lines(run, code) == reported


def test_reports_what_a_function_with_the_name_returns(run: Run) -> None:
    code = "import random\nasync def reset_token():\n    if a:\n        return b\n    return random.random()\n"
    assert lines(run, code) == [5]
    # The function that is reported is not reported again where it is called.
    assert lines(run, f"{code}token = reset_token()\n") == [5]


@pytest.mark.parametrize(
    "name",
    [
        "tests/users.py",
        "test_users.py",
        "users_test.py",
        "conftest.py",
        # Django starts each app with this one.
        "users/tests.py",
    ],
)
def test_leaves_the_tokens_of_tests_alone(run: Run, name: str) -> None:
    assert lines(run, "import random\ntoken = random.random()\n", name) == []


SCOTLAND = "\U0001f3f4\U000e0067\U000e0062\U000e0073\U000e0063\U000e0074\U000e007f"


@pytest.mark.parametrize(
    ("text", "columns"),
    [
        ("admin\u200b", [11]),
        ("a\u00adb\u3164", [7, 9]),
        # A row is one finding.
        ("a\U000e0069\U000e0074", [7]),
        ("a\ufeffb", [7]),
        ("a\u2065b\ufff0", [7, 9]),
        ("a\U0001d173b\U0001bca0", [7, 9]),
        ("\u7ba1\u200b\u7406", [7]),
        ("\U0001f3f4\U000e0061\U000e007f", [7]),
        ("ad\u200cmin", [8]),
        ("ok\u200c\u200d\u200c\u200c", [8]),
        ("ok\U000e0148\u200d\U000e0165", [8]),
        ("x\ufe00\ufe01", [7]),
        # What a script or an emoji needs.
        ("\U0001f469\u200d\U0001f4bb \u2764\ufe0f", []),
        ("\u0645\u06cc\u200c\u062e", []),
        ("API\u200c\u0647\u0627", []),
        (SCOTLAND, []),
        ("\u0e81\u200b\u0e95", []),
        ("\u1000\u200b\u1001 \u1780\u200b\u1781", []),
        # Ruff's PLE2502 has these.
        ("user\u202e // admin\u202c", []),
        ("\\u200b", []),
    ],
)
def test_reports_what_nobody_can_see(run: Run, text: str, columns: list[int]) -> None:
    _, out, _ = run({"main.py": f"é = 1\nx = '{text}'\n"})
    assert [line.split(":")[1:3] for line in out] == [
        ["2", str(column)] for column in columns
    ]


def test_says_which_character_it_is(run: Run) -> None:
    _, out, _ = run({"main.py": "# a\u200b\n# b\U000e0069\n"})
    assert out == [
        "main.py:1:4: invisible-characters: nobody can see U+200B here: delete it, or write it as \\u200b",
        "main.py:2:4: invisible-characters: nobody can see U+E0069 here: delete it, or write it as \\U000e0069",
    ]


def test_accepts_a_byte_order_mark_at_the_start(run: Run) -> None:
    assert lines(run, "\ufeffx = 'é'\n") == []


def test_reads_tests_for_hidden_characters_too(run: Run) -> None:
    assert lines(run, "x = 'a\u200b'\n", "tests/test_users.py") == [1]

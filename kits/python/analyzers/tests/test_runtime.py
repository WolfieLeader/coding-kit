import textwrap

import pytest
from conftest import Run


def found(run: Run, rule: str, code: str, name: str = "main.py") -> list[int]:
    """The lines that a rule reports."""
    _, out, err = run({name: textwrap.dedent(code)}, name)
    assert err == []
    return [int(line.split(":")[1]) for line in out if f": {rule}: " in line]


# ---- failable-tests


@pytest.mark.parametrize(
    "body",
    [
        "pass",
        "'''Adds.'''",
        "add('book')",
        "order = add('book')",
        "checkout('book')",
        "page.wait_for_timeout(5)",
        "assert True",
        "assert 1 == 1",
        "assert -1 == -1",
        "assert order.total == order.total",
        "assert order is order",
        "assert PORT == 8080",
        "assert 8080 == config.PORT",
        "assert 'always'",
        "self.assertTrue(True)",
        "self.assertEqual(2, 2)",
        "slugify('a')",
        "helper()",
    ],
)
def test_reports_a_test_that_can_not_fail(run: Run, body: str) -> None:
    code = f"from app.utils import slugify\ndef test_add():\n    {body}\ndef helper():\n    add()\n"
    assert found(run, "failable-tests", code, "test_main.py") == [2]


@pytest.mark.parametrize(
    "body",
    [
        "assert add('book') == 1",
        "assert True; assert order",
        "assert False",
        "assert add('a') == add('a')",
        "assert KEY == 'app:orders'",
        "assert MAX > 0",
        "assert A == B",
        "raise NotImplementedError",
        "with pytest.raises(ValueError): add('')",
        "self.assertEqual(add('a'), 1)",
        "self.assertTrue(order)",
        "mock.assert_called_once()",
        "answer.raise_for_status()",
        "expect(page).to_have_title('a')",
        "page.wait_for_url('/')",
        "subprocess.run(command, check=True)",
        "subprocess.check_call(command)",
        "benchmark(add)",
        "pytest.fail('no')",
        "adds('book')",
        "self.adds('book')",
        "through('book')",
        "run_case('book')",
        "near('book')",
        "super().test_add()",
    ],
)
def test_passes_a_test_that_can_fail(run: Run, body: str) -> None:
    code = (
        f"from tests.cases import run_case\nfrom .cases import near\ndef test_add():\n    {body}\n"
        "def adds(item):\n    assert add(item) == 1\ndef through(item):\n    adds(item)\n"
    )
    assert found(run, "failable-tests", code, "test_main.py") == []


def test_reads_only_what_a_runner_calls(run: Run) -> None:
    code = """
        import pytest, unittest

        @pytest.fixture
        def test_user(): return User()

        @pytest.fixture(scope="module")
        def test_order(): return Order()

        class Client:
            def test_connection(self): ping()

        class Orders(unittest.TestCase):
            def test_add(self): add()
            def make(self): add()

        class TestOrders:
            name = "a"
            async def test_add(self): await add()

        def outer():
            def test_inner(): add()

        @pytest.mark.skip(reason="later")
        def test_later(): pass
    """
    assert found(run, "failable-tests", code, "test_main.py") == [14, 19]
    # Without a name that pytest collects, only a class says that it is a test.
    helper = "def test_client(): add()\nclass OrderTest(TestCase):\n    def test_add(self): add()\n"
    assert found(run, "failable-tests", helper, "tests/orders.py") == [3]
    assert found(run, "failable-tests", helper, "orders.py") == []


# ---- plain-http


@pytest.mark.parametrize(
    "code",
    [
        "requests.get('http://api.example.com/a')",
        "requests.request('POST', 'http://api.example.com')",
        "requests.get(url='http://api.example.com?a=1')",
        "httpx.AsyncClient(base_url='http://api.example.com')",
        "urlopen('http://user:key@api.example.com')",
        "requests.get(f'{BASE}/orders')",
        "requests.get(BASE + '/orders')",
        "requests.get('%s/orders/%d' % (BASE, 1))",
        "requests.get('%s' % BASE)",
        "requests.get('{}/orders/{}'.format(BASE, 1))",
        "requests.get(f'http://{region}.example.com/')",
        "requests.get(urljoin(BASE, path))",
        "requests.get(httpx.URL(BASE))",
        "requests.Session().get(BASE)",
        "client.get(BASE)",
        "self.session.post(BASE)",
        "made.get(BASE)",
        "websockets.connect('ws://live.example.com/')",
        "requests.get('HTTP://API.EXAMPLE.COM')",
        "requests.get('http://93.184.215.14/')",
        "requests.get('http://[2606:4700::1111]/')",
    ],
)
def test_reports_a_request_without_encryption(run: Run, code: str) -> None:
    before = (
        "import httpx, requests, websockets\nfrom urllib.request import urlopen\n"
        "BASE = 'http://api.example.com'\nmade = requests.Session()\n"
    )
    assert found(run, "plain-http", f"{before}{code}\n") == [5]


@pytest.mark.parametrize(
    "code",
    [
        "requests.get('https://api.example.com')",
        "requests.get('http://localhost:8080/health')",
        "requests.get('http://127.0.0.1/')",
        "requests.get('http://[::1]:80/')",
        "requests.get('http://0.0.0.0:80/')",
        "requests.get('http://10.0.0.4/')",
        "requests.get('http://169.254.169.254/latest')",
        "requests.get('http://100.64.0.1/')",
        "requests.get('http://billing:8080/')",
        "requests.get('http://billing.default.svc.cluster.local/')",
        "requests.get('http://billing.my-shop/')",
        "requests.get(f'http://{host}/')",
        "requests.get(f'http://{host}')",
        "requests.get(f'http://api.{host}')",
        "requests.get(url)",
        "requests.get(again)",
        "requests.get(BASES[0])",
        "requests.utils.quote('http://api.example.com')",
        "ElementTree.register_namespace('a', 'http://www.w3.org/2005/Atom')",
        "names.get('http://www.w3.org/2005/Atom')",
        "cache.get('http://api.example.com')",
        "made.get('http://api.example.com')",
        "get('http://api.example.com')",
    ],
)
def test_passes_what_stays_inside(run: Run, code: str) -> None:
    before = (
        "import requests\nurl = 'http://a.example.com'\nurl = load()\nagain = again + '/'\n"
        "made = dict()\n"
    )
    assert found(run, "plain-http", f"{before}{code}\n") == []


def test_reads_the_variables_that_a_function_sees(run: Run) -> None:
    code = """
        import httpx
        URL = "http://api.example.com"

        def a(): httpx.get(URL)
        def b(URL): httpx.get(URL)
        def c():
            URL: str = "https://api.example.com"
            httpx.get(URL)
        def d():
            with httpx.Client() as web:
                web.get(URL)
        def e(items):
            for URL in items: httpx.get(URL)
    """
    assert found(run, "plain-http", code) == [5, 12]
    assert found(run, "plain-http", code, "test_main.py") == []


def test_names_the_host(run: Run) -> None:
    code = "import httpx\nhttpx.get(f'http://{region}.example.com/')\n"
    _, out, _ = run({"main.py": code})
    assert "between here and *.example.com can" in out[0]
    assert "use https://" in out[0]


# ---- stop-signal


@pytest.mark.parametrize(
    "code",
    [
        "signal.signal(signal.SIGINT, stop)",
        "signal.signal(SIGINT, stop)",
        "signal.signal(signal.Signals.SIGINT, stop)",
        "loop.add_signal_handler(signal.SIGINT, stop)",
        "for one in (signal.SIGINT, signal.SIGHUP): signal.signal(one, stop)",
        "caught = [signal.SIGINT]\nfor one in caught: signal.signal(one, stop)",
        "signal.signal(signal.SIGINT, stop); os.kill(child, signal.SIGTERM)",
        "signal.signal(signal.SIGINT, stop); child.send_signal(signal.SIGTERM)",
        # The second call puts the old handler back.
        "old = signal.signal(signal.SIGINT, stop); signal.signal(signal.SIGINT, old)",
    ],
)
def test_reports_a_file_that_handles_only_sigint(run: Run, code: str) -> None:
    whole = f"import os, signal\nfrom signal import SIGINT\n{code}\n"
    assert len(found(run, "stop-signal", whole)) == 1
    assert found(run, "stop-signal", whole, "test_main.py") == []


@pytest.mark.parametrize(
    "code",
    [
        "signal.signal(signal.SIGINT, stop); signal.signal(signal.SIGTERM, stop)",
        "for one in (signal.SIGINT, signal.SIGTERM): signal.signal(one, stop)",
        "signal.signal(signal.SIGINT, signal.SIG_IGN)",
        "signal.signal(signal.SIGINT, signal.SIG_DFL)",
        "signal.signal(signal.SIGHUP, stop)",
        "signal.signal(one, stop)",
        "signal.getsignal(signal.SIGINT)",
        "os.kill(child, signal.SIGINT)",
    ],
)
def test_passes_a_file_that_stops_on_sigterm_or_on_nothing(run: Run, code: str) -> None:
    assert found(run, "stop-signal", f"import os, signal\n{code}\n") == []


# ---- telemetry-keys


@pytest.mark.parametrize(
    "code",
    [
        "span.set_attribute('user.email', email)",
        "current_span.set_attributes({'userEmail': email})",
        "trace.get_current_span().set_attribute('password', value)",
        "span.add_event('sent', {'to.email': email})",
        "span.add_event('sent', attributes={'to.email': email})",
        "span.set_attribute(EMAIL, email)",
        "span.set_attribute(f'user.{user_id}', 1)",
        "tracer.start_span('order', attributes={'jwt': value})",
        "tracer.start_as_current_span(f'order {order_id}')",
        "tracer.start_as_current_span(f'order {order.id}')",
        "tracer.start_as_current_span('order ' + str(id))",
        "tracer.start_as_current_span('order %s' % order_id)",
        "tracer.start_as_current_span('order %s %s' % (kind, order_id))",
        "tracer.start_as_current_span('order {}'.format(order_id))",
        "tracer.start_as_current_span(name=order_id)",
        "meter.create_counter(f'orders_{customer_id}')",
        "counter.add(1, {'user_id': one})",
        "self.request_counter.add(1, attributes={'order_id_hash': one})",
        "orders.add(1, {'requestId': one})",
        "latency_histogram.record(3, {'email': one})",
        "Counter('orders', 'Orders', ['user_id'])",
        "Counter('orders', 'Orders', labelnames=('route', 'client_ip'))",
        "Counter(f'orders_{user_id}', 'Orders')",
    ],
)
def test_reports_what_telemetry_must_not_hold(run: Run, code: str) -> None:
    before = (
        "from prometheus_client import Counter\nEMAIL = 'user.email'\n"
        "orders = meter.create_counter('orders')\n"
    )
    assert found(run, "telemetry-keys", f"{before}{code}\n") == [4]


@pytest.mark.parametrize(
    "code",
    [
        "span.set_attribute('user.id', one)",
        "span.set_attribute('email.verified', one)",
        "span.set_attribute('email', True)",
        "span.set_attribute('email', a == b)",
        "span.set_attribute('email', not a)",
        "span.set_attribute('prompt.token', len(tokens))",
        "span.set_attribute(key, one)",
        "span.set_attributes({**more, 'route': one})",
        "span.set_attributes(more)",
        "span.end()",
        "element.set_attribute('password', one)",
        "tracer.start_as_current_span(f'{method} {route}')",
        "tracer.start_as_current_span(f'order {route_of(order_id)}')",
        "tracer.start_as_current_span()",
        "counter.add(1, {'route': route, 'status': status})",
        "counter.add(1)",
        "cache.set('a', {'user_id': one})",
        "seen.add(order_id)",
        "people.add(1, {'user_id': one})",
        "Counter('orders', 'Orders', ['route'])",
        "Counter('orders', 'Orders', labels)",
        "Counter([user_id])",
        "print(user_id)",
    ],
)
def test_passes_a_key_with_few_values(run: Run, code: str) -> None:
    before = "# span metric\nfrom collections import Counter\npeople = make()\n"
    if "Orders" in code:
        before = before.replace("collections", "prometheus_client")
    assert found(run, "telemetry-keys", f"{before}{code}\n") == []


def test_reports_a_key_where_it_is_written(run: Run) -> None:
    code = (
        "keys = {\n    'route': route,\n    'ssn': ssn,\n}\nspan.set_attributes(keys)\n"
    )
    assert found(run, "telemetry-keys", code) == [3]


# ---- test-clock


def waits(run: Run, body: str, name: str = "test_main.py") -> list[int]:
    """The lines of a test's body that wait for the real clock. The first one is 1."""
    before = (
        "import asyncio, time\nfrom time import monotonic\nasync def test_it(rows):\n"
    )
    code = before + textwrap.indent(textwrap.dedent(body).strip("\n"), "    ") + "\n"
    return [line - 3 for line in found(run, "test-clock", code, name)]


@pytest.mark.parametrize(
    ("body", "line"),
    [
        ("time.sleep(1)\nassert saved()", 1),
        ("await asyncio.sleep(0.1)\nassert saved() == 1", 1),
        ("time.sleep(wait)\nassert saved()", 1),
        ("if slow:\n    time.sleep(1)\nassert not saved()", 2),
        ("with lock:\n    time.sleep(1)\nassert saved()", 2),
        # A loop that only counts.
        ("for _ in range(5):\n    time.sleep(1)\nassert saved()", 2),
        ("turns = 0\nwhile turns < 5:\n    time.sleep(1)\n    turns += 1", 3),
        ("turns = 0\nwhile turns + 1 < 5:\n    time.sleep(1)\n    turns += 1", 3),
        ("start = monotonic()\nwhile monotonic() - start < 5:\n    time.sleep(1)", 3),
        ("end = monotonic() + 5\nwhile monotonic() < end:\n    time.sleep(1)", 3),
        ("while loop.time() < end:\n    time.sleep(1)", 2),
        ("limit = 5\nwhile limit:\n    time.sleep(1)", 3),
        ("while True:\n    time.sleep(1)\n    if 1: break", 2),
        ("while True:\n    time.sleep(1)\n    if ready(): continue", 2),
        ("for row in rows:\n    if row.is_last: break\n    time.sleep(1)", 3),
        ("for row in rows:\n    if row['last']: return\n    time.sleep(1)", 3),
        ("while True:\n    for a in b():\n        if a(): break\n    time.sleep(1)", 4),
        # A function in the test that waits and then checks.
        ("def later():\n    time.sleep(1)\n    assert saved()\nrun(later)", 2),
    ],
)
def test_reports_a_fixed_wait(run: Run, body: str, line: int) -> None:
    assert waits(run, body) == [line]


@pytest.mark.parametrize(
    "body",
    [
        "time.sleep(0)",
        "await asyncio.sleep(0.0)",
        "time.sleep()",
        "clock.sleep(5)",
        # Nothing came.
        "time.sleep(1)\nassert not calls",
        "time.sleep(1)\nassert calls == []",
        "time.sleep(1)\nassert len(calls) == 0",
        "time.sleep(1)\nassert last is None",
        "time.sleep(1)\nassert calls == {}",
        "time.sleep(1)\nassert a not in calls",
        "time.sleep(1)\nmock.assert_not_called()",
        "time.sleep(1)\nself.assertEqual(calls, [])",
        # The sleep is what gets cut off.
        "await asyncio.wait_for(asyncio.sleep(9), 0.1)",
        "async with asyncio.timeout(0.1):\n    await asyncio.sleep(9)",
        "with pytest.raises(TimeoutError):\n    await asyncio.sleep(9)",
        # A stand-in for slow code.
        "async def slow():\n    await asyncio.sleep(9)\nassert run(slow)",
        "async def slow(a):\n    assert a\n    await asyncio.sleep(9)\n    raise OSError\nassert run(slow)",
        "assert run(lambda: time.sleep(9))",
        # A pause between two looks.
        "while not ready():\n    time.sleep(1)",
        "while not done.is_set():\n    time.sleep(1)",
        "while not self.done:\n    time.sleep(1)",
        "while len(calls) < 3:\n    time.sleep(1)",
        "calls = []\nwhile len(calls) < 3:\n    time.sleep(1)",
        "while monotonic() < end and not ready():\n    time.sleep(1)",
        "up = False\nwhile not up:\n    up = ready()\n    time.sleep(1)",
        "up = False\ndef on():\n    nonlocal up\n    up = True\nwhile not up:\n    time.sleep(1)",
        "for _ in range(9):\n    if ready(): break\n    time.sleep(1)",
        "for _ in range(9):\n    if (state := load()) == 1: return\n    time.sleep(1)",
        "for _ in range(9):\n    match load():\n        case 1: return\n    time.sleep(1)",
        "while True:\n    try:\n        connect()\n        break\n    except OSError:\n        time.sleep(1)",
        "while True:\n    for a in b:\n        time.sleep(1)\n    if ready(): break",
        "while True:\n    if not ready():\n        time.sleep(1)\n        continue\n    return",
    ],
)
def test_passes_a_wait_with_a_reason(run: Run, body: str) -> None:
    assert waits(run, body) == []


def test_reads_fixtures_and_leaves_other_functions_alone(run: Run) -> None:
    code = """
        import time, pytest

        @pytest.fixture
        def server():
            time.sleep(2)

        def slow_job():
            time.sleep(2)

        def saves(item):
            time.sleep(2)
            assert item.saved
    """
    assert found(run, "test-clock", code, "tests/conftest.py") == [6, 12]


def test_leaves_out_real_services_and_fake_clocks(run: Run) -> None:
    body = "time.sleep(1)\nassert saved()"
    for name in (
        "main.py",
        "tests/integration/test_main.py",
        "tests/test_main_e2e.py",
    ):
        assert waits(run, body, name) == []
    assert waits(run, f"clock = MockClock()\n{body}") == []

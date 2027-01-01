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
        "order = 1",
        "page.wait_for_timeout(5)",
        "add('book'); time.sleep(1)",
        "add('book'); assert True",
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
        "slugify('a'); assert True",
        "helper(); assert True",
    ],
)
def test_reports_a_test_that_can_not_fail(run: Run, body: str) -> None:
    code = (
        "import time; from app.utils import slugify\n"
        f"def test_add():\n    {body}\ndef helper():\n    add()\n"
    )
    assert found(run, "failable-tests", code, "test_main.py") == [2]


@pytest.mark.parametrize(
    "body",
    [
        "add('book')",
        "order = add('book')",
        "checkout('book')",
        "helper()",
        "await add('book')",
        "import app.main",
        "orders[0]",
        "order.total",
        "with lock: pass",
        "total = order + 1",
        # A decorator and a base class run when the test does.
        "@njit\n    def add(a): return a",
        "class Late(Order): pass",
        "time.sleep(0); add('book')",
        # A stand-in for slow code waits, and the test doesn't.
        "def slow(): time.sleep(9)\n    run(slow)",
    ],
)
def test_passes_a_test_that_shows_that_code_does_not_raise(run: Run, body: str) -> None:
    code = f"import time\nasync def test_add():\n    {body}\ndef helper():\n    add()\n"
    assert found(run, "failable-tests", code, "test_main.py") == []


@pytest.mark.parametrize(
    "body",
    [
        "assert add('book') == 1",
        "assert True; assert order",
        "assert False",
        "assert add('a') == add('a')",
        "assert KEY == 'app:orders'",
        # The code looks these up, and an enum's number is what others store or send.
        "assert codes['NOT_FOUND'] == 404",
        "assert Status.PAID == 2",
        "assert orders.Status.PAID == 2",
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


def test_reports_a_test_that_only_has_a_time_limit(run: Run) -> None:
    code = """
        import pytest
        from app.settings import PORT
        @pytest.mark.timeout(10)
        def test_adds_an_order():
            add("book")
            assert True

        def test_has_a_limit(client):
            client.timeout(5)
            assert True

        def test_port():
            assert PORT == 8080

        def test_other_port(server):
            server.PORT = 9
            assert server.start()
    """
    assert found(run, "failable-tests", code, "test_main.py") == [5, 9, 13]


def test_reads_only_what_a_runner_calls(run: Run) -> None:
    code = """
        import pytest, unittest

        @pytest.fixture
        def test_user(): return User()

        @pytest.fixture(scope="module")
        def test_order(): return Order()

        class Client:
            def test_connection(self): pass

        class Orders(unittest.TestCase):
            def test_add(self): pass
            def make(self): pass

        class TestOrders:
            name = "a"
            async def test_add(self): pass
            class TestOpen:
                def test_add(self): pass
            class Row:
                def test_add(self): pass

        def outer():
            def test_inner(): pass

        @pytest.mark.skip(reason="later")
        def test_later(): pass
    """
    assert found(run, "failable-tests", code, "test_main.py") == [14, 19, 21]
    # Without a name that pytest collects, only a class says that it is a test.
    helper = "def test_client(): pass\nclass OrderTest(TestCase):\n    def test_add(self): pass\n"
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
        "httpx2.get('http://api.example.com/a')",
        "httpx2.AsyncClient(base_url='http://api.example.com')",
        "urlopen('http://user:key@api.example.com')",
        "requests.get(f'{BASE}/orders')",
        "requests.get(t'{BASE}/orders')",
        "requests.get(BASE + '/orders')",
        "requests.get('%s/orders/%d' % (BASE, 1))",
        "requests.get('%s' % BASE)",
        "requests.get('{}/orders/{}'.format(BASE, 1))",
        "requests.get(f'http://{region}.example.com/')",
        "requests.get(t'http://{region}.example.com/')",
        "requests.get(urljoin(BASE, path))",
        "requests.get(httpx.URL(BASE))",
        "requests.Session().get(BASE)",
        "client.get(BASE)",
        "self.session.post(BASE)",
        "made.get(BASE)",
        "client = connect_to(BASE); client.get(BASE)",
        "make_client().get(BASE)",
        "websockets.connect('ws://live.example.com/')",
        "requests.get('HTTP://API.EXAMPLE.COM')",
        "requests.get('http://93.184.215.14/')",
        "requests.get('http://[2606:4700::1111]/')",
    ],
)
def test_reports_a_request_without_encryption(run: Run, code: str) -> None:
    before = (
        "import httpx, httpx2, requests, websockets\nfrom urllib.request import urlopen\n"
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
        # What a session or a cache holds when nothing is there, and what a form sends.
        "session.get('next', 'http://shop.example.com/')",
        "client.post('https://api.example.com', 'http://shop.example.com/')",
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
        from typing import Annotated
        import httpx, httpx2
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
        def f(api: httpx.AsyncClient):
            api.get(URL)
        def g(api: Annotated[httpx2.Client, Depends(make)]):
            api.get(URL)
        def h(headers: httpx.Headers):
            headers.get(URL)
    """
    assert found(run, "plain-http", code) == [6, 13, 17, 19]
    assert found(run, "plain-http", code, "test_main.py") == []


def test_reads_the_constants_of_a_class(run: Run) -> None:
    code = """
        import requests
        class Api:
            ROOT = "http://api.example.com/1/"
            SAFE = "https://api.example.com/1/"
            MOVED = "http://api.example.com/1/"
            def __init__(self, moved):
                self.MOVED = moved
            def orders(self): return requests.get(f"{self.ROOT}orders")
            @classmethod
            def users(cls): return requests.get(cls.ROOT + "users")
            def safe(self): return requests.get(f"{self.SAFE}orders")
            def moved(self): return requests.get(f"{self.MOVED}orders")
        class Other:
            def orders(self): return requests.get(f"{self.ROOT}orders")
        class Typed:
            ROOT: str = "http://api.example.com/1/"
            def orders(self): return requests.get(f"{self.ROOT}orders")
    """
    assert found(run, "plain-http", code) == [9, 11, 18]


def test_follows_an_address_into_a_function_of_the_file(run: Run) -> None:
    code = """
        import requests
        URL = "http://api.example.com"
        class Api:
            def _load(self, method, url, body=None): return self.session.request(method, url, json=body)
            def orders(self): return self._load("GET", f"{URL}/orders")
            def users(self): return self._load("GET", url=URL)
            def body(self): return self._load("POST", "https://api.example.com", URL)
            def elsewhere(self, other): return other._load("GET", URL)
        def load(url): return requests.get(url)
        def secure(url):
            url = url.replace("http:", "https:")
            return requests.get(url)
        load(URL)
        load("http://localhost/")
        secure(URL)
    """
    assert found(run, "plain-http", code) == [6, 7, 14]


def test_keeps_the_methods_of_two_classes_apart(run: Run) -> None:
    code = """
        import requests
        class Client:
            def load(self, url): return requests.get(url)
            def orders(self): return self.load("http://api.example.com/orders")
        class Schemas:
            def load(self, namespace): return self.found[namespace]
            def invoice(self): return self.load("http://schemas.example.org/invoice")
        def invoice(): return load("http://schemas.example.org/invoice")
        def fetch(url): return requests.get(url)
        def given(fetch): return fetch("http://schemas.example.org/invoice")
        def outer():
            def inner(url): return requests.get(url)
        def other(): return inner("http://schemas.example.org/invoice")
        class Static:
            @staticmethod
            def get(url, namespace): return requests.get(url)
            def invoice(self): return self.get("https://example.com", "http://schemas.example.org/")
            def orders(self): return self.get("http://api.example.com", None)
        class Moved:
            ROOT = "http://api.example.com"
            def orders(self): return requests.get(self.ROOT)
        Moved.ROOT = settings.root
    """
    assert found(run, "plain-http", code) == [5, 19]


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
        "signal.signal(signal.SIGINT, handler=stop)",
        "signal.signal(signalnum=signal.SIGINT, handler=stop)",
        "loop.add_signal_handler(signal.SIGINT, callback=stop)",
        "signal.signal(signal.SIGINT, stop); log(signal.SIGTERM)",
        "signal.signal(signal.SIGINT, stop); signal.getsignal(signal.SIGTERM)",
        "signal.signal(signal.SIGINT, stop); code = -signal.SIGTERM",
        "signal.signal(signal.SIGINT, stop); log('got %s', signal.SIGTERM)",
        "signal.signal(signal.SIGINT, stop); print(signal.SIGTERM, file=out)",
        "signal.signal(signal.SIGINT, stop); names = {signal.SIGHUP: 'HUP'}; names[signal.SIGTERM]",
        "signal.signal(signal.SIGINT, stop); on(signal.SIGTERM, 'a text')",
        "signal.signal(signal.SIGINT, stop)\nfor one in (signal.SIGTERM, signal.SIGKILL): child.send_signal(one)",
        "signal.signal(signal.SIGINT, stop); log.info('%s %s', signal.SIGTERM, name)",
        "signal.signal(signal.SIGINT, stop); self.logger.warning('got', signal.SIGTERM, extra)",
        "signal.signal(signal.SIGINT, stop); print(signal.SIGTERM, name)",
        "signal.signal(signal.SIGINT, stop); send(signal.SIGTERM, pid)",
        "signal.signal(signal.SIGINT, stop); send_signal(signal.SIGTERM, child)",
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
        "signal.signal(signal.SIGINT, handler=stop); signal.signal(signal.SIGTERM, handler=stop)",
        "signal.signal(signal.SIGINT, handler=signal.SIG_IGN)",
        # The file registers it in a way that one line doesn't show.
        "SIGNALS = [signal.SIGINT]\nSIGNALS.append(signal.SIGTERM)\nfor one in SIGNALS: signal.signal(one, stop)",
        "SIGNALS = {signal.SIGINT}\nSIGNALS.add(signal.SIGTERM)\nfor one in SIGNALS: signal.signal(one, stop)",
        "SIGNALS = [signal.SIGINT]\nSIGNALS.extend([signal.SIGTERM])\nfor one in SIGNALS: signal.signal(one, stop)",
        "signal.signal(signal.SIGINT, stop)\nhandlers = {signal.SIGTERM: stop}\nfor one, do in handlers.items(): signal.signal(one, do)",
        "signal.signal(signal.SIGINT, stop)\nhandlers[signal.SIGTERM] = stop",
        "signal.signal(signal.SIGINT, stop); on(signal.SIGTERM, stop)",
        "signal.signal(signal.SIGINT, stop); on(signal.SIGTERM, lambda *_: stop())",
        "signal.signal(signal.SIGINT, stop); self.signals.register(signal.SIGTERM, self.stop)",
        "signal.signal(signal.SIGINT, stop); on(signal.SIGTERM, handler=stop)",
        "signal.signal(signal.SIGINT, stop)\n@on(signal.SIGTERM)\ndef leave(): ...",
        "signal.signal(signal.SIGINT, stop)\nSTOPS = (signal.SIGINT, signal.SIGTERM)\nfor _, one in enumerate(STOPS): signal.signal(one, stop)",
        "for one in (signal.SIGINT, signal.SIGTERM): signal.signal(one, stop)",
        "signal.signal(signal.SIGINT, signal.SIG_IGN)",
        "signal.signal(signal.SIGINT, signal.SIG_DFL)",
        "signal.signal(signal.SIGINT, signal.default_int_handler)",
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
        "span.set_attribute(key='user.email', value=email)",
        "span.set_attribute(SpanAttributes.HTTP_URL, url)",
        "counter.add(1, {LABEL_USER_ID: one})",
        "span.set_attribute(f'user.{user_id}', 1)",
        "span.set_attribute(t'user.{user_id}', 1)",
        "tracer.start_span('order', attributes={'jwt': value})",
        "tracer.start_as_current_span(f'order {order_id}')",
        "tracer.start_as_current_span(t'order {order_id}')",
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
        # A text that the code holds is nobody's.
        "span.set_attribute('url.query', '')",
        "span.set_attribute('user.email', '[redacted]')",
        "span.set_attribute('user.email', None)",
        # The name of a constant is one key, whatever it holds.
        "span.set_attribute(SpanAttributes.ENDUSER_ID, one)",
        "span.set_attributes({SESSION_ID: one})",
        "tracer.start_as_current_span(Spans.GET_USER_ID)",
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


TEN = [f"v{i}" for i in range(10)]
TEN_FLAGS = "\n".join(
    [
        *(f"{one} = False" for one in TEN),
        f"while not ({' or '.join(TEN)}):",
        "    time.sleep(1)",
        *(
            f"    if {' or '.join(each for each in TEN if each != one)}: {one} = True"
            for one in TEN
        ),
    ]
)


@pytest.mark.parametrize(
    ("body", "line"),
    [
        ("time.sleep(1)\nassert saved()", 1),
        ("time.sleep(0.001)\nassert saved()", 1),
        ("await asyncio.sleep(0.1)\nassert saved() == 1", 1),
        ("await asyncio.sleep(0.002)\nassert saved() == 1", 1),
        ("time.sleep(wait)\nassert saved()", 1),
        ("if slow:\n    time.sleep(1)\nassert not saved()", 2),
        # What comes between is more than a look, or the check is about something else.
        ("time.sleep(1)\nsave()\nassert not calls", 1),
        ("time.sleep(1)\nrows = load()\nassert not calls", 1),
        ("time.sleep(1)\nrows = load()", 1),
        ("time.sleep(1)\nif late():\n    save()\nassert not calls", 1),
        ("assert load() == 1\ntime.sleep(1)\nassert load() == 2", 2),
        # The same words, about what it reads anew.
        ("rows = load()\nassert rows\ntime.sleep(1)\nrows = load()\nassert rows", 3),
        ("with lock:\n    time.sleep(1)\nassert saved()", 2),
        ("before = load()\ntime.sleep(1)\nassert load() != before", 2),
        ("before = 1\ntime.sleep(1)\nassert load() == before", 2),
        # Something happens between the two looks, and the wait gives it time.
        (
            "before = active_count()\npool = Pool(4)\npool.close()\ntime.sleep(1)\nassert active_count() == before",
            4,
        ),
        # A loop that only counts.
        ("for _ in range(5):\n    time.sleep(1)\nassert saved()", 2),
        ("turns = 0\nwhile turns < 5:\n    time.sleep(1)\n    turns += 1", 3),
        ("turns = 0\nwhile turns + 1 < 5:\n    time.sleep(1)\n    turns += 1", 3),
        ("start = monotonic()\nwhile monotonic() - start < 5:\n    time.sleep(1)", 3),
        ("end = monotonic() + 5\nwhile monotonic() < end:\n    time.sleep(1)", 3),
        ("while loop.time() < end:\n    time.sleep(1)", 2),
        ("limit = 5\nwhile limit:\n    time.sleep(1)", 3),
        ("up = False\nwhile not up:\n    time.sleep(1)\n    up = True", 3),
        (
            "turns = 0\nwhile turns < 5:\n    time.sleep(1)\n    try:\n        save()\n        turns = turns + 1\n    except OSError:\n        pass",
            3,
        ),
        ("up = False\nwhile not up:\n    time.sleep(1)\n    if not up: up = True", 3),
        (
            "up = False\nwhile not up:\n    try:\n        time.sleep(1)\n    finally:\n        up = True",
            4,
        ),
        # Ten flags that only look at one another.
        (TEN_FLAGS, 12),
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
        "await asyncio.sleep(0.001)",
        "await asyncio.sleep(0.0001)",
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
        "time.sleep(1)\nrows = load()\nassert rows == []",
        "time.sleep(1)\nrows = load()\nassert not rows.items",
        "time.sleep(1)\nif thread.error:\n    raise thread.error\nmock.assert_not_called()",
        # Nothing changed: the same check stands before it.
        "assert load() == 1\ntime.sleep(1)\nassert load() == 1",
        "before = stream.reads\ntime.sleep(1)\nassert stream.reads == before",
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
        "tests/integration_tests/test_main.py",
        "e2e-tests/test_main.py",
        "tests/test_main_e2e.py",
    ):
        assert waits(run, body, name) == []
    assert waits(run, f"clock = MockClock()\n{body}") == []


def test_skips_marked_integration_e2e_and_redis_tests(run: Run) -> None:
    code = """
        import time, pytest

        @pytest.mark.integration
        def test_integration():
            time.sleep(1)
            assert saved()

        @pytest.mark.e2e()
        def test_e2e():
            time.sleep(1)
            assert saved()

        @pytest.mark.redis
        def test_redis():
            time.sleep(1)
            assert saved()

        @pytest.mark.integration
        class TestLive:
            def test_inside(self):
                time.sleep(1)
                assert saved()

        @pytest.mark.slow
        def test_unit():
            time.sleep(1)
            assert saved()
    """
    assert found(run, "test-clock", code, "test_main.py") == [27]
    module_marked = (
        "import time, pytest\n"
        "pytestmark = pytest.mark.integration\n"
        "def test_live():\n    time.sleep(1)\n    assert saved()\n"
    )
    assert found(run, "test-clock", module_marked, "test_main.py") == []
    module_list = (
        "import time, pytest\n"
        "pytestmark = [pytest.mark.slow, pytest.mark.redis]\n"
        "def test_live():\n    time.sleep(1)\n    assert saved()\n"
    )
    assert found(run, "test-clock", module_list, "test_main.py") == []

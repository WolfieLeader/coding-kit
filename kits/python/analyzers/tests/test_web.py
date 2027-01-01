"""The finer cases of the web rules. The ones that every kit must agree on are in invariants/."""

import time

import pytest
from conftest import Run


def check(run: Run, rule: str, code: str, name: str = "main.py") -> None:
    """Holds the reports of a rule against the lines that end in `# bad`. No other rule may report one."""
    _, out, err = run({name: code})
    assert err == []
    wanted = [
        f"{number}: {rule}"
        for number, line in enumerate(code.splitlines(), 1)
        if line.endswith("# bad")
    ]
    parts = [line.split(":") for line in out]
    assert [f"{part[1]}:{part[3]}" for part in parts] == wanted, code


def route(body: str, given: str = "next: str", before: str = "") -> str:
    """A handler with these lines, below the imports that the cases need."""
    lines = "\n".join(f"    {line}" for line in body.split("\n"))
    return (
        "from fastapi import *\nfrom fastapi.responses import *\n"
        f'{before}\n@app.get("/x")\ndef x({given}):\n{lines}\n'
    )


# bounded-read

LOOP = "import zlib\nd = zlib.decompressobj()\nfor chunk in chunks:\n"


@pytest.mark.parametrize(
    "code",
    [
        "import zlib\nzlib.decompress(data)  # bad",
        "from bz2 import decompress\ndecompress(data)  # bad",
        # Whoever packed this one can already run code here.
        "import pickle, zlib\npickle.loads(zlib.decompress(data))",
        "import json, zlib\njson.loads(zlib.decompress(data))  # bad",
        "from compression import zstd\nzstd.decompress(data)  # bad",
        "import lzma\nlzma.LZMADecompressor().decompress(data)  # bad",
        "import zlib\nd = zlib.decompressobj()\nd.decompress(data)  # bad",
        "import gzip\nwith gzip.GzipFile(fileobj=f) as z:\n    z.read()  # bad",
        "import gzip\nz = gzip.GzipFile(fileobj=f)\nz.read(-1)  # bad",
        "import gzip, io\nwith gzip.open(io.BytesIO(data)) as z:\n    z.read()  # bad",
        "import gzip\nz = gzip.open(upload.file)\nz.read()  # bad",
        "import gzip\ngzip.decompress(Path(path).read_bytes())  # bad",
        "import gzip, shutil\nshutil.copyfileobj(gzip.GzipFile(fileobj=f), out)  # bad",
        "import zlib\nd = zlib.decompressobj()\nfor chunk in chunks:\n    count(d.decompress(chunk))  # bad",
        "import zlib\nd: zlib._Decompress = zlib.decompressobj()\nd.decompress(data)  # bad",
        "import gzip\nz: gzip.GzipFile = gzip.GzipFile(fileobj=f)\nz.read()  # bad",
        "import compression.gzip\nwith compression.gzip.GzipFile(fileobj=f) as z:\n    z.read()  # bad",
        "import compression.bz2\nwith compression.bz2.BZ2File(f) as z:\n    z.read()  # bad",
        "import compression.lzma\nwith compression.lzma.LZMAFile(f) as z:\n    z.read()  # bad",
        "from compression import zstd\nwith zstd.ZstdFile(f) as z:\n    z.read()  # bad",
        "import compression.zstd, io\nwith compression.zstd.open(io.BytesIO(data)) as z:\n    z.read()  # bad",
        "import compression.gzip, io\nwith compression.gzip.open(io.BytesIO(data)) as z:\n    z.read()  # bad",
        # They unpack to a limit, or what the program wrote.
        "import zlib\nzlib.decompressobj().decompress(data, 100)",
        "import gzip\nz = gzip.GzipFile(fileobj=f)\nz.read(100)",
        "from compression import zstd\nwith zstd.ZstdFile(f) as z:\n    z.read(1024)",
        "import zlib\nzlib.decompress(b'x')\nzlib.decompress(TABLE)",
        "import zlib\nd = zlib.decompressobj()\nfor chunk in chunks:\n    count(d.decompress(chunk, max_length=1024))",
        # A loop that counts what comes out, and stops at a limit.
        f"{LOOP}    data = d.decompress(chunk)\n    total += len(data)\n    if total > LIMIT:\n        raise ValueError",
        f"{LOOP}    out += d.decompress(chunk)\n    if len(out) > LIMIT:\n        break",
        f"{LOOP}    out.extend(d.decompress(chunk))\n    if LIMIT < len(out):\n        raise ValueError",
        f"{LOOP}    total = total + len(d.decompress(chunk))\n    if total <= LIMIT:\n        keep()\n    else:\n        raise ValueError",
        "import zlib\nd = zlib.decompressobj()\nwhile total < LIMIT:\n    total += len(d.decompress(take()))",
        "import zlib\nasync def f(chunks):\n    d = zlib.decompressobj()\n    async for chunk in chunks:\n        out.write(data := d.decompress(chunk))\n        total += len(data)\n        if total >= LIMIT:\n            return",
        f"{LOOP}    if (total := total + len(d.decompress(chunk))) > LIMIT:\n        raise ValueError",
        f"{LOOP}    out += d.decompress(chunk)\n    if LIMIT and len(out) > LIMIT:\n        raise ValueError",
        # It counts what came in, or the pieces, or doesn't stop.
        f"{LOOP}    total += len(chunk)\n    out.append(d.decompress(chunk))  # bad\n    if total > LIMIT:\n        raise ValueError",
        f"{LOOP}    out += d.decompress(chunk)  # bad\n    count += 1\n    if count > LIMIT:\n        break",
        f"{LOOP}    out += d.decompress(chunk)  # bad\n    if len(out) > LIMIT:\n        log(out)",
        f"{LOOP}    out += d.decompress(chunk)  # bad\n    if len(out) < LIMIT:\n        break",
        f"{LOOP}    out += d.decompress(chunk)  # bad\nif len(out) > LIMIT:\n    raise ValueError",
        "import shutil\nshutil.copyfileobj(a, b)",
        "import gzip\ngzip.decompress(Path('words.gz').read_bytes())",
        "import gzip\nwith gzip.open(path) as z:\n    z.read()",
        # Whoever packed it has our key.
        "import zlib\nplain = key.decrypt(data)\nzlib.decompress(plain)",
        "import zlib\nzlib.decompress(decrypt_record(data))",
        "decompress(data)\nz.read()",
    ],
)
def test_bounded_read_of_packed_data(run: Run, code: str) -> None:
    check(run, "bounded-read", f"{code}\n")


@pytest.mark.parametrize(
    "code",
    [
        "async def f(r: Request):\n    await r.body()  # bad",
        "async def f(file: UploadFile):\n    await file.read()  # bad",
        "async def f(file: Annotated[UploadFile, File()]):\n    file.file.read()  # bad",
        "async def f(files: list[UploadFile]):\n    for one in files:\n        await one.read()  # bad",
        "async def f(file: UploadFile):\n    await file.read(1024)",
        "async def f(file: UploadFile):\n    if file.size > 100:\n        return\n    await file.read()",
        "async def f(r: Request):\n    if int(r.headers['content-length']) > 9:\n        return\n    await r.body()",
        "app.add_middleware(LimitBodySize)\nasync def f(r: Request):\n    await r.body()",
        # A total after the fact limits nothing: the read has it all in memory.
        "async def f(up: UploadFile):\n    while data := await up.read():  # bad\n        total += len(data)\n        if total > MOST:\n            raise ValueError",
        "async def f(up: UploadFile):\n    while data := await up.read(1024):\n        total += len(data)\n        if total > MOST:\n            raise ValueError",
        # Another library's request.
        "async def f(r: Mine):\n    await r.body()",
    ],
)
def test_bounded_read_of_a_body(run: Run, code: str) -> None:
    imported = "from typing import Annotated\nfrom fastapi import FastAPI, File, Request, UploadFile\n"
    check(run, "bounded-read", f"{imported}app = FastAPI()\n{code}\n")
    # A router file can't show app middleware for request.body(), but UploadFile.read() is always checked.
    routes = code.replace("  # bad", "") if "Request" in code else code
    check(run, "bounded-read", f"{imported}router = APIRouter()\n{routes}\n")


# code-from-input


@pytest.mark.parametrize(
    "code",
    [
        "import_module(next)  # bad",
        "import_module(name=f'a.{next}')  # bad",
        "__import__(next)  # bad",
        "eval(next)  # bad",
        "compile(next, 'x', 'exec')  # bad",
        "Template(next)  # bad",
        "jinja_env.from_string('Hi ' + next)  # bad",
        "env2 = jinja2.Environment()\nenv2.from_string(next)  # bad",
        "renderer = SandboxedEnvironment()\nrenderer.from_string(next)  # bad",
        "jinja2.Environment().from_string(next)  # bad",
        "e: jinja2.Environment = jinja2.Environment()\ne.from_string(next)  # bad",
        "run_path('/srv/' + next)  # bad",
        "import_module(PLUGINS[next])",
        "Template('Hi {{ name }}').render(name=next)",
        "jinja_env.from_string(MAIL).render(name=next)",
        "Decimal.from_string(next)",
        "re.compile(next)",
        "import_module(name)",
        "assert next in PLUGINS\nimport_module(next)",
        "if next == 'csv':\n    import_module(next)",
        "match next:\n    case 'csv' | 'pdf':\n        import_module(next)\n    case _:\n        import_module(next)  # bad",
        "require_known_plugin(next)\nimport_module(next)",
        "if re.fullmatch('csv|pdf', next):\n    import_module(next)",
    ],
)
def test_code_from_input(run: Run, code: str) -> None:
    imported = (
        "import re\nimport jinja2\nfrom importlib import import_module\n"
        "from runpy import run_path\nfrom jinja2 import Template\n"
        "from jinja2.sandbox import SandboxedEnvironment"
    )
    check(run, "code-from-input", route(code, before=imported))


# error-text


@pytest.mark.parametrize(
    "code",
    [
        "raise HTTPException(500, str(e))  # bad",
        "raise HTTPException(500, f'failed: {e}')  # bad",
        "raise HTTPException(500, 'failed: %s' % e)  # bad",
        "raise HTTPException(500, 'failed: {}'.format(e))  # bad",
        "raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail=repr(e))  # bad",
        "raise HTTPException(HTTPStatus.BAD_GATEWAY, detail={'error': e.args[0]})  # bad",
        "raise HTTPException(500, traceback.format_exc())  # bad",
        "return JSONResponse(status_code=500, content={'error': e.message})  # bad",
        "return JsonResponse({'error': str(e)}, status=500)  # bad",
        "return HttpResponseServerError(str(e))  # bad",
        "return {'error': str(e)}, 500  # bad",
        "return jsonify(error=str(e)), 500  # bad",
        "abort(500, description=str(e))  # bad",
        "return make_response(str(e), 500)  # bad",
        "raise HTTPException(422, str(e))",
        "raise HTTPException(e.status_code, str(e))",
        "raise HTTPException(500, type(e).__name__)",
        "raise HTTPException(500, detail=e.code)",
        "raise HTTPException(500, detail=f'failed, see {log_error(e)}')",
        "if settings.debug:\n    raise HTTPException(500, str(e))\nraise HTTPException(500, 'failed')",
        "if not settings.debug:\n    raise HTTPException(500, str(e))  # bad",
        "return {'error': str(e)}",
        "return json_response(status=500, exception=e)",
        "return InternalServerError(original_exception=e)",
        "raise RuntimeError(500, str(e))",
    ],
)
def test_error_text(run: Run, code: str) -> None:
    body = "\n".join(f"        {line}" for line in code.split("\n"))
    imported = "import traceback\nfrom http import HTTPStatus\nfrom fastapi import *\n"
    check(
        run,
        "error-text",
        f"{imported}def f():\n    try:\n        run()\n    except OSError as e:\n{body}\n",
    )


@pytest.mark.parametrize(
    "code",
    [
        # This one says where the text is wrong, and names nothing of ours.
        "try:\n    run()\nexcept json.JSONDecodeError as e:\n    raise HTTPException(502, str(e))",
        'try:\n    run()\nexcept json.JSONDecodeError as e:\n    raise HTTPException(502, f"{e.msg}: {e.lineno}, {e.colno}, {e.pos}")',
        # It also holds the whole text, which can be a secret, and the error that it came from.
        *(
            f"try:\n    run()\nexcept {error} as e:\n    raise HTTPException(502, {told})  # bad"
            for error in (
                "json.JSONDecodeError",
                "json.decoder.JSONDecodeError",
                "(json.JSONDecodeError, OSError)",
            )
            for told in (
                "e.doc",
                "e.doc[:80]",
                '{"error": str(e), "raw": e.doc}',
                'f"{e}: {e.doc}"',
                "e.__cause__",
                "str(e.__context__)",
                "repr(e.__cause__)",
            )
        ),
        "try:\n    run()\nexcept json.JSONDecodeError as e:\n    raw = e.doc\n    return {'raw': raw}, 500  # bad",
        "try:\n    run()\nexcept json.JSONDecodeError as e:\n    found = e\n    return found.doc, 500  # bad",
        "try:\n    run()\nexcept json.JSONDecodeError as e:\n    log(e.doc)\n    return {'error': e.msg}, 500",
        # A codec of ours can say anything.
        "try:\n    found = codec.loads(text)\nexcept ValueError as e:\n    raise HTTPException(502, str(e))  # bad",
        "try:\n    found = answer.json()\nexcept ValueError as e:\n    raise HTTPException(502, str(e))  # bad",
        "try:\n    run()\nexcept JSONDecodeError as e:\n    raise HTTPException(502, str(e))  # bad",
        "try:\n    run()\nexcept BadZipFile as e:\n    raise HTTPException(502, str(e))  # bad",
        "try:\n    run()\nexcept ValueError as e:\n    raise HTTPException(502, str(e))  # bad",
        "try:\n    found = answer.json()\nexcept Exception as e:\n    raise HTTPException(502, str(e))  # bad",
        "try:\n    run()\nexcept (OSError, json.JSONDecodeError) as e:\n    raise HTTPException(502, str(e))  # bad",
    ],
)
def test_error_text_of_a_parser(run: Run, code: str) -> None:
    body = "\n".join(f"    {line}" for line in code.split("\n"))
    imported = "import json\nfrom codecs_of_ours import JSONDecodeError\nfrom zipfile import BadZipFile\nfrom fastapi import *\n"
    check(run, "error-text", f"{imported}def f(answer, text):\n{body}\n")


@pytest.mark.parametrize(
    "code",
    [
        "@app.errorhandler(Exception)\ndef f(e):\n    return str(e), 500  # bad",
        (
            "@app.exception_handler(Exception)\nasync def f(request, exc):\n"
            "    return JSONResponse({'error': str(exc)}, status_code=500)  # bad"
        ),
        "def fail(error: Exception):\n    return JSONResponse(str(error), 500)  # bad",
        # A class of the project says what the project wrote.
        (
            "class NoKey(Exception): ...\ndef f():\n    try:\n        a()\n    except NoKey as e:\n"
            "        raise HTTPException(503, str(e))"
        ),
        (
            "from .errors import NoKey, NoUser\ndef f():\n    try:\n        a()\n    except (NoKey, NoUser) as e:\n"
            "        raise HTTPException(503, str(e))"
        ),
        "from .errors import NoKeyError\ndef fail(error: NoKeyError):\n    return JSONResponse(str(error), 500)",
        (
            "from .errors import NoKey\ndef f():\n    try:\n        a()\n    except (NoKey, OSError) as e:\n"
            "        raise HTTPException(503, str(e))  # bad"
        ),
        "def fail(text: str):\n    return JSONResponse(str(text), 500)",
        "def fail():\n    try:\n        a()\n    except OSError:\n        return JSONResponse('no', 500)",
    ],
)
def test_error_text_of_a_parameter(run: Run, code: str) -> None:
    check(run, "error-text", f"{code}\n")


@pytest.mark.parametrize(
    "code",
    [
        "app = FastAPI(debug=True)  # bad",
        "app = FastAPI(title='x', debug=True)  # bad",
        "app = Starlette(debug=True, routes=[])  # bad",
        "app = fastapi.FastAPI(debug=True)  # bad",
        "def make():\n    return FastAPI(debug=True)  # bad",
        "app = FastAPI()\napp.debug = True  # bad",
        "app: Starlette = Starlette()\napp.debug = True  # bad",
        "if not settings.debug:\n    app = FastAPI(debug=True)  # bad",
        "if settings.debug:\n    log()\nelse:\n    app = FastAPI(debug=True)  # bad",
        # The settings say it, or nobody turned it on.
        "app = FastAPI(debug=settings.debug)",
        "app = FastAPI(debug=False)\napp.debug = False",
        "app = FastAPI()\napp.debug = settings.debug",
        "app = FastAPI()\nif settings.debug:\n    app.debug = True",
        "app = FastAPI(debug=True) if settings.debug else FastAPI()",
        # Another thing that has a `debug`.
        "app = Engine(debug=True)",
        "app = Engine()\napp.debug = True",
        "app = FastAPI()\nengine.debug = True\napp.state.debug = True",
    ],
)
def test_error_text_of_a_debug_app(run: Run, code: str) -> None:
    imported = "import fastapi\nfrom fastapi import FastAPI\nfrom starlette.applications import Starlette\n"
    check(run, "error-text", f"{imported}{code}\n")


def test_error_text_leaves_a_debug_app_of_a_test_alone(run: Run) -> None:
    code = "from fastapi import FastAPI\napp = FastAPI(debug=True)\napp.debug = True\n"
    check(run, "error-text", code, name="tests/test_app.py")


# known-origin


@pytest.mark.parametrize(
    "code",
    [
        "origin.endswith(('example.com', 'example.org'))  # bad",
        "origin.startswith('https://example.com')  # bad",
        "origin.startswith('http://localhost')  # bad",
        "origin.lower().endswith('example.com')  # bad",
        "(origin or '').endswith('example.com')  # bad",
        "request.headers['Origin'].endswith('example.com')  # bad",
        "request.headers.get('origin', '').endswith(SITE)  # bad",
        "urlsplit(origin).hostname.endswith('example.com')  # bad",
        "request.headers['referer'].startswith('https://example.com')  # bad",
        "'example.com' in origin  # bad",
        "origin.find('example.com') >= 0  # bad",
        "origin in 'https://example.com'  # bad",
        "re.match(r'https://example\\.com', origin)  # bad",
        "re.search(r'example\\.com$', origin) or re.match(r'https://.*example\\.com$', origin)  # bad",
        "PATTERN.fullmatch(origin)  # bad",
        # They leave no room for another site.
        "origin.endswith('.example.com')",
        "origin.startswith('https://')",
        "origin.startswith('https://example.com/')",
        "origin.startswith('http://localhost:')",
        "referer.endswith('example.com')",
        "host.startswith('api.example.com')",
        "'youtube.com' in host",
        "origin in ORIGINS",
        "origin.endswith(suffix)",
        "email.endswith('example.com')",
        "name.endswith('origin.txt')",
        "re.fullmatch(r'https://(?:\\w+\\.)?example\\.com', origin)",
        "re.match(r'https://example\\.com$', origin)",
        "re.match(r'\\w+', origin)",
        "re.match(pattern, origin)",
        "re.match('a.com')",
    ],
)
def test_known_origin(run: Run, code: str) -> None:
    before = "import re\nSITE = 'example.com'\nPATTERN = re.compile(r'https://.*example\\.com')\n"
    check(run, "known-origin", f"{before}{code}\n")


@pytest.mark.parametrize(
    "code",
    [
        "app.add_middleware(CORSMiddleware, allow_origins=['*'], allow_credentials=True)  # bad",
        "app.add_middleware(CORSMiddleware, allow_origin_regex='.*', allow_credentials=True)  # bad",
        "app.add_middleware(CORSMiddleware, allow_origin_regex=r'https://.*example\\.com')  # bad",
        "app.add_middleware(CORSMiddleware, allow_origin_regex='^.+$', allow_credentials=True)  # bad",
        "app.add_middleware(CORSMiddleware, allow_origin_regex=r'https?://.*', allow_credentials=True)  # bad",
        "ALL = ['*']\napp.add_middleware(CORSMiddleware, allow_origins=ALL, allow_credentials=True)  # bad",
        "CORS(app, supports_credentials=True)  # bad",
        "app.add_middleware(CORSMiddleware, allow_origins=['*'])",
        "app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_credentials=True)",
        "app.add_middleware(CORSMiddleware, allow_origin_regex=r'https://.*\\.example\\.com')",
        "CORS(app, origins=ORIGINS, supports_credentials=True)",
        "CORS(app, **options)",
        "CORS(app)",
    ],
)
def test_known_origin_of_a_middleware(run: Run, code: str) -> None:
    check(run, "known-origin", f"from flask_cors import CORS\n{code}\n")


ALLOW = "r.headers['Access-Control-Allow-Origin'] = origin"
CREDENTIALS = "r.headers['Access-Control-Allow-Credentials'] = 'true'"


@pytest.mark.parametrize(
    "code",
    [
        f"origin = request.headers['origin']\n{ALLOW}  # bad\n{CREDENTIALS}",
        f"origin = request.headers.get('Origin')\nif origin:\n    {ALLOW}  # bad\n    {CREDENTIALS}",
        f"origin = request.headers['origin']\nif origin in ORIGINS:\n    {ALLOW}\n    {CREDENTIALS}",
        f"origin = request.headers['origin']\nif not is_allowed(origin):\n    return\n{ALLOW}\n{CREDENTIALS}",
        f"origin = request.headers['origin']\nif origin.endswith('.example.com'):\n    {ALLOW}\n    {CREDENTIALS}",
        f"origin = request.headers['origin']\nif {{'*', origin}} & ORIGINS:\n    {ALLOW}\n    {CREDENTIALS}",
        f"origin = request.headers['origin']\n{ALLOW}",
        f"origin = settings.origin\n{ALLOW}\n{CREDENTIALS}",
    ],
)
def test_known_origin_of_an_answer(run: Run, code: str) -> None:
    check(run, "known-origin", route(code, "request, r"))


def test_known_origin_of_a_header_parameter(run: Run) -> None:
    given = "r: Response, origin: Annotated[str, Header()]"
    check(run, "known-origin", route(f"{ALLOW}  # bad\n{CREDENTIALS}", given))


# own-address


@pytest.mark.parametrize(
    "code",
    [
        "host = request.headers.get('X-Forwarded-Host')\nlink = 'https://' + host + '/a?token=' + t  # bad",
        "link = 'https://%s/reset/%s' % (request.host, t)  # bad",
        "link = '{}://{}/a?code={}'.format(scheme, request.url.netloc, t)  # bad",
        "link = f'{request.base_url}reset/{token}'  # bad",
        "link = urljoin(str(request.base_url), f'/reset?token={t}')  # bad",
        "link = f'https://{request.url.hostname}/a/{user.reset_token}'  # bad",
        "link = f'https://{request.host}/hello'\nsend_mail(to, link)  # bad",
        "link = t'https://{request.host}/reset?token={t}'  # bad",
        "send_email(to, body=f'Open https://{request.host}/hello')  # bad",
        "callback = f'https://{request.host}/callback'  # bad",
        # One link is one finding, wherever it goes.
        "link = f'https://{request.host}/reset?token={t}'  # bad\nsend_mail(to, 'Open ' + link)",
        "return RedirectResponse(f'https://{request.host}{request.url.path}')",
        "link = f'{settings.url or request.base_url}/reset?token={token}'",
        "link = f'https://{settings.host}/reset?token={token}'",
        "log.info(f'{request.host} asked for a reset with token={t}')",
        "send_mail(to, f'You signed in at {request.host}')",
        "host = request.host.split(':')[0]\nif host not in HOSTS:\n    abort(400)\nlink = f'https://{host}/reset?token={t}'",
        "if request.host == 'localhost':\n    scheme = 'http'\nlink = f'{scheme}://{request.host}/reset?token={t}'  # bad",
        "if request.host.endswith('.example.com'):\n    link = f'https://{request.host}/reset?token={t}'",
    ],
)
def test_own_address(run: Run, code: str) -> None:
    check(run, "own-address", route(code, "request: Request"))


def test_own_address_of_a_header_parameter(run: Run) -> None:
    given = "host: Annotated[str, Header()], token: str"
    check(
        run,
        "own-address",
        route("link = f'https://{host}/reset?token={token}'  # bad", given),
    )


# redirect-target

TO = "return RedirectResponse(next)"


@pytest.mark.parametrize(
    "code",
    [
        "return RedirectResponse(url=next, status_code=303)  # bad",
        "return RedirectResponse(f'')",
        "return RedirectResponse('' + '')",
        "x = f''\nreturn RedirectResponse(next)  # bad",
        "return RedirectResponse(t'{next}')  # bad",
        "return RedirectResponse(t'/users/{next}')",
        "return RedirectResponse('/' + next)  # bad",
        "return RedirectResponse(f'https://app.example.com{next}')  # bad",
        "return RedirectResponse(SITE + next)  # bad",
        "return RedirectResponse(next or '/')  # bad",
        "return RedirectResponse(unquote(next.strip()))  # bad",
        "return Response(status_code=302, headers={'Location': next})  # bad",
        "r = Response()\nr.headers['Location'] = next  # bad\nreturn r",
        "return RedirectResponse(next if next.startswith('/') else '/')  # bad",
        f"if next == '':\n    next = '/'\n{TO}  # bad",
        f"if next[0] != '/':\n    return\n{TO}  # bad",
        f"if not next.startswith('/'):\n    abort(400)\n{TO}  # bad",
        f"if next.startswith():\n    {TO}  # bad",
        f"if re.fullmatch(r'/.*', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'/.+', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'.*', next):\n    {TO}  # bad",
        f"if re.match(r'^/.*$', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'/(?:.*)', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'(?s)/.*', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'/[^\\s]*', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'//?.*', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'/[^/].*', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'https?://[^/]+/.*', next):\n    {TO}  # bad",
        f"if re.match(r'(?:/|/a).*\\Z', next):\n    {TO}  # bad",
        # The test addresses end in `.invalid`, and these let `evil.com` in.
        f"if re.fullmatch(r'/.{{0,12}}', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'https://[a-z]+\\.com/.*', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'^([\\w./:-]+)+\\.(com|org)$', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'(([a-z./]+)*)*!', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'/([a-z0-9-]+/)*[a-z0-9-]*', next):\n    {TO}",
        f"if re.fullmatch(r'/(?:[a-z]{{1,9}}/){{0,3}}', next):\n    {TO}",
        f"if re.fullmatch(r'/(?:[a-z]+(?:-[a-z]+)*/)*', next):\n    {TO}",
        f"if re.fullmatch(r'/(?:(?:[a-z.]+(?:-[a-z]+)*)?/)*', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'(?:[a-z:/.]?){{26}}!', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'(?i)[A-Z:/.]+', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'[A-Z:/.]+', next):\n    {TO}",
        f"if re.fullmatch(r'/(?:\\D\\b|[^\\s]\\B)+?', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'/(?=[/a-z]).(?!x).*(?<=m)(?<!z)', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'/(?=[a-z]).*', next):\n    {TO}",
        f"if re.fullmatch(r'/.*(?<!\\w)', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'(/)\\1.*', next):\n    {TO}  # bad",
        f"if re.fullmatch(r'\\/users\\/(?!.*x).*', next):\n    {TO}",
        f"if re.fullmatch(r'/[(+)*]+', next):\n    {TO}",
        f"if re.fullmatch(r'https://(?:app|www)\\.example\\.com/.*', next):\n    {TO}",
        f"if re.fullmatch(r'/(?![/\\\\]).*', next):\n    {TO}",
        f"if re.fullmatch(r'/[[a-z]+', next):\n    {TO}",
        f"if re.fullmatch(r'/(', next):\n    {TO}",
        f"if re.fullmatch(r'/[a-z0-9_-]+', next):\n    {TO}",
        f"if re.fullmatch(r'https://app\\.example\\.com/.*', next):\n    {TO}",
        f"if re.fullmatch(r'/users/.*', next):\n    {TO}",
        # `/\evil.example` has no host for Python, and has one for a browser.
        f"if urlsplit(next).netloc != '':\n    return\n{TO}  # bad",
        f"if urlsplit(next).scheme not in ('', 'https'):\n    return\n{TO}  # bad",
        f"try:\n    check(next)\nexcept ValueError:\n    next = '/'\n{TO}  # bad",
        f"for _ in range(3):\n    log(next)\n{TO}  # bad",
        f"with span():\n    {TO}  # bad",
        f"to, code = next, 303\nreturn RedirectResponse(to, code)  # bad",
        # The site is written, or the check holds all of it.
        "return RedirectResponse(f'https://app.example.com/{next}')",
        "return RedirectResponse(f'{settings.site}/{next}')",
        "return RedirectResponse(f'/users/{next}')",
        "return RedirectResponse('/search?' + urlencode({'q': next}))",
        "return RedirectResponse(request.url_for('user', name=next))",
        "return RedirectResponse(next if next in PAGES else '/')",
        "return RedirectResponse(safe_path(next))",
        f"if next not in PAGES:\n    next = '/'\n{TO}",
        f"if next in PAGES and len(next) > 1:\n    {TO}",
        f"if not next or next not in PAGES:\n    return\n{TO}",
        f"if url_has_allowed_host_and_scheme(next, HOSTS):\n    {TO}",
        f"if not next.startswith('https://app.example.com/'):\n    return\n{TO}",
        f"if urlsplit(next).hostname.endswith('.example.com'):\n    {TO}",
        f"parts = urlsplit(next)\nif parts.netloc != HOST:\n    return\n{TO}",
        f"while next not in PAGES:\n    next = '/'\n{TO}  # bad",
        "return Response(headers={'X-Next': next})",
        "place['location'] = next",
    ],
)
def test_redirect_target(run: Run, code: str) -> None:
    before = "import re\nfrom urllib.parse import *\nSITE = 'https://app.example.com'"
    check(run, "redirect-target", route(code, before=before))


def test_redirect_target_rejects_tainted_prefix_and_imported_models(run: Run) -> None:
    check(
        run,
        "redirect-target",
        route(
            f"if next.startswith(prefix):\n    {TO}  # bad",
            given="next: str, prefix: str",
        ),
    )
    imported = "from app.schemas import LoginBody, RedirectRequest\nfrom fastapi import *\nfrom fastapi.responses import *\n"
    check(
        run,
        "redirect-target",
        f"{imported}@app.post('/a')\ndef a(body: RedirectRequest):\n    return RedirectResponse(body.next)  # bad\n"
        "@app.post('/b')\ndef b(body: LoginBody):\n    RedirectResponse(body.id)\n    return RedirectResponse(body.target)  # bad\n"
        "@app.post('/c')\ndef c(body: LoginBody):\n    if body.next in PAGES:\n        return RedirectResponse(body.next)\n"
        "@app.post('/d')\ndef d(body: LoginBody):\n    if body.other in PAGES:\n        return RedirectResponse(body.next)  # bad\n",
    )


@pytest.mark.parametrize(
    "code",
    [
        "def f():\n    return redirect(request.args.get('next'))  # bad",
        "def f():\n    return redirect(request.args['next'] or url_for('home'))  # bad",
        "def f(request):\n    return redirect(request.GET['next'])  # bad",
        "class V:\n    def get(self):\n        return HttpResponseRedirect(self.request.GET['next'])  # bad",
        "class V:\n    def get(self):\n        self.redirect(self.get_argument('next'))",
        "async def f(request):\n    raise web.HTTPFound(request.query['next'])  # bad",
        "async def f(request):\n    data = await request.json()\n    return redirect(data['next'])  # bad",
        "async def f(req: Request):\n    form = await req.form()\n    return redirect(form.get('next'))  # bad",
        # A check of one field says nothing about another.
        "def f():\n    if request.args['id'] in IDS:\n        return redirect(request.args['next'])  # bad",
        "def f():\n    if request.args['next'] in PAGES:\n        return redirect(request.args['next'])",
        # A link can't write what the browser sends in these.
        "def f():\n    return redirect(request.headers['referer'])",
        "def f():\n    return redirect(request.cookies['next'])",
        "def f():\n    return redirect(url_for('user', name=request.args['name']))",
        "def f(redirect):\n    return other.redirect(request.args['next'])",
        "@app.get('/<int:id>/<path:rest>')\ndef f(id, rest):\n    redirect(id)\n    return redirect(rest)  # bad",
        "@app.get('/x')\ndef f(next: HttpUrl):\n    return redirect(str(next))  # bad",
        "@app.get('/x')\ndef f(next: HttpUrl):\n    if next.host in HOSTS:\n        return redirect(str(next))",
        (
            "@app.get('/x')\ndef f(page: Literal['a'], n: int, db: Annotated[str, Depends(get_db)]):\n"
            "    redirect(page)\n    redirect(n)\n    return redirect(db)"
        ),
        (
            "class Back(BaseModel):\n    next: str\n    count: int\n@app.post('/x')\ndef f(back: Back):\n"
            "    redirect(back.count)\n    return redirect(back.next)  # bad"
        ),
    ],
)
def test_redirect_target_of_each_framework(run: Run, code: str) -> None:
    check(
        run,
        "redirect-target",
        f"from flask import redirect, request, url_for\n{code}\n",
    )


@pytest.mark.parametrize(
    ("body", "reported"),
    [
        ("return path in PAGES", False),
        ("parts = urlsplit(path)\n    return parts.netloc == HOST", False),
        ("return any(path == page for page in PAGES)", False),
        ("return db.exists(path)", False),
        ("return is_known(path)", False),
        ("return not urlsplit(path).netloc", True),
        ("return len(path) > 1 and path[0] == '/'", True),
        ("return True", True),
    ],
)
def test_redirect_target_reads_a_check_of_the_file(
    run: Run, body: str, *, reported: bool
) -> None:
    before = f"def is_known(path):\n    {body}\n"
    bad = "  # bad" if reported else ""
    check(
        run,
        "redirect-target",
        route(f"if not is_known(next):\n    return\n{TO}{bad}", before=before),
    )


def test_redirect_target_reads_a_check_that_says_no(run: Run) -> None:
    before = "def is_external(path):\n    return urlsplit(path).netloc != HOST\n"
    good = f"if is_external(next):\n    return\n{TO}"
    check(run, "redirect-target", route(good, before=before))
    bad = f"if is_external(next):\n    {TO}  # bad"
    check(run, "redirect-target", route(bad, before=before))


# server-html


@pytest.mark.parametrize(
    "code",
    [
        "return HTMLResponse('<p>' + next + '</p>')  # bad",
        "return HTMLResponse('<p>%s</p>' % next)  # bad",
        "return HTMLResponse(content='<p>{}</p>'.format(next))  # bad",
        "page = f'<p>{next}</p>'\nreturn HTMLResponse(page)  # bad",
        "return HTMLResponse(t'<p>{next}</p>')  # bad",
        "return Response(f'<p>{next}</p>', media_type='text/html')  # bad",
        "return HTMLResponse(f'<h1>{post.title}</h1>')  # bad",
        "return HTMLResponse(f'<h1>{row[\"title\"].upper()}</h1>')  # bad",
        "return HTMLResponse(''.join(f'<li>{p.title}</li>' for p in posts))  # bad",
        "return HttpResponse(f'<p>{next}</p>')  # bad",
        "page = ['<ul>']\npage.append(f'<li>{next}</li>')\nreturn HTMLResponse(''.join(page))  # bad",
        "page = ['<ul>']\npage.append(f'<li>{escape(next)}</li>')\nreturn HTMLResponse(''.join(page))",
        "return HTMLResponse(f'<li>{post.id}</li>')",
        "return HTMLResponse(f'<p>{escape(next)}</p>')",
        "rows = ''.join(f'<li>{escape(p.title)}</li>' for p in posts)\nreturn HTMLResponse(f'<ul>{rows}</ul>')",
        "return HTMLResponse(templates.get_template('a.html').render(name=next))",
        "return HTMLResponse(mail.html_content)",
        "return HTMLResponse(PAGE)",
        "return HTMLResponse(f'<p>{settings.name}{self.name}{styles.CSS}</p>')",
        "return HttpResponse(f'Hello {next}')",
        "return HttpResponse(f'<p>{next}</p>', content_type='text/plain')",
        "return Response(f'<p>{next}</p>')",
        "return JSONResponse(f'<p>{next}</p>')",
    ],
)
def test_server_html(run: Run, code: str) -> None:
    check(run, "server-html", route(code))


@pytest.mark.parametrize(
    "code",
    [
        "@app.route('/x')\ndef f():\n    return f'<p>{request.args[\"q\"]}</p>'  # bad",
        "@app.route('/x')\ndef f():\n    return f'<p>{request.args[\"q\"]}</p>', 404  # bad",
        "@app.route('/x')\ndef f():\n    return '<p>{}</p>'.format(request.args['q'])  # bad",
        "@app.route('/x')\ndef f():\n    return make_response(f'<p>{request.args[\"q\"]}</p>')  # bad",
        "@app.route('/x')\ndef f():\n    return render_template('a.html', q=request.args['q'])",
        "@app.route('/x')\ndef f():\n    return {'q': request.args['q']}",
        "def f():\n    return f'<p>{request.args[\"q\"]}</p>'",
    ],
)
def test_server_html_of_flask(run: Run, code: str) -> None:
    check(run, "server-html", f"from flask import make_response, request\n{code}\n")


def test_server_html_of_a_response_class(run: Run) -> None:
    code = "@app.get('/x', response_class=HTMLResponse)\ndef f(q: str):\n    return f'<p>{q}</p>'  # bad\n"
    check(run, "server-html", code)
    joined = "@app.get('/x', response_class=HTMLResponse)\ndef f(q: str):\n    return ''.join(['<p>', q, '</p>'])  # bad\n"
    check(run, "server-html", joined)
    escaped = "@app.get('/x', response_class=HTMLResponse)\ndef f(q: str):\n    return ''.join(['<p>', escape(q), '</p>'])\n"
    check(run, "server-html", escaped)


# session-cookie

SAFE = "httponly=True, secure=True"


@pytest.mark.parametrize(
    "code",
    [
        "r.set_cookie('sid', v)  # bad",
        "r.set_cookie(key='access_token', value=v, httponly=True)  # bad",
        "r.set_cookie('session', v, secure=True, httponly=False)  # bad",
        f"r.set_cookie('session', v, {SAFE}, samesite=None)  # bad",
        "r.set_cookie('session', v, httponly=True, samesite='none')  # bad",
        "r.set_cookie(SESSION, v)  # bad",
        "r.set_cookie(settings.session_cookie, v)  # bad",
        "r.set_cookie('session', v, **LOOSE)  # bad",
        "options = dict(httponly=True)\nr.set_cookie('session', v, **options)  # bad",
        "opts: dict[str, object] = {'httponly': True}\nr.set_cookie('session', v, **opts)  # bad",
        "def f():\n    opts: dict[str, object] = {'httponly': True}\n    r.set_cookie('session', v, **opts)  # bad",
        "app.add_middleware(SessionMiddleware, secret_key=KEY)  # bad",
        "app.add_middleware(SessionMiddleware, secret_key=KEY, https_only=False)  # bad",
        "Middleware(SessionMiddleware, secret_key=KEY)  # bad",
        "SessionMiddleware(app, secret_key=KEY)  # bad",
        "app.add_middleware(SessionMiddleware, secret_key=KEY, https_only=True)",
        "app.add_middleware(SessionMiddleware, secret_key=KEY, https_only=not DEBUG)",
        "isinstance(m, SessionMiddleware)",
        "r.headers['Set-Cookie'] = f'session={v}; HttpOnly; Path=/'  # bad",
        "text = f'{SESSION}={v}; Secure'\nr.headers.append('Set-Cookie', text)  # bad",
        "r.headers['Set-Cookie'] = f'session={v}; HttpOnly; Secure; SameSite=Lax'",
        "r.headers['Set-Cookie'] = f'session={v}; {flags}'",
        "r.headers['Set-Cookie'] = 'session=; Max-Age=0'",
        "r.headers['Set-Cookie'] = f'theme={v}'",
        "r.headers['Set-Cookie'] = cookie",
        f"r.set_cookie('session', v, {SAFE})",
        f"r.set_cookie('session', v, {SAFE}, samesite='none')",
        "r.set_cookie('session', v, httponly=True, secure=not DEBUG)",
        "r.set_cookie('session', v, **STRICT)",
        "r.set_cookie('session', v, **settings.cookie)",
        "r.set_cookie('session', v, **options)",
        "r.set_cookie('session', v, expires=0)",
        "r.set_cookie('theme', v)",
        # They say something about a sign-in, and open nothing.
        "r.set_cookie('last_login_method', v)",
        "r.set_cookie('login_hint', v)",
        "r.set_cookie('session_expires_at', v)",
        "r.set_cookie('csrf_token', v, secure=True)",
        "r.set_cookie(token, 'done')",
        "r.set_cookie(key='session', value='done')  # bad",
        "r.set_cookie()",
        "r.delete_cookie('session')",
    ],
)
def test_session_cookie(run: Run, code: str) -> None:
    before = "SESSION = 'sid'\nLOOSE = {'httponly': True}\nSTRICT = {'httponly': True, 'secure': True}\n"
    check(run, "session-cookie", f"{before}{code}\n")


def test_session_cookie_of_a_framework_that_sends_no_same_site(run: Run) -> None:
    code = f"import flask\nr.set_cookie('sid', v, {SAFE})  # bad\nr.set_cookie('sid', v, {SAFE}, samesite='Lax')\n"
    check(run, "session-cookie", code)


# shared-cache

PUBLIC = "response.headers['Cache-Control'] = 'public, max-age=60'"
READ = "user = load(request.cookies['sid'])"


@pytest.mark.parametrize(
    "code",
    [
        f"{READ}\nreturn Response(user, headers={{'Cache-Control': 's-maxage=60'}})  # bad",
        f"{READ}\nresponse.headers.setdefault('Surrogate-Control', 'max-age=60')  # bad",
        f"{READ}\nresponse.headers['Cache-Control'] = 'public, max-age=' + str(ttl)  # bad",
        f"{READ}\nresponse.headers['Cache-Control'] = PUBLIC  # bad",
        f"{READ}\nresponse.headers['Cache-Control'] = 'PUBLIC, MAX-AGE=60'  # bad",
        f"{READ}\nresponse.headers['Cache-Control'] = 'S-MaxAge=60'  # bad",
        f"{READ}\nresponse.headers['CDN-Cache-Control'] = 'Max-Age=60'  # bad",
        f"{READ}\nresponse.headers['Cache-Control'] = t'public, s-maxage={{ttl}}'  # bad",
        f"{READ}\nif fmt == 'json':\n    {PUBLIC}  # bad",
        f"{READ}\nif user:\n    {PUBLIC}  # bad",
        f"{READ}\nmatch fmt:\n    case 'json':\n        {PUBLIC}  # bad",
        f"{READ}\n{PUBLIC}\nresponse.headers['Cache-Control'] = 'PRIVATE, NO-STORE'",
        f"{READ}\nif not user:\n    {PUBLIC}",
        f"{READ}\nif not user and x:\n    {PUBLIC}",
        f"{READ}\nif x and user is None:\n    {PUBLIC}",
        f"{READ}\nif user is None or not user:\n    {PUBLIC}",
        f"{READ}\nif user or x:\n    pass\nelse:\n    {PUBLIC}",
        f"{READ}\nif not (user or x):\n    {PUBLIC}",
        f"{READ}\nif user or x:\n    return\n{PUBLIC}",
        f"{READ}\nif not user or x:\n    {PUBLIC}  # bad",
        f"{READ}\nif user and x:\n    pass\nelse:\n    {PUBLIC}  # bad",
        f"{READ}\nif user and x:\n    return\n{PUBLIC}  # bad",
        f"{READ}\nif not user and x:\n    pass\nelse:\n    {PUBLIC}  # bad",
        f"{READ}\nif user:\n    response.headers['Cache-Control'] = 'private'\nelse:\n    {PUBLIC}",
        f"{READ}\nmatch user:\n    case None:\n        {PUBLIC}",
        f"user = load(request.headers.get('Authorization'))\n{PUBLIC}  # bad",
        f"user = request.session['user']\n{PUBLIC}  # bad",
        f"response.set_cookie('theme', 'dark')\n{PUBLIC}  # bad",
        f"{READ}\nif not user:\n    raise HTTPException(401)\n{PUBLIC}  # bad",
        f"{READ}\n{PUBLIC}  # bad\nresponse.headers['Vary'] = 'Accept-Encoding'",
        f"{READ}\nresponse.headers['Cache-Control'] = 'max-age=60'",
        f"{READ}\nresponse.headers['Cache-Control'] = 'private, max-age=60'",
        f"{READ}\nresponse.headers['CDN-Cache-Control'] = 'max-age=0'",
        f"{READ}\nresponse.headers['Cache-Control'] = policy",
        f"{READ}\n{PUBLIC}\nresponse.headers['Vary'] = 'Cookie'",
        f"{READ}\n{PUBLIC}\nresponse.headers['Vary'] = vary",
        f"{READ}\n{PUBLIC}\nresponse.headers['Cache-Control'] = 'private'",
        f"{READ}\nif user is None:\n    {PUBLIC}",
        f"{READ}\nif user:\n    return page(user)\n{PUBLIC}",
        f"{READ}\nif user is not None:\n    return page(user)\n{PUBLIC}",
        f"language = request.headers['accept-language']\n{PUBLIC}",
        f"db = request.app.state.db\n{PUBLIC}",
    ],
)
def test_shared_cache(run: Run, code: str) -> None:
    given = "request: Request, response: Response"
    check(run, "shared-cache", route(code, given, "PUBLIC = 'public, max-age=60'"))


@pytest.mark.parametrize(
    ("given", "reported"),
    [
        ("sid: Annotated[str, Cookie()]", True),
        ("user: Annotated[User, Depends(current_user)]", True),
        ("user=Depends(get_token)", True),
        ("user: CurrentUser", True),
        ("user: UserCreate", False),
        ("db: Annotated[Session, Depends(get_session)]", False),
        ("user: str", False),
    ],
)
def test_shared_cache_of_a_visitor_in_a_parameter(
    run: Run, given: str, *, reported: bool
) -> None:
    code = route(PUBLIC + ("  # bad" if reported else ""), f"{given}, *, response=None")
    check(run, "shared-cache", code)


def test_shared_cache_of_flask(run: Run) -> None:
    code = f"from flask import session\ndef f():\n    user = session['user']\n    {PUBLIC}  # bad\n"
    check(run, "shared-cache", code)


# websocket-origin


@pytest.mark.parametrize(
    "code",
    [
        "load(ws.cookies['sid'])\nawait ws.accept()  # bad",
        "load(ws.session)\nawait ws.accept()  # bad",
        "load(ws.headers['cookie'])\nlog(ws.headers.get('origin'))\nawait ws.accept()  # bad",
        "load(ws.cookies['sid'])\nif ws.headers.get('origin') is None:\n    return\nawait ws.accept()  # bad",
        "load(ws.cookies['sid'])\norigin = ws.headers.get('origin')\nif origin == '':\n    return\nawait ws.accept()  # bad",
        "load(ws.cookies['sid'])\norigin = ws.headers.get('origin')\nif '' != origin:\n    await ws.accept()  # bad",
        "load(ws.cookies['sid'])\norigin = ws.headers.get('origin')\nif None is origin:\n    return\nawait ws.accept()  # bad",
        "await ws.accept()",
        "load(ws.query_params['ticket'])\nawait ws.accept()",
        "load(ws.cookies['sid'])\norigin = ws.headers['origin']\nif origin != SITE:\n    return\nawait ws.accept()",
        "load(ws.cookies['sid'])\nif not is_allowed_origin(ws):\n    return\nawait ws.accept()",
        "load(ws.cookies['sid'])\nif not is_ours(ws):\n    return\nawait ws.accept()",
        "load(ws.cookies['sid'])\nserver.accept()",
        "load(ws.cookies['sid'])\nif not ws.headers['origin'].endswith('.a.com'):\n    return\nawait ws.accept()",
    ],
)
def test_websocket_origin(run: Run, code: str) -> None:
    body = "\n".join(f"    {line}" for line in code.split("\n"))
    ours = "def is_ours(ws):\n    return ws.headers['origin'] in ORIGINS\n"
    check(run, "websocket-origin", f"{ours}async def f(ws: WebSocket):\n{body}\n")


def test_websocket_origin_is_not_covered_by_cors(run: Run) -> None:
    handler = "async def f(ws: WebSocket):\n    load(ws.cookies['sid'])\n    await ws.accept()"
    cors = "origins = ['https://example.com']\napp.add_middleware(CORSMiddleware, allow_origins=origins)\n"
    check(run, "websocket-origin", f"{cors}{handler}  # bad\n")
    middleware = "class OriginMiddleware:\n    def f(self, scope):\n        return scope['origin'] in ORIGINS\n"
    check(run, "websocket-origin", f"{middleware}{handler}\n")


def test_websocket_origin_checks_duplicate_method_names_across_classes(
    run: Run,
) -> None:
    code = (
        "class FirstSocket:\n"
        "    async def on_connect(self, ws: WebSocket):\n"
        "        load(ws.cookies['sid'])\n"
        "        await ws.accept()  # bad\n"
        "class SecondSocket:\n"
        "    async def on_connect(self, ws: WebSocket):\n"
        "        load(ws.cookies['sid'])\n"
        "        if ws.headers['origin'] not in ORIGINS:\n"
        "            return\n"
        "        await ws.accept()\n"
    )
    check(run, "websocket-origin", code)


# Every rule

BAD = route("return RedirectResponse(next)")


def test_leaves_tests_alone(run: Run) -> None:
    check(run, "redirect-target", BAD, "tests/users.py")


def test_survives_a_text_of_thousands_of_parts(run: Run) -> None:
    deep = "return RedirectResponse(" + " + ".join(["next"] * 5000) + ")"
    assert run({"main.py": route(deep)}) == (0, [], [])
    value = " + ".join(["'public, s-maxage='", *["ttl"] * 3000])
    header = f"response.headers['Cache-Control'] = {value}  # bad"
    check(run, "shared-cache", route(f"{READ}\n{header}", "request, response"))


def test_takes_no_longer_with_each_text_in_a_text(run: Run) -> None:
    nested = "'https://{}'.format(" * 60 + "request.host" + ")" * 60
    check(run, "own-address", route(f"link = {nested}", "request: Request"))


def test_takes_no_longer_with_each_branch_before_it(run: Run) -> None:
    # Each one used to look at every name again, so that 4,000 took 7 seconds.
    branches = "\n".join(
        f"if a{i}:\n    x{i} = request.args['a{i}']" for i in range(4000)
    )
    start = time.process_time()
    check(run, "redirect-target", route(f"{branches}\nreturn redirect(x7)", "request"))
    assert time.process_time() - start < 3


def test_follows_a_value_through_each_statement(run: Run) -> None:
    code = """\
class Page: ...
to: str = next
to += "?a"
if to:
    to = to
elif next:
    pass
for one in [to]:
    if one:
        continue
    break
else:
    pass
match to:
    case str() as same:
        to = same
    case {"next": other} if other in PAGES:
        return RedirectResponse(other)
pick = lambda: RedirectResponse(to)  # bad
[RedirectResponse(one) for one in [to] if one in PAGES]
{one: RedirectResponse(one) for one in [to]}  # bad
to in PAGES and RedirectResponse(to)
to in PAGES or RedirectResponse(to)  # bad
RedirectResponse(to) if to in PAGES else RedirectResponse(to)  # bad
if (found := to) and found not in PAGES:
    raise HTTPException(404)
del pick
try:
    return RedirectResponse({"to": to}["to"])  # bad
finally:
    log(to)
"""
    check(run, "redirect-target", route(code.rstrip("\n")))


@pytest.mark.parametrize(
    "pattern",
    [
        r"^([\w./:-]+)+\.(com|org)$",
        "(([a-z./]+)*)*!",
        "((a*)*)*b",
        r"(\w|[a-z:/.]+)+!",
        "(?:[a-z:/.]?){26}!",
        "(?:[a-z:/.]?){99999}!",
        "(" * 40 + "[a-z:/.]" + "*)*" * 40 + "!",
    ],
)
def test_a_slow_pattern_of_the_code_stalls_nothing(run: Run, pattern: str) -> None:
    began = time.perf_counter()
    run(
        {
            "main.py": route(
                f"if re.fullmatch({pattern!r}, next):\n    {TO}", before="import re"
            )
        }
    )
    assert time.perf_counter() - began < 2

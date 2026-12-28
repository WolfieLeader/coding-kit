# code-from-input

Never run or load what a request sends.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Outside tests

## Why

A template is a program, and so is a module. Whoever picks one, or writes it, runs their code as our server: `{{ cycler.__init__.__globals__.os.popen('id').read() }}` is a valid Jinja template.

## ❌ Bad

```python
from fastapi import FastAPI
from jinja2 import Template

app = FastAPI()


@app.post("/preview")
def preview(text: str) -> str:
    return Template(text).render(name="Dana")
```

```python
import importlib

from flask import request


def run() -> None:
    importlib.import_module("plugins." + request.args["name"]).main()
```

## ✅ Good

```python
from fastapi import FastAPI
from jinja2 import Template

MAIL = Template("Hi {{ name }}", autoescape=True)

app = FastAPI()


@app.post("/preview")
def preview(name: str) -> str:
    return MAIL.render(name=name)
```

```python
import importlib

from flask import abort, request

PLUGINS = frozenset({"billing", "search"})


def run() -> None:
    name = request.args["name"]
    if name not in PLUGINS:
        abort(404)
    importlib.import_module(f"plugins.{name}").main()
```

## Details

A part of a request that becomes the code of `eval`, `exec` or `compile`, the name of a module (`importlib.import_module`, `__import__`, `runpy`), or the text of a template (`jinja2.Template`, `env.from_string`, `render_template_string`, and the `Template` of Django and Mako).

What a request sends is read from `request` in FastAPI, Starlette, Flask, Django and aiohttp, or comes as a parameter of a route that holds text. A Pydantic model counts when its class is in the same file. The rule follows it through the variables of one function. It passes on the lines that run only after a check against something of our own: a list, a dict, a fixed value, a whole pattern (`re.fullmatch`), or a function such as `is_known(name)`.

Ruff's `S102` and `S307` report each `exec` and `eval`, whatever it runs. This rule stays when one of them has an exception.

#!/bin/sh
# Runs the starter as a project that copied it: templates/app, templates/test_architecture.py and
# templates/Makefile in a new folder, with the packages that uv.lock names. ty then reads the real
# types of FastAPI, Pydantic and the others, and pytest runs the service.
#
#   sh kits/python/test-app.sh   (needs uv, ruff, ty, make and git; the packages come from uv's cache or PyPI)
set -eu

kit=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cd "$kit/templates/app"
tar -cf - --exclude .venv --exclude '.*_cache' --exclude .hypothesis --exclude __pycache__ . | tar -xf - -C "$work"
cp "$kit/templates/test_architecture.py" "$work/tests/"
cp "$kit/templates/Makefile" "$work/"

cd "$work"
make prepare
make lint format types test

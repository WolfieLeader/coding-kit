#!/bin/sh
# Runs the starter as a project that followed README.md: templates/app and every file that the README
# says to copy beside it, in a new Git repository, with the packages that uv.lock names. ty then reads
# the real types of FastAPI, Pydantic and the others, and pytest runs the service.
#
#   sh kits/python/test-app.sh   (needs the tools of `make verify`, make, git and hadolint; the packages
#                                 come from uv's cache or PyPI)
set -eu

kit=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
tools=$(mktemp -d)
trap 'rm -rf "$work" "$tools"' EXIT

# The analyzers of this commit, and not the release on PyPI.
UV_TOOL_DIR="$tools" UV_TOOL_BIN_DIR="$tools/bin" uv tool install --quiet "$kit/analyzers"

cd "$kit/templates/app"
tar -cf - --exclude .venv --exclude '.*_cache' --exclude .hypothesis --exclude __pycache__ . | tar -xf - -C "$work"
cp "$kit/templates/test_architecture.py" "$work/tests/"
cp "$kit/templates/Makefile" "$work/"
mkdir "$work/opengrep"
cp "$kit/opengrep/request-input.yaml" "$work/opengrep/"
cp "$kit/../repo/betterleaks.toml" "$work/.betterleaks.toml"
cp "$kit/../docker/.hadolint.yaml" "$work/"
mkdir -p "$work/scripts"
cp "$kit/../docker/scripts/check-docker.ts" "$work/scripts/"
cp "$kit/../docker/templates/python.Dockerfile" "$work/Dockerfile"
cp "$kit/../docker/templates/python.Dockerfile.dockerignore" "$work/.dockerignore"

cd "$work"
# A Git hook names its own repository in GIT_DIR and others, and the commit below isn't for that one.
# shellcheck disable=SC2046 # one name for each word
unset $(git rev-parse --local-env-vars)
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
git init -q
git add .
git -c user.name=Test -c user.email=test@example.com commit -q -m "Copy the starter"

make CODING_KIT="$tools/bin/coding-kit" verify docker

# What the checks leave behind is in the starter's .gitignore.
left=$(git status --porcelain)
if [ -n "$left" ]; then
	printf 'make verify left files that .gitignore does not name:\n%s\n' "$left" >&2
	exit 1
fi

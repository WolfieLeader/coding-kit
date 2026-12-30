#!/usr/bin/env python3
"""Workspace guardrails for native Rust/Rune desktop workspaces (Python 3.11+, stdlib + cargo).

Checks three structural invariants across a Cargo workspace via `cargo metadata --no-deps`:
  1. Headless-first core boundary: workspace packages named `core` or ending in `-core`/`_core`
     (plus any `--core-crate`, including a root package) never depend — directly, via renamed
     workspace dependencies (`package = "rune"`), or transitively through local workspace crates —
     on Rune or other GUI/windowing crates.
  2. Uniform Rune git pins: every Rune git dependency or `[patch.*]` entry across root and
     member manifests pins an explicit `rev` and shares one normalized git URL and rev,
     matching every locked Rune git source in `Cargo.lock` when present.
  3. Workspace lint inheritance: every workspace member sets `[lints] workspace = true`.

Exit codes: 0 when clean, 1 on violations, 2 on usage, cargo metadata, or manifest errors.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tomllib
from collections import deque
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlsplit

DEP_TABLES = ("dependencies", "dev-dependencies", "build-dependencies")
UI_CRATE_EXACT = frozenset(
    {
        "rune",
        "rune-ui",
        "winit",
        "wgpu",
        "eframe",
        "egui",
        "iced",
        "tauri",
        "gpui",
        "gtk4",
        "fltk",
        "slint",
    }
)
UI_CRATE_PREFIXES = ("rune-", "rune_")


class WorkspaceError(Exception):
    """Manifest, workspace layout, or cargo metadata error (exit code 2)."""


def norm_url(url: str) -> str:
    cleaned = url.strip().rstrip("/")
    return cleaned.removesuffix(".git")


def is_rune_crate(name: str) -> bool:
    return name in ("rune", "rune-ui") or name.startswith(("rune-", "rune_"))


def is_ui_crate(name: str) -> bool:
    return name in UI_CRATE_EXACT or name.startswith(UI_CRATE_PREFIXES)


def is_core_crate(pkg_name: str, folder_name: str, extra: set[str]) -> bool:
    if pkg_name in extra or folder_name in extra:
        return True
    for candidate in (pkg_name, folder_name):
        if candidate == "core" or candidate.endswith(("-core", "_core")):
            return True
    return False


def dep_entries(
    manifest: dict[str, Any], prefix: str = ""
) -> list[tuple[str, str, Any]]:
    """Return (location, actual_crate_name, spec) for every dependency and patch entry."""
    tables: list[tuple[str, dict[str, Any]]] = []
    for table in DEP_TABLES:
        if isinstance(manifest.get(table), dict):
            tables.append((table, manifest[table]))
    ws_deps = manifest.get("workspace", {}).get("dependencies", {})
    if isinstance(ws_deps, dict):
        tables.append(("workspace.dependencies", ws_deps))
    for cfg, target in manifest.get("target", {}).items():
        if not isinstance(target, dict):
            continue
        for table in DEP_TABLES:
            if isinstance(target.get(table), dict):
                tables.append((f"target.{cfg}.{table}", target[table]))
    for source, entries in manifest.get("patch", {}).items():
        if isinstance(entries, dict):
            tables.append((f"patch.{source}", entries))

    out: list[tuple[str, str, Any]] = []
    for where, entries in tables:
        loc = f"{prefix}{where}" if prefix else where
        for key, spec in entries.items():
            crate_name = spec.get("package", key) if isinstance(spec, dict) else key
            out.append((loc, str(crate_name), spec))
    return out


def load_cargo_metadata(root_manifest: Path) -> dict[str, Any]:
    """Run `cargo metadata --no-deps --format-version 1` offline to resolve members and deps."""
    try:
        proc = subprocess.run(
            [
                "cargo",
                "metadata",
                "--no-deps",
                "--format-version",
                "1",
                "--manifest-path",
                str(root_manifest),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError as exc:
        raise WorkspaceError(f"failed to run cargo metadata: {exc}") from exc

    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout).strip()
        raise WorkspaceError(f"cargo metadata failed: {detail}")

    try:
        data = json.loads(proc.stdout)
    except json.JSONDecodeError as exc:
        raise WorkspaceError(f"invalid cargo metadata JSON: {exc}") from exc

    if not isinstance(data, dict) or not data.get("workspace_members"):
        raise WorkspaceError("workspace contains no member packages")
    return data


def parse_lock_git_source(source: str) -> tuple[str, str | None, str | None] | None:
    """Parse Cargo.lock git source `git+<url>[?rev=<r>]#<commit>` -> (norm_url, query_rev, commit)."""
    if not source.startswith("git+"):
        return None
    parts = urlsplit(source[4:])
    base = norm_url(f"{parts.scheme}://{parts.netloc}{parts.path}")
    query_rev = parse_qs(parts.query).get("rev", [None])[0]
    commit = parts.fragment or None
    return base, query_rev, commit


def find_ui_violation_paths(
    start_id: str,
    local_edges: dict[str, list[tuple[str, str]]],
    direct_ui: dict[str, list[str]],
    pkg_names: dict[str, str],
) -> list[str]:
    """Return human-readable dependency chains from `start_id` to any UI crate (direct or transitive)."""
    violations: list[str] = []
    seen_ui: set[tuple[str, ...]] = set()
    queue: deque[tuple[str, tuple[str, ...]]] = deque(
        [(start_id, (pkg_names[start_id],))]
    )
    visited: set[str] = {start_id}

    while queue:
        curr, chain = queue.popleft()
        for ui_crate in sorted(set(direct_ui.get(curr, []))):
            full = (*chain, ui_crate)
            if full not in seen_ui:
                seen_ui.add(full)
                violations.append(" -> ".join(full))
        for neighbor_id, _ in sorted(local_edges.get(curr, [])):
            if neighbor_id not in visited:
                visited.add(neighbor_id)
                queue.append((neighbor_id, (*chain, pkg_names[neighbor_id])))

    return violations


def check_workspace(
    root_manifest: Path,
    lock_path: Path | None = None,
    extra_core: set[str] | None = None,
    require_workspace_lints: bool = True,
) -> list[str]:
    problems: list[str] = []
    extra = extra_core or set()
    root_resolved = root_manifest.resolve()
    root_dir = root_resolved.parent

    with root_resolved.open("rb") as fh:
        root = tomllib.load(fh)

    # Check that every workspace.members glob matches at least one crate before running cargo.
    metadata = load_cargo_metadata(root_resolved)
    member_ids = set(metadata.get("workspace_members", []))
    packages = [
        pkg
        for pkg in metadata.get("packages", [])
        if isinstance(pkg, dict) and pkg.get("id") in member_ids
    ]
    if not packages:
        raise WorkspaceError("workspace contains no member packages")

    # Map local workspace members by manifest directory and package name.
    pkg_by_id: dict[str, dict[str, Any]] = {}
    pkg_names: dict[str, str] = {}
    dir_to_id: dict[Path, str] = {}
    name_to_id: dict[str, str] = {}
    manifests: dict[str, tuple[str, dict[str, Any]]] = {}

    for pkg in sorted(packages, key=lambda p: str(p.get("manifest_path", ""))):
        pid = str(pkg["id"])
        pname = str(pkg["name"])
        mpath = Path(str(pkg["manifest_path"])).resolve()
        pkg_by_id[pid] = pkg
        pkg_names[pid] = pname
        dir_to_id[mpath.parent] = pid
        name_to_id[pname] = pid
        rel = (
            mpath.relative_to(root_dir).as_posix()
            if mpath.is_relative_to(root_dir)
            else mpath.as_posix()
        )
        with mpath.open("rb") as fh:
            manifests[pid] = (rel, tomllib.load(fh))

    # Build direct external UI deps and local path adjacency graph (including excluded local path crates).
    direct_ui: dict[str, list[str]] = {}
    local_edges: dict[str, list[tuple[str, str]]] = {}

    def register_external_path_crate(crate_dir: Path) -> str | None:
        """Load a non-member local path crate (e.g. under workspace.exclude) into the graph."""
        resolved_dir = crate_dir.resolve()
        if resolved_dir in dir_to_id:
            return dir_to_id[resolved_dir]
        ext_manifest_path = resolved_dir / "Cargo.toml"
        if not ext_manifest_path.is_file():
            return None
        with ext_manifest_path.open("rb") as fh:
            ext_manifest = tomllib.load(fh)
        ext_pkg = ext_manifest.get("package", {})
        if not isinstance(ext_pkg, dict):
            raise WorkspaceError(
                f"{ext_manifest_path}: expected `[package]` table to be a mapping"
            )
        ext_name = str(ext_pkg.get("name", resolved_dir.name))
        ext_id = f"path:{resolved_dir.as_posix()}"
        dir_to_id[resolved_dir] = ext_id
        pkg_names[ext_id] = ext_name
        for _, dep_name, spec in dep_entries(ext_manifest):
            if is_ui_crate(dep_name):
                direct_ui.setdefault(ext_id, []).append(dep_name)
            if isinstance(spec, dict) and isinstance(spec.get("path"), str):
                child_id = register_external_path_crate(
                    resolved_dir / str(spec["path"])
                )
                if child_id is not None and child_id != ext_id:
                    local_edges.setdefault(ext_id, []).append((child_id, dep_name))
        return ext_id

    for pid, pkg in pkg_by_id.items():
        for dep in pkg.get("dependencies", []):
            if not isinstance(dep, dict):
                continue
            dep_name = str(dep.get("name", ""))
            dep_path_raw = dep.get("path")
            if is_ui_crate(dep_name):
                direct_ui.setdefault(pid, []).append(dep_name)
            neighbor_id: str | None = None
            if isinstance(dep_path_raw, str):
                dep_dir = Path(dep_path_raw).resolve()
                neighbor_id = dir_to_id.get(dep_dir) or register_external_path_crate(
                    dep_dir
                )
            elif dep.get("source") is None and dep_name in name_to_id:
                neighbor_id = name_to_id[dep_name]
            if neighbor_id is not None and neighbor_id != pid:
                local_edges.setdefault(pid, []).append((neighbor_id, dep_name))

    has_workspace_lints_table = isinstance(root.get("workspace", {}).get("lints"), dict)

    # 1. Core boundary (direct, renamed, and transitive local deps) & workspace lint inheritance.
    for pid, (label, manifest) in manifests.items():
        pkg_name = pkg_names[pid]
        mpath = Path(str(pkg_by_id[pid]["manifest_path"])).resolve()
        is_root_pkg = mpath == root_resolved
        folder_name = mpath.parent.name

        if require_workspace_lints and (not is_root_pkg or has_workspace_lints_table):
            lints = manifest.get("lints")
            if not (isinstance(lints, dict) and lints.get("workspace") is True):
                problems.append(
                    f"{label}: missing `[lints] workspace = true` (opt into workspace lints)"
                )

        if is_core_crate(pkg_name, folder_name, extra):
            for chain in find_ui_violation_paths(
                pid, local_edges, direct_ui, pkg_names
            ):
                ui_crate = chain.rsplit(" -> ", maxsplit=1)[-1]
                problems.append(
                    f"{label}: headless-first violation — core crate `{pkg_name}` "
                    f"must not depend on UI crate `{ui_crate}` ({chain})"
                )

    # 2. Uniform Rune git URL + rev parity across root and member manifests.
    git_deps: list[tuple[str, str, str, str | None]] = []
    seen_manifests: set[Path] = {root_resolved}
    for where, crate_name, spec in dep_entries(root):
        if isinstance(spec, dict) and "git" in spec:
            git_deps.append(
                (where, crate_name, norm_url(str(spec["git"])), spec.get("rev"))
            )
    for pid, (label, manifest) in manifests.items():
        mpath = Path(str(pkg_by_id[pid]["manifest_path"])).resolve()
        if mpath in seen_manifests:
            continue
        seen_manifests.add(mpath)
        for where, crate_name, spec in dep_entries(manifest, f"{label}:"):
            if isinstance(spec, dict) and "git" in spec:
                git_deps.append(
                    (where, crate_name, norm_url(str(spec["git"])), spec.get("rev"))
                )

    rune_urls = {url for _, name, url, _ in git_deps if is_rune_crate(name)}
    rune_lines = [
        line for line in git_deps if is_rune_crate(line[1]) or line[2] in rune_urls
    ]

    for where, name, _, rev in rune_lines:
        if not rev:
            problems.append(
                f"{where}.{name}: missing `rev`; pin an immutable Rune commit instead of a branch"
            )

    pins = {(url, rev) for _, _, url, rev in rune_lines if rev}
    if len(pins) > 1:
        problems.append(
            "Rune git pins differ across workspace manifests (use one URL and rev):"
        )
        for where, name, url, rev in rune_lines:
            problems.append(f"  {where}.{name}: git = {url} rev = {rev}")

    # 3. Verify Cargo.lock resolves every Rune git source to the same URL and commit.
    resolved_lock = lock_path if lock_path is not None else root_dir / "Cargo.lock"
    if resolved_lock.is_file() and rune_lines:
        with resolved_lock.open("rb") as fh:
            lock = tomllib.load(fh)
        lock_packages = lock.get("package", [])
        if not isinstance(lock_packages, list):
            raise WorkspaceError(
                f"{resolved_lock.name}: expected `package` to be an array of tables"
            )
        locked_sources: set[tuple[str, str | None]] = set()
        for pkg in lock_packages:
            if not isinstance(pkg, dict):
                continue
            source = pkg.get("source")
            name = str(pkg.get("name", ""))
            if not isinstance(source, str):
                continue
            parsed = parse_lock_git_source(source)
            if parsed is None:
                continue
            url, _, commit = parsed
            if is_rune_crate(name) or url in rune_urls:
                locked_sources.add((url, commit))
        if len(locked_sources) > 1:
            problems.append(
                f"{resolved_lock.name}: multiple locked Rune git revisions found: {sorted(locked_sources)}"
            )
        elif len(locked_sources) == 1 and len(pins) == 1:
            lock_url, lock_commit = next(iter(locked_sources))
            want_url, want_rev = next(iter(pins))
            if lock_url != want_url or (
                lock_commit and not lock_commit.startswith(want_rev)
            ):
                problems.append(
                    f"{resolved_lock.name}: locked Rune ({lock_url} @ {lock_commit}) "
                    f"does not match manifest pin ({want_url} @ {want_rev})"
                )

    return problems


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--manifest",
        default="Cargo.toml",
        help="Path to root workspace Cargo.toml (default: Cargo.toml)",
    )
    parser.add_argument(
        "--lock",
        default=None,
        help="Optional path to Cargo.lock (default: sibling of Cargo.toml when present)",
    )
    parser.add_argument(
        "--core-crate",
        action="append",
        default=[],
        help="Additional crate or directory name that must stay UI-free (repeatable)",
    )
    parser.add_argument(
        "--no-workspace-lints-check",
        action="store_true",
        help="Skip checking that every member sets `[lints] workspace = true`",
    )
    args = parser.parse_args(argv)
    manifest = Path(args.manifest)
    if not manifest.is_file():
        print(f"check-workspace: manifest not found: {manifest}", file=sys.stderr)
        return 2
    lock = Path(args.lock) if args.lock else None
    try:
        problems = check_workspace(
            manifest,
            lock_path=lock,
            extra_core=set(args.core_crate),
            require_workspace_lints=not args.no_workspace_lints_check,
        )
    except (OSError, tomllib.TOMLDecodeError, WorkspaceError) as exc:
        print(f"check-workspace: {exc}", file=sys.stderr)
        return 2

    if problems:
        for problem in problems:
            print(problem, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

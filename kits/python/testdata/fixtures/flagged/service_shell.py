"""Ruff owns `shell=True` and os.system(), and the kit's rule every other way to a shell."""

import asyncio
import os
import subprocess


def size(folder: str) -> None:
    subprocess.run(f"du -s {folder}", shell=True, check=True)  # want S602
    os.system(f"du -s {folder}")  # want S605
    subprocess.run(["sh", "-c", f"du -s {folder}"], check=True)  # want python-command-injection
    subprocess.run(["du", "-s", "--", folder])  # want PLW1510


async def size_later(folder: str) -> None:
    await asyncio.create_subprocess_shell(f"du -s {folder}")  # want python-command-injection

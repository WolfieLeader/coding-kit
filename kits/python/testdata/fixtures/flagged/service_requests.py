"""What a stranger sends decides an address, a path and how long a call may last."""

import smtplib
from pathlib import Path
from typing import Annotated

import httpx
from fastapi import APIRouter, Query, Request, UploadFile

router = APIRouter()
client = httpx.AsyncClient(timeout=5)
ROOT = Path("/srv/files")


@router.get("/preview")
async def preview(url: Annotated[str, Query()]) -> str:
    answer = await client.get(url)  # want python-ssrf
    return answer.text


@router.get("/files")
def file(request: Request) -> str:
    return (ROOT / request.query_params["name"]).read_text(encoding="utf-8")  # want python-path-traversal


@router.post("/files")
def upload(file: UploadFile) -> None:
    (ROOT / file.filename).write_bytes(file.file.read())  # want python-path-traversal


async def wait() -> None:
    httpx.get("https://api.example.com/orders", timeout=None)  # want S113 ASYNC210
    await client.get("https://api.example.com/orders", timeout=None)  # want python-http-timeout
    smtplib.SMTP("smtp.example.com")  # want python-http-timeout

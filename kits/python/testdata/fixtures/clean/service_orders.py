"""An orders service. Each part is right as it is, and a rule that the kit turns off reports it."""

import asyncio
import logging
import random
import re
import subprocess
from collections.abc import AsyncGenerator, AsyncIterator, Sequence
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Annotated, Any, Literal
from urllib.parse import quote, urlsplit
from uuid import UUID

import httpx
import psycopg
from fastapi import (
    APIRouter,
    Depends,
    FastAPI,
    HTTPException,
    Query,
    Request,
    UploadFile,
)
from psycopg import sql
from pydantic import BaseModel, Field
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

logger = logging.getLogger(__name__)
router = APIRouter()

API_URL = "https://api.example.com"
ROOT = Path("/srv/files")
COLUMNS = {"created": "created_at", "total": "total_cents"}
HOSTS = frozenset({"hooks.example.com"})
PASSWORD_FIELD = "password"
MAX_ATTEMPTS = 3


class Base(DeclarativeBase):
    """The tables of the service."""


class Order(Base):
    __tablename__ = "orders"
    __table_args__ = {"schema": "shop"}

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column()
    active: Mapped[bool] = mapped_column()


class NewOrder(BaseModel):
    name: str = Field(min_length=1)
    total: Decimal
    hook: str | None = None


async def session() -> AsyncIterator[AsyncSession]:
    async with AsyncSession() as opened:
        yield opened


Session = Annotated[AsyncSession, Depends(session)]


@router.get("/orders")
async def list_orders(db: Session, q: Annotated[str, Query(max_length=50)] = "") -> Sequence[Order]:
    found = await db.scalars(select(Order).where(Order.name.ilike(f"%{q}%"), Order.active == True))
    return found.all()


@router.get("/orders/sorted")
async def sorted_orders(db: Session, order: Literal["name", "id"], by: str = "created") -> list[Any]:
    if by not in COLUMNS:
        raise HTTPException(status_code=422)
    rows = await db.execute(text(f"SELECT id FROM orders ORDER BY {COLUMNS[by]}, {order}"))
    return list(rows)


@router.post("/orders")
async def create(db: Session, new: NewOrder, request: Request) -> dict[str, str]:
    await db.execute(text("INSERT INTO orders (name) VALUES (:name)"), {"name": new.name})
    if new.hook is not None:
        if urlsplit(new.hook).hostname not in HOSTS:
            raise HTTPException(status_code=422)
        async with httpx.AsyncClient(timeout=5) as client:
            await client.post(new.hook, json={"name": new.name})
    logger.info("order created", extra={"path": request.url.path})
    return {"created": datetime.now(UTC).isoformat()}


@router.get("/stock/{item}")
async def stock(item: str) -> str:
    async with httpx.AsyncClient(timeout=httpx.Timeout(5, read=None)) as client:
        answer = await client.get(f"{API_URL}/stock/{quote(item, safe='')}")
    return answer.text


@router.get("/receipts/{order_id}")
def receipt(order_id: UUID, name: str) -> str:
    if not re.fullmatch(r"[\w-]+", name):
        raise HTTPException(status_code=422)
    return (ROOT / f"{order_id}" / name).read_text(encoding="utf-8")


@router.post("/receipts")
def upload(file: UploadFile) -> None:
    name = Path(file.filename or "receipt").name
    (ROOT / name).write_bytes(file.file.read())


def remove(db: psycopg.Connection, table: str, ids: list[int]) -> None:
    query = sql.SQL("DELETE FROM {} WHERE id = ANY(%s)").format(sql.Identifier(table))
    db.execute(query, (ids,))


def archive(folder: str) -> bool:
    done = subprocess.run(["tar", "-cf", "orders.tar", "--", folder], check=False, timeout=60)
    return done.returncode == 0


async def with_retry(client: httpx.AsyncClient, path: str) -> httpx.Response:
    for attempt in range(MAX_ATTEMPTS):
        try:
            return await client.get(path)
        except httpx.TransportError:
            logger.warning("no answer", extra={"attempt": attempt})
            await asyncio.sleep(random.uniform(0, 2**attempt))
    raise TimeoutError(path)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
    logger.info("started")
    yield
    logger.info("stopped")


app = FastAPI(lifespan=lifespan)
app.include_router(router)

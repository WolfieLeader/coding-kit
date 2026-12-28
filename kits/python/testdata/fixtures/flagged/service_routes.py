"""FAST002 owns a default of Depends() and Query(), and B008 every other call in a default."""

from fastapi import APIRouter, Depends, Query

router = APIRouter()


def session() -> str:
    return "session"


@router.get("/orders/{order_id}")  # want FAST003
def order(
    name: str = Depends(session),  # want FAST002
    page: int = Query(1),  # want FAST002
    names: list[str] = sorted("ba"),  # want B008
) -> str:
    return f"{name} {page} {names}"

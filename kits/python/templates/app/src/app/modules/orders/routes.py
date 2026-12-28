"""The routes of orders, and the client that they read them with."""

from typing import Annotated
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

router = APIRouter(prefix="/orders", tags=["orders"])


class Order(BaseModel):
    id: UUID
    total_cents: int


class OrdersClient:
    """Reads orders from the service that keeps them."""

    def __init__(self, client: httpx.AsyncClient) -> None:
        self.client = client

    async def find(self, order_id: UUID) -> Order | None:
        answer = await self.client.get(f"/orders/{order_id}")
        if answer.status_code == httpx.codes.NOT_FOUND:
            return None
        answer.raise_for_status()
        return Order.model_validate_json(answer.content)


def orders_client(request: Request) -> OrdersClient:
    client = request.state.orders
    assert isinstance(client, OrdersClient)
    return client


@router.get("/{order_id}")
async def show(
    order_id: UUID, orders: Annotated[OrdersClient, Depends(orders_client)]
) -> Order:
    order = await orders.find(order_id)
    if order is None:
        raise HTTPException(status_code=404, detail="No such order.")
    return order

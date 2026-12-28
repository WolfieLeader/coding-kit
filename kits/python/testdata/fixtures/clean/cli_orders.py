"""A command that prints, and shows the user's own time."""

from datetime import datetime
from typing import Annotated

import typer

app = typer.Typer()


@app.command()
def show(name: str, count: Annotated[int, typer.Option(min=1)] = 1, loud: bool = typer.Option(False)) -> None:
    for number in range(count):
        print(number, name.upper() if loud else name, datetime.now())


if __name__ == "__main__":
    app()

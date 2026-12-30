"""The settings, from the environment. A wrong one stops the service when it starts."""

from typing import Literal

from pydantic import Field, HttpUrl, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Each field is an environment variable: APP_PORT, APP_ORDERS_URL and so on."""

    model_config = SettingsConfigDict(env_prefix="APP_", frozen=True)

    host: str = "0.0.0.0"
    port: int = Field(default=8080, ge=1, le=65535)
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    # How long one request may take, and one call to another service.
    request_seconds: float = Field(default=20, gt=0)
    call_seconds: float = Field(default=5, gt=0)
    max_body_size: int = Field(default=1_048_576, ge=0)
    orders_url: HttpUrl = HttpUrl("https://orders.example.com")
    orders_token: SecretStr = SecretStr("")

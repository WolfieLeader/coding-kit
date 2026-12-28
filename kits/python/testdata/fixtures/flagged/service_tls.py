"""The certificate check, turned off in the ways that Ruff knows and in those that it doesn't."""

import ssl

import httpx


def clients() -> tuple[httpx.Client, ssl.SSLContext]:
    context = ssl.create_default_context()
    context.check_hostname = False
    context.verify_mode = ssl.CERT_NONE  # want python-tls-verify-off
    return httpx.Client(verify=False), context  # want S501


def unverified() -> ssl.SSLContext:
    return ssl._create_unverified_context()  # want S323

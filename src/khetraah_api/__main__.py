"""Run the pilot API locally: ``python -m khetraah_api`` (binds ``API_BIND_ADDR``)."""

from __future__ import annotations

import logging
import os


def main() -> None:
    import uvicorn

    bind_addr = os.environ.get("API_BIND_ADDR", "127.0.0.1:8080")
    host, sep, port = bind_addr.rpartition(":")
    if not sep or not host or not port.isdigit():
        raise SystemExit(f"Invalid API_BIND_ADDR: {bind_addr!r} (expected host:port)")
    host = host.strip("[]")

    logging.basicConfig(level=logging.INFO)
    logging.getLogger("khetraah_api").info("Compliance-gated pilot API listening on %s", bind_addr)
    uvicorn.run("khetraah_api.main:app", host=host, port=int(port))


if __name__ == "__main__":
    main()

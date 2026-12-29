"""Run an isolated loopback demo: uv run --locked python scripts/demo.py."""

import argparse
import asyncio
import os
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
from contextlib import ExitStack
from pathlib import Path

import httpx

from khetraah_api import localenv
from khetraah_assistant import ollama

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "apps/web"
SARVAM_SETTINGS = ("SARVAM_API_KEY", "SARVAM_CHAT_MODEL", "SARVAM_VISION_MODEL", "SARVAM_STT_MODEL")


def sarvam_settings() -> dict[str, str]:
    """The developer's Sarvam settings, environment first, then the repository .env."""
    local = localenv.parse(ROOT / ".env")
    settings = {}
    for name in SARVAM_SETTINGS:
        value = os.environ.get(name, "").strip() or local.get(name, "").strip()
        if value:
            settings[name] = value
    return settings if "SARVAM_API_KEY" in settings else {}


async def discover() -> str:
    """Pick an installed, local model only. A clean machine still runs the farm tools."""
    try:
        async with httpx.AsyncClient(base_url=ollama.HOST, trust_env=False, timeout=2) as client:
            result = await client.get("/api/tags")
            result.raise_for_status()
            models = result.json()["models"]
    except (httpx.HTTPError, ValueError, TypeError, KeyError):
        return ""
    if not isinstance(models, list):
        return ""
    first = ""
    for entry in models[:8]:
        if not isinstance(entry, dict) or not isinstance(entry.get("name"), str):
            continue
        name = entry["name"]
        features = await ollama.capabilities(name)
        if "vision" in features:
            return name
        if features and not first:
            first = name
    return first


def stop(process: subprocess.Popen) -> None:
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=8)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def ready(url: str, process: subprocess.Popen) -> None:
    deadline = time.monotonic() + 60
    with httpx.Client(trust_env=False, timeout=5) as client:
        while time.monotonic() < deadline and process.poll() is None:
            try:
                response = client.get(url)
                if response.status_code == 200:
                    return
            except httpx.RequestError:
                pass
            time.sleep(0.25)
    raise SystemExit(f"Demo did not start at {url}")


def main() -> None:
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--port", type=int, default=3210)
    args.add_argument("--api-port", type=int, default=8787)
    args.add_argument("--ollama", help="Installed local model tag instead of auto discovery")
    args.add_argument(
        "--no-sarvam",
        action="store_true",
        help="Ignore a Sarvam key in the environment or the repository .env",
    )
    args.add_argument("--check", action="store_true", help="Verify both servers and exit")
    options = args.parse_args()
    if options.port == options.api_port:
        args.error("Choose two different ports")
    for port in (options.port, options.api_port):
        if not 1024 <= port <= 65535:
            args.error("Choose ports from 1024 to 65535")
        with socket.socket() as probe:
            try:
                probe.bind(("127.0.0.1", port))
            except OSError:
                args.error(f"Port {port} is busy. Set --port and --api-port.")
    node = shutil.which("node")
    npm = shutil.which("npm")
    if not node or not npm:
        args.error("Install Node.js with npm first")
    api = f"http://127.0.0.1:{options.api_port}"
    url = f"http://127.0.0.1:{options.port}"
    env = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith(
            ("SARVAM_", "KHETRAAH_", "SESSION_", "PILOT_", "NEXT_PUBLIC_", "TENANT_", "OLLAMA_")
        )
    }
    env.update(
        NEXT_TELEMETRY_DISABLED="1",
        API_INTERNAL_URL=api,
        APP_ENV="demo",
        # Neither server reads a project .env itself; only the Sarvam settings below pass on.
        KHETRAAH_ENV_FILE="",
        SESSION_COOKIE_SECURE="false",
    )
    if not (WEB / "node_modules/next/dist/bin/next").is_file():
        subprocess.run([npm, "ci", "--no-audit", "--no-fund"], cwd=WEB, env=env, check=True)
    # An explicitly chosen local model wins over a configured Sarvam key.
    sarvam = {} if options.no_sarvam or options.ollama else sarvam_settings()
    model = "" if sarvam else options.ollama or asyncio.run(discover())
    if options.ollama and not asyncio.run(ollama.capabilities(model)):
        args.error("Start Ollama with an installed, non-cloud chat model")
    env["SESSION_SIGNING_SECRET"] = secrets.token_urlsafe(32)
    # Only the API process gets Sarvam settings. The web app never sees a provider key.
    api_env = dict(
        env,
        KHETRAAH_LOCAL_DEMO="1",
        KHETRAAH_AI_PROVIDER="sarvam" if sarvam else "ollama" if model else "disabled",
        OLLAMA_MODEL=model,
        **sarvam,
    )
    if sarvam:
        print("Sarvam AI enabled for chat, voice and photos.", flush=True)
    else:
        print(
            "Local Ollama enabled."
            if model
            else "No local model found. Weather, crew planning and photo checks are available.",
            flush=True,
        )
    # Do not share .next output, local env files or API keys with a developer's running app.
    with tempfile.TemporaryDirectory(prefix="khetraah-demo-") as temp, ExitStack() as stack:
        web = Path(temp)
        for name in ("src", "public"):
            shutil.copytree(WEB / name, web / name)
        for name in (
            "package.json",
            "next.config.ts",
            "tsconfig.json",
            "next-env.d.ts",
            "eslint.config.mjs",
        ):
            shutil.copy2(WEB / name, web / name)
        modules = web / "node_modules"
        subprocess.run(
            [
                node,
                "-e",
                "require('node:fs').symlinkSync(process.argv[1],process.argv[2],'junction')",
                str(WEB / "node_modules"),
                str(modules),
            ],
            check=True,
        )
        stack.callback(modules.rmdir if os.name == "nt" else modules.unlink)
        next_cli = [node, str(modules / "next/dist/bin/next")]
        subprocess.run([*next_cli, "build"], cwd=web, env=env, check=True)
        backend = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "khetraah_api.main:app",
                "--host",
                "127.0.0.1",
                "--port",
                str(options.api_port),
            ],
            cwd=ROOT,
            env=api_env,
        )
        stack.callback(stop, backend)
        ready(api + "/health/live", backend)
        frontend = subprocess.Popen(
            [*next_cli, "start", "--hostname", "127.0.0.1", "--port", str(options.port)],
            cwd=web,
            env=env,
        )
        stack.callback(stop, frontend)
        ready(url + "/start", frontend)
        with httpx.Client(trust_env=False) as client:
            config = client.get(url + "/api/v1/assistant/ui").raise_for_status().json()
            if not config.get("demo"):
                raise SystemExit("Unexpected API configuration")
            if sarvam and not all(config.get(key) for key in ("enabled", "voice", "vision")):
                raise SystemExit("Sarvam AI is not available in the demo API")
        print(f"Open {url}/start in a private window. Press Ctrl+C to stop.", flush=True)
        if options.check:
            return
        while backend.poll() is None and frontend.poll() is None:
            time.sleep(0.5)
        raise SystemExit("A demo server exited unexpectedly")


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    try:
        main()
    except KeyboardInterrupt:
        pass
